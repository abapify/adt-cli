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
import { dmee } from '../../../schemas/generated';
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

/** Quote state transition for one scanned character inside a tag. */
function scanTagStep(
  ch: string,
  quote: string,
): { quote: string; done: boolean } {
  if (quote) return { quote: ch === quote ? '' : quote, done: false };
  if (ch === '"' || ch === "'") return { quote: ch, done: false };
  return { quote: '', done: ch === '>' };
}

/** Index of the `>` ending the tag that starts at `start`, respecting quotes. */
function scanTagEnd(xml: string, start: number): number {
  let quote = '';
  for (let i = start + 1; i < xml.length; i++) {
    const step = scanTagStep(xml[i] ?? '', quote);
    if (step.done) return i;
    quote = step.quote;
  }
  return -1;
}

/** Delimiter-closers for raw XML constructs, matched longest-prefix first. */
interface RawTokenSpec {
  prefix: string;
  kind: RawTokenKind;
  closer: string;
  detail: string;
}

const RAW_TOKEN_SPECS: readonly RawTokenSpec[] = [
  {
    prefix: '<!--',
    kind: 'comment',
    closer: '-->',
    detail: 'unterminated comment',
  },
  {
    prefix: '<![CDATA[',
    kind: 'cdata',
    closer: ']]>',
    detail: 'unterminated CDATA section',
  },
  {
    prefix: '<?',
    kind: 'pi',
    closer: '?>',
    detail: 'unterminated processing instruction',
  },
];

function scanDelimitedToken(
  xml: string,
  start: number,
  spec: RawTokenSpec,
): { rawKind: RawTokenKind; end: number } {
  const close = xml.indexOf(spec.closer, start + spec.prefix.length);
  if (close === -1) throw malformed(spec.detail);
  const rawKind =
    spec.kind === 'pi' && xml.startsWith('<?xml', start) ? 'decl' : spec.kind;
  return { rawKind, end: close + spec.closer.length };
}

function scanDoctypeToken(
  xml: string,
  start: number,
): { rawKind: RawTokenKind; end: number } {
  const end = scanTagEnd(xml, start);
  if (end === -1) throw malformed('unterminated declaration');
  return { rawKind: 'doctype', end: end + 1 };
}

function rawTokenAt(
  xml: string,
  start: number,
): { rawKind: RawTokenKind; end: number } | undefined {
  const spec = RAW_TOKEN_SPECS.find((candidate) =>
    xml.startsWith(candidate.prefix, start),
  );
  if (spec) return scanDelimitedToken(xml, start, spec);
  if (xml.startsWith('<!', start)) return scanDoctypeToken(xml, start);
  return undefined;
}

