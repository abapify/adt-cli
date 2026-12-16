/**
 * DMEE (Data Medium Exchange Engine format tree) handler.
 *
 * Unlike the envelope-style abapGit serializers, a DMEE tree serializes to
 * the raw SAP XML document itself (`<name>.dmee.xml`): the single-line
 * `XMLContent` returned by the OData download, deterministically
 * pretty-printed so single-node edits stay minimal line-by-line diffs. The
 * output remains upload-compatible with SAP because element order,
 * attributes and leaf text are preserved losslessly.
 */

import { FormatMaterializationError } from '@abapify/adt-plugin';
import { ecat } from '../../../schemas/generated';
import { createHandler, unwrapData, type HandlerContext } from '../base';

type DmeeLike = {
  name: string;
  treeType?: string;
  treeId?: string;
  xmlContent?: string;
};

// ── Deterministic XML pretty-printer ──────────────────────────────────────
//
// Linear, indexOf-based tokenization (no regular expressions): SAP returns
// the document as one minified line, so a streaming scanner that only ever
// moves forward keeps even megabyte-sized trees linear-time.

type RawTokenKind = 'decl' | 'comment' | 'cdata' | 'pi' | 'doctype';

interface RawChild {
  kind: 'raw';
  rawKind: RawTokenKind;
  text: string;
}

interface TextChild {
  kind: 'text';
  text: string;
}

interface ElementChild {
  kind: 'element';
  name: string;
  attrs: string;
  selfClosing: boolean;
  children: XmlChild[];
}

type XmlChild = RawChild | TextChild | ElementChild;

function malformed(detail: string): FormatMaterializationError {
  return new FormatMaterializationError(
    'FORMAT_MATERIALIZATION_UNSUPPORTED',
    `DMEE XML is malformed: ${detail}`,
  );
}

