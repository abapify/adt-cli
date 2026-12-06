/**
 * Program (PROG) object handler for abapGit format
 */

import type { SerializedFile } from '../base';
import { randomUUID } from 'node:crypto';
import {
  FormatMaterializationError,
  type FormatSerializeOptions,
} from '@abapify/adt-plugin';
import { AdkInclude, AdkProgram } from '../adk';
import { prog, type InferAbapGitType } from '../../../schemas/generated';
import { createHandler } from '../base';
import { formatAbapGitXml } from '../xml-format';
import {
  buildProgTpoolItems,
  parseExistingProgTpool,
  PROG_TEXT_POOL_SOURCE_KEYS,
  type ProgTpoolItem,
} from './tpool';

/** Source components the PROG handler can map in explicit-source mode. */
const PROG_SOURCE_KEYS = new Set(['main', ...PROG_TEXT_POOL_SOURCE_KEYS]);

type ProgAbapGitType = InferAbapGitType<typeof prog>;

/**
 * Serialize options extended with the flow-supplied content of the object's
 * existing owned `<name>.prog.xml`, used to preserve `<TPOOL>` categories the
 * explicit source selection does not cover.
 */
type ProgramSerializeOptions = FormatSerializeOptions & {
  preservedProgXml?: string;
  /** Base-boundary checkouts preserve the existing report title. */
  progTpoolPreserveTitle?: boolean;
};

function programSubc(obj: AdkProgram | AdkInclude): string {
  if (obj.kind === AdkInclude.kind) return 'I';
  if (!obj.isLoaded) return '1';
  switch (((obj as any).dataSync as { programType?: string }).programType) {
    case 'modulePool':
      return 'M';
    case 'subroutinePool':
      return 'S';
    default:
      return '1';
  }
}

function programDirValues(obj: AdkProgram | AdkInclude) {
  return {
    PROGDIR: {
      NAME: obj.name ?? '',
      STATE: 'A',
      SUBC: programSubc(obj),
      FIXPT: 'X',
      UNICODE: 'X',
    },
  };
}

function programDescription(obj: AdkProgram | AdkInclude): string | undefined {
  const data = (obj as { dataSync?: { description?: string } }).dataSync;
  return typeof data?.description === 'string' ? data.description : undefined;
}

function assertProgramSourceKeys(sources: Record<string, string>): void {
  for (const key of Object.keys(sources)) {
    if (!PROG_SOURCE_KEYS.has(key)) {
      throw new FormatMaterializationError(
        'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
        `The PROG format handler cannot map source component "${key}".`,
      );
    }
  }
}

function isInclude(obj: AdkProgram | AdkInclude): boolean {
  return obj.kind === AdkInclude.kind;
}

function rejectsTextPoolSource(
  obj: AdkProgram | AdkInclude,
  sources: Record<string, string>,
): boolean {
  return (
    isInclude(obj) && PROG_TEXT_POOL_SOURCE_KEYS.some((key) => key in sources)
  );
}

function programTpoolItems(
  obj: AdkProgram | AdkInclude,
  sources: Record<string, string>,
  preservedXml: string | undefined,
  preserveTitle: boolean,
): ProgTpoolItem[] | undefined {
  if (rejectsTextPoolSource(obj, sources)) {
    throw new FormatMaterializationError(
      'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
      'Program includes do not own text pools; a text-pool component cannot map to a PROG/I include.',
    );
  }
  if (isInclude(obj)) return undefined;
  const preservedItems =
    preservedXml === undefined ? [] : parseExistingProgTpool(preservedXml);
  const items = buildProgTpoolItems({
    description: programDescription(obj),
    sources,
    preservedItems,
    preserveTitle,
  });
  return items.length > 0 ? items : undefined;
}

/** Sentinel prefix embedding a per-call uuid; survives the pretty formatter. */
function entrySentinel(): string {
  return `__ADT_TPOOL_ENTRY_${randomUUID()}_`;
}

/** Escape the XML text content the serializer would escape for text nodes. */
function escapeXmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Replace each defined `ENTRY` with a per-item sentinel: the pretty
 * formatter trims text tokens, which would corrupt entries with leading,
 * trailing, or whitespace-only content and desynchronize them from `LENGTH`.
 */
function tpoolValues(items: ProgTpoolItem[], sentinel: string) {
  return {
    item: items.map((item, index) => ({
      ...item,
      ...(item.ENTRY !== undefined ? { ENTRY: `${sentinel}${index}__` } : {}),
    })),
  };
}