function tagName(interior: string): string {
  let end = 0;
  while (end < interior.length) {
    const ch = interior[end] ?? '';
    if (' \t\n\r'.includes(ch)) break;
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

interface XmlParseState {
  prolog: string[];
  stack: ElementChild[];
  root?: ElementChild;
}

function attachChild(state: XmlParseState, child: XmlChild): void {
  const parent = state.stack[state.stack.length - 1];
  if (parent) {
    parent.children.push(child);
  } else if (child.kind === 'element') {
    if (state.root) throw malformed('document has more than one root element');
    state.root = child;
  } else if (child.kind === 'raw') {
    state.prolog.push(child.text);
  } else if (child.text.trim()) {
    throw malformed('text outside the root element');
  }
}

function consumeText(state: XmlParseState, xml: string, start: number): number {
  const next = xml.indexOf('<', start);
  const stop = next === -1 ? xml.length : next;
  attachChild(state, { kind: 'text', text: xml.slice(start, stop) });
  return stop;
}

function consumeCloseTag(
  state: XmlParseState,
  xml: string,
  start: number,
): number {
  const close = parseCloseTag(xml, start);
  const open = state.stack.pop();
  if (!open || open.name !== close.name) {
    throw malformed(`unexpected closing tag </${close.name}>`);
  }
  return close.end;
}

function consumeOpenTag(
  state: XmlParseState,
  xml: string,
  start: number,
): number {
  const parsed = parseOpenTag(xml, start);
  attachChild(state, parsed.element);
  if (!parsed.element.selfClosing) state.stack.push(parsed.element);
  return parsed.end;
}

function consumeTag(state: XmlParseState, xml: string, start: number): number {
  const raw = rawTokenAt(xml, start);
  if (raw) {
    attachChild(state, {
      kind: 'raw',
      rawKind: raw.rawKind,
      text: xml.slice(start, raw.end),
    });
    return raw.end;
  }
  if (xml.startsWith('</', start)) return consumeCloseTag(state, xml, start);
  return consumeOpenTag(state, xml, start);
}

function parseXmlDocument(xml: string): ParsedDocument {
  const state: XmlParseState = { prolog: [], stack: [] };
  let i = 0;
  while (i < xml.length) {
    i = xml[i] === '<' ? consumeTag(state, xml, i) : consumeText(state, xml, i);
  }
  if (state.stack.length > 0) {
    throw malformed(
      `unclosed element <${state.stack[state.stack.length - 1]?.name}>`,
    );
  }
  if (!state.root) throw malformed('document has no root element');
  return { prolog: state.prolog, root: state.root };
}

function escapeCarriageReturns(text: string): string {
  return text.replaceAll('\r', '&#13;');
}

function openTagText(element: ElementChild): string {
  const attrs = elementAttrs(element);
  return element.selfClosing
    ? `<${element.name}${attrs}/>`
    : `<${element.name}${attrs}>`;
}

/** Whether the element carries element children (vs leaf text only). */
function hasElementChild(element: ElementChild): boolean {
  return element.children.some((child) => child.kind === 'element');
}

function leafChildText(child: XmlChild): string {
  if (child.kind === 'text') return escapeCarriageReturns(child.text);
  if (child.kind === 'raw') return child.text;
  return '';
}

function leafText(element: ElementChild): string {
  return element.children.map(leafChildText).join('');
}

function elementAttrs(element: ElementChild): string {
  return element.attrs ? ` ${element.attrs}` : '';
}

/**
 * Render one child into the shared line accumulator. Rendering into a
 * single `out` array (never spreading subtree lines as call arguments)
 * keeps very large trees — 100k+ lines — clear of V8's argument-count
 * `RangeError` limit.
 */
function renderChild(child: XmlChild, depth: number, out: string[]): void {
  const indent = '  '.repeat(depth);
  if (child.kind === 'element') {
    renderElement(child, depth, out);
    return;
  }
  if (child.kind === 'raw') {
    out.push(`${indent}${child.text}`);
    return;
  }
  // Text siblings in an element-only container are formatting artifacts:
  // DMEE trees are element-only or leaf-text with no significant
  // mixed-content whitespace, so whitespace-only text is dropped while
  // any non-whitespace text renders trimmed on its own line.
  if (!child.text.trim()) return;
  out.push(`${indent}${escapeCarriageReturns(child.text.trim())}`);
}

function renderElement(
  element: ElementChild,
  depth: number,
  out: string[],
): void {
  const indent = '  '.repeat(depth);
  if (element.selfClosing) {
    out.push(`${indent}${openTagText(element)}`);
    return;
  }
  if (element.children.length === 0) {
    out.push(`${indent}${openTagText(element)}</${element.name}>`);
    return;
  }
  if (!hasElementChild(element)) {
    out.push(
      `${indent}${openTagText(element)}${leafText(element)}</${element.name}>`,
    );
    return;
  }
  out.push(`${indent}${openTagText(element)}`);
  for (const child of element.children) {
    renderChild(child, depth + 1, out);
  }
  out.push(`${indent}</${element.name}>`);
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
  const lines = [...prolog];
  renderElement(root, 0, lines);
  return `${lines.join('\n')}\n`;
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

export const dmeeHandler = createHandler<DmeeLike, typeof dmee>('DMEE', {
  schema: dmee,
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