/** Index of the `>` ending the tag that starts at `start`, respecting quotes. */
function scanTagEnd(xml: string, start: number): number {
  let quote = '';
  for (let i = start + 1; i < xml.length; i++) {
    const ch = xml[i] ?? '';
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

function rawTokenAt(
  xml: string,
  start: number,
): { rawKind: RawTokenKind; end: number } | undefined {
  if (xml.startsWith('<!--', start)) {
    const close = xml.indexOf('-->', start + 4);
    if (close === -1) throw malformed('unterminated comment');
    return { rawKind: 'comment', end: close + 3 };
  }
  if (xml.startsWith('<![CDATA[', start)) {
    const close = xml.indexOf(']]>', start + 9);
    if (close === -1) throw malformed('unterminated CDATA section');
    return { rawKind: 'cdata', end: close + 3 };
  }
  if (xml.startsWith('<?', start)) {
    const close = xml.indexOf('?>', start + 2);
    if (close === -1) throw malformed('unterminated processing instruction');
    const rawKind = xml.startsWith('<?xml', start) ? 'decl' : 'pi';
    return { rawKind, end: close + 2 };
  }
  if (xml.startsWith('<!', start)) {
    const end = scanTagEnd(xml, start);
    if (end === -1) throw malformed('unterminated declaration');
    return { rawKind: 'doctype', end: end + 1 };
  }
  return undefined;
}

function tagName(interior: string): string {
  let end = 0;
  while (end < interior.length) {
    const ch = interior[end] ?? '';
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') break;
    end++;
  }
  return interior.slice(0, end);
}

function parseOpenTag(
  xml: string,
  start: number,
): { element: ElementChild; end: number } {
  const end = scanTagEnd(xml, start);
  if (end === -1) throw malformed('unterminated opening tag');
  let interior = xml.slice(start + 1, end);
  const trimmedEnd = interior.trimEnd();
  const selfClosing = trimmedEnd.endsWith('/');
  if (selfClosing) interior = trimmedEnd.slice(0, -1);
  const name = tagName(interior);
  if (!name) throw malformed('opening tag without a name');
  return {
    element: {
      kind: 'element',
      name,
      attrs: interior.slice(name.length).trim(),
      selfClosing,
      children: [],
    },
    end: end + 1,
  };
}

function parseCloseTag(
  xml: string,
  start: number,
): { name: string; end: number } {
  const end = scanTagEnd(xml, start);
  if (end === -1) throw malformed('unterminated closing tag');
  const name = tagName(xml.slice(start + 2, end).trim());
  if (!name) throw malformed('closing tag without a name');
  return { name, end: end + 1 };
}

interface ParsedDocument {
  prolog: string[];
  root: ElementChild;
}

function parseXmlDocument(xml: string): ParsedDocument {
  const prolog: string[] = [];
  const stack: ElementChild[] = [];
  let root: ElementChild | undefined;
  let i = 0;
  const attach = (child: XmlChild): void => {
    const parent = stack[stack.length - 1];
    if (parent) {
      parent.children.push(child);
    } else if (child.kind === 'element') {
      if (root) throw malformed('document has more than one root element');
      root = child;
    } else if (child.kind === 'raw') {
      prolog.push(child.text);
    } else if (child.text.trim()) {
      throw malformed('text outside the root element');
    }
  };
  while (i < xml.length) {
    if (xml[i] === '<') {
      const raw = rawTokenAt(xml, i);
      if (raw) {
        attach({
          kind: 'raw',
          rawKind: raw.rawKind,
          text: xml.slice(i, raw.end),
        });
        i = raw.end;
      } else if (xml.startsWith('</', i)) {
        const close = parseCloseTag(xml, i);
        const open = stack.pop();
        if (!open || open.name !== close.name) {
          throw malformed(`unexpected closing tag </${close.name}>`);
        }
        i = close.end;
      } else {
        const parsed = parseOpenTag(xml, i);
        attach(parsed.element);
        if (!parsed.element.selfClosing) stack.push(parsed.element);
        i = parsed.end;
      }
    } else {
      const next = xml.indexOf('<', i);
      const stop = next === -1 ? xml.length : next;
      attach({ kind: 'text', text: xml.slice(i, stop) });
      i = stop;
    }
  }
  if (stack.length > 0) {
    throw malformed(`unclosed element <${stack[stack.length - 1]?.name}>`);
  }
  if (!root) throw malformed('document has no root element');
  return { prolog, root };
}

function escapeCarriageReturns(text: string): string {
  return text.replaceAll('\r', '&#13;');
}

function openTagText(element: ElementChild): string {
  const attrs = element.attrs ? ` ${element.attrs}` : '';
  return element.selfClosing
    ? `<${element.name}${attrs}/>`
    : `<${element.name}${attrs}>`;
}

/** Whether the element carries element children (vs leaf text only). */
function hasElementChild(element: ElementChild): boolean {
  return element.children.some((child) => child.kind === 'element');
}

function leafText(element: ElementChild): string {
  return element.children
    .map((child) =>
      child.kind === 'text'
        ? escapeCarriageReturns(child.text)
        : child.kind === 'raw'
          ? child.text
          : '',
    )
    .join('');
}

function renderElement(element: ElementChild, depth: number): string[] {
  const indent = '  '.repeat(depth);
  if (element.selfClosing) return [`${indent}${openTagText(element)}`];
  if (element.children.length === 0) {
    return [
      `${indent}<${element.name}${element.attrs ? ` ${element.attrs}` : ''}></${element.name}>`,
    ];
  }
  if (!hasElementChild(element)) {
    return [
      `${indent}<${element.name}${element.attrs ? ` ${element.attrs}` : ''}>${leafText(element)}</${element.name}>`,
    ];
  }
  const lines = [`${indent}${openTagText(element)}`];
  for (const child of element.children) {
    if (child.kind === 'element') {
      lines.push(...renderElement(child, depth + 1));
    } else if (child.kind === 'raw') {
      lines.push(`${indent}  ${child.text}`);
    } else if (child.text.trim()) {
      lines.push(`${indent}  ${escapeCarriageReturns(child.text.trim())}`);
    }
  }
  lines.push(`${indent}</${element.name}>`);
  return lines;
}

/**
 * Pretty-print a SAP DMEE/DMEEX XML document deterministically.
 *
 * Element-only containers break onto indented lines, leaf elements stay
 * single-line with their exact text (carriage returns escaped as `&#13;`),
 * and empty elements stay compact. The result is idempotent: formatting an
 * already formatted document returns it unchanged.
 */
export function formatDmeeXml(xml: string): string {
  if (!xml?.trim()) throw malformed('document is empty');
  const { prolog, root } = parseXmlDocument(xml);
  if (root.name !== 'DMEEX' && root.name !== 'DMEE') {
    throw malformed(`root element <${root.name}> is not a DMEE/DMEEX tree`);
  }
  return `${[...prolog, ...renderElement(root, 0)].join('\n')}\n`;
}

// ── Handler ───────────────────────────────────────────────────────────────

function xmlContentFromValues(
  values: Record<string, unknown>,
): string | undefined {
  for (const key of ['xmlContent', 'XMLContent', 'DMEEX', 'DMEE']) {
    const value = values[key];
    if (typeof value === 'string' && value.trim()) return value;
    const nested = value as Record<string, unknown> | undefined;
    const nestedXml = nested?.['XMLContent'] ?? nested?.['xmlContent'];
    if (typeof nestedXml === 'string' && nestedXml.trim()) return nestedXml;
  }
  return undefined;
}

function dmeeSerialize(
  object: DmeeLike,
  ctx: HandlerContext<DmeeLike>,
  options?: { sources?: Readonly<Record<string, string>> },
): Promise<Array<{ path: string; content: string }>> {
  const unsupported = Object.keys(options?.sources ?? {}).filter(
    (key) => key !== 'xml',
  );
  if (unsupported.length > 0) {
    throw new FormatMaterializationError(
      'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
      `DMEE supports only the 'xml' source component; unsupported keys: ${unsupported.join(', ')}.`,
    );
  }
  const rawXml =
    options?.sources?.xml ?? unwrapData<DmeeLike>(object).xmlContent;
  if (!rawXml?.trim()) {
    throw new FormatMaterializationError(
      'FORMAT_MATERIALIZATION_UNSUPPORTED',
      'DMEE serialization requires XML content from the OData download.',
    );
  }
  return Promise.resolve([
    ctx.createFile(
      `${ctx.getObjectName(object)}.dmee.xml`,
      formatDmeeXml(rawXml),
    ),
  ]);
}

export const dmeeHandler = createHandler<DmeeLike, typeof ecat>('DMEE', {
  schema: ecat,
  version: 'v1.0.0',
  serializer: 'LCL_OBJECT_DMEE',
  serializer_version: 'v1.0.0',
  // DMEE carries exactly one explicit source component (`xml`); in the
  // metadata-snapshot flow path the loaded model supplies it instead.
  supportsExplicitSources: true,

  toAbapGit: (raw) => {
    const obj = unwrapData<DmeeLike>(raw);
    return { xmlContent: obj.xmlContent };
  },

  fromAbapGit: (values) => {
    const xmlContent = xmlContentFromValues(values as Record<string, unknown>);
    return {
      name: '',
      ...(xmlContent !== undefined ? { xmlContent } : {}),
    };
  },

  serialize: dmeeSerialize,
});