/** Restore the exact, escaped `ENTRY` bytes after the formatted build. */
function restoreEntryValues(
  xml: string,
  items: ProgTpoolItem[],
  sentinel: string,
): string {
  let restored = xml;
  items.forEach((item, index) => {
    const entry = item.ENTRY;
    if (entry === undefined) return;
    restored = restored.replace(
      `<ENTRY>${sentinel}${index}__</ENTRY>`,
      // A replacer callback keeps JS replacement patterns (`$$`, `$&`, `$'`)
      // in ABAP text symbols literal instead of corrupting the XML bytes.
      () => `<ENTRY>${escapeXmlText(entry)}</ENTRY>`,
    );
  });
  return restored;
}

function programXml(
  obj: AdkProgram | AdkInclude,
  tpool: ProgTpoolItem[] | undefined,
): string {
  const sentinel = entrySentinel();
  const values = {
    ...programDirValues(obj),
    ...(tpool ? { TPOOL: tpoolValues(tpool, sentinel) } : {}),
  };
  // The `as unknown as` double cast is the established pattern in this
  // codebase for schema payload literals (see setSources below).
  const xml = prog.build(
    {
      abap: { version: '1.0', values },
      version: 'v1.0.0',
      serializer: 'LCL_OBJECT_PROG',
      serializer_version: 'v1.0.0',
    } as unknown as ProgAbapGitType,
    { pretty: true },
  );
  return formatAbapGitXml(
    tpool ? restoreEntryValues(xml, tpool, sentinel) : xml,
  );
}

async function serializeExplicitProgram(
  obj: AdkProgram | AdkInclude,
  objectName: string,
  sources: Record<string, string>,
  preservedXml: string | undefined,
  preserveTitle: boolean,
): Promise<SerializedFile[]> {
  assertProgramSourceKeys(sources);
  const files: SerializedFile[] = [];
  if (sources.main !== undefined) {
    files.push({ path: `${objectName}.prog.abap`, content: sources.main });
  }
  files.push({
    path: `${objectName}.prog.xml`,
    content: programXml(
      obj,
      programTpoolItems(obj, sources, preservedXml, preserveTitle),
    ),
  });
  return files;
}

async function serializeMutableProgram(
  obj: AdkProgram | AdkInclude,
  objectName: string,
): Promise<SerializedFile[]> {
  const source = await (obj as { getSource(): Promise<string> }).getSource();
  const files: SerializedFile[] = source
    ? [{ path: `${objectName}.prog.abap`, content: source }]
    : [];
  files.push({
    path: `${objectName}.prog.xml`,
    content: programXml(obj, undefined),
  });
  return files;
}

export const programHandler = createHandler<
  AdkProgram | AdkInclude,
  typeof prog
>('PROG', {
  schema: prog,
  version: 'v1.0.0',
  serializer: 'LCL_OBJECT_PROG',
  serializer_version: 'v1.0.0',

  // SAP → Git: Map ADK object to abapGit values
  toAbapGit: (obj) => programDirValues(obj),

  // Single source file
  getSource: (obj) => (obj as any).getSource(),

  serialize: async (object, ctx, options) => {
    const objectName = ctx.getObjectName(object);
    const programOptions = options as ProgramSerializeOptions | undefined;
    if (programOptions?.sources !== undefined) {
      return await serializeExplicitProgram(
        object,
        objectName,
        { ...programOptions.sources },
        programOptions.preservedProgXml,
        programOptions.progTpoolPreserveTitle === true,
      );
    }
    return await serializeMutableProgram(object, objectName);
  },

  // Git → SAP: Map abapGit values to ADK data
  // Returns data matching AbapProgramSchema structure
  fromAbapGit: ({ PROGDIR, TPOOL }) => {
    // Extract description from TPOOL (text pool) if available
    // TPOOL.item can be a single object or an array depending on XML parser
    const rawItems = TPOOL?.item ?? [];
    const items = Array.isArray(rawItems) ? rawItems : [rawItems];
    const descriptionEntry = items.find((t: any) => t.ID === 'R');

    // SUBC can be parsed as number or string depending on XML parser
    const subc = String(PROGDIR?.SUBC ?? '');

    const data = {
      name: (PROGDIR?.NAME ?? '').toUpperCase(),
      description: descriptionEntry?.ENTRY ?? 'Program',
      fixPointArithmetic: PROGDIR?.FIXPT === 'X',
      activeUnicodeCheck: PROGDIR?.UNICODE === 'X',
    };
    if (subc === 'I') return { ...data, type: 'PROG/I' };
    const baseProgramType =
      subc === 'S' ? 'subroutinePool' : 'executableProgram';
    return {
      ...data,
      type: 'PROG/P',
      programType: subc === 'M' ? 'modulePool' : baseProgramType,
    };
  },

  // Git → SAP: Set source files on ADK object
  // Note: `_pendingSource` is not declared on the public ADK interface —
  // it is an implementation detail for deferred source saving.
  // The `as unknown as` double cast is the established pattern in this codebase.
  setSources: (obj, sources) => {
    if (sources.main) {
      (obj as unknown as { _pendingSource: string })._pendingSource =
        sources.main;
    }
  },
});
