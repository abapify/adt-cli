/**
 * abapGit as a FormatPlugin.
 *
 * This is the thin adapter that plugs the abapGit handler registry into the
 * generic `FormatPlugin` contract defined by `@abapify/adt-plugin`. External
 * consumers (adt-export, adt-diff, adt-cli) interact with this plugin
 * **through the registry only** — they look it up with
 * `getFormatPlugin('abapgit')` and never import this package directly.
 *
 * Registration happens as a side-effect of importing `@abapify/adt-plugin-abapgit`;
 * the CLI bootstraps the registration once in `adt-cli/src/lib/cli.ts`.
 */

import {
  FormatMaterializationError,
  type FormatPlugin,
  type FormatHandler,
  type MaterializedFormatFile,
} from '@abapify/adt-plugin';
import { posix } from 'node:path';
import {
  getHandler as getAbapGitHandler,
  getSupportedTypes,
} from './handlers/registry';
import { parseAbapGitFilename } from './deserializer';
import { fugrCustomIncludeComponent } from './handlers/objects/fugr';
import { calculatePackageDir, parseFolderLogic } from './folder-logic';

type ParsedFilename = NonNullable<ReturnType<typeof parseAbapGitFilename>>;

/**
 * Exported for unit tests: filename → role/source-component classification.
 * The optional `sources` are the current materialize call's explicit
 * sources; FUGR custom includes are recognized per call from their
 * `include:`-prefixed keys (no shared module state).
 */
/** `true` when the parsed FUGR filename is the group's TOP include. */
function isFugrTopInclude(parsed: ParsedFilename, suffix: string): boolean {
  return (
    parsed.type.toLowerCase() === 'fugr' &&
    suffix.toLowerCase() === `l${parsed.name.toLowerCase()}top`
  );
}

/**
 * Custom embedded FUGR includes carry the unambiguous `include:<name>`
 * source component, derived per call from the explicit sources, so they
 * never alias a function-module component of the same bare filename
 * suffix. FUGR files materialized without explicit sources (live
 * discovery) have no `include:` keys to derive from and keep the bare
 * suffix component, exactly like function modules.
 */
function fugrIncludeSourceComponent(
  parsed: ParsedFilename,
  suffix: string,
  sources?: Readonly<Record<string, string>>,
): string | undefined {
  const fugrType = parsed.type.toLowerCase();
  if (fugrType !== 'fugr' && fugrType !== 'fugs') return undefined;
  return fugrCustomIncludeComponent(suffix, sources);
}

/** Source component for PROG text-pool `.properties` files, if textual. */
function textPoolSourceComponent(
  parsed: ParsedFilename,
  suffix: string,
): string | undefined {
  const textPoolMatch = /^(texts|selections|headings)\.[a-z]{2}$/i.exec(suffix);
  if (parsed.extension !== 'properties' || !textPoolMatch) return undefined;
  const segment = textPoolMatch[1]?.toLowerCase();
  if (!segment) {
    throw new FormatMaterializationError(
      'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
      'The text-pool filename parser produced no part segment.',
    );
  }
  return segment === 'texts' ? 'symbols' : segment;
}

export function classifyFile(
  parsed: ParsedFilename,
  handler: FormatHandler,
  sources?: Readonly<Record<string, string>>,
): { role: 'metadata' } | { role: 'source'; sourceComponent: string } {
  if (parsed.extension === 'xml' || parsed.extension === 'json') {
    return { role: 'metadata' };
  }

  // Filenames escape `/` in namespace names as `#` (`#ns#fm_demo`), while
  // source components carry the decoded ADT identity (`/ns/fm_demo`) —
  // decode the suffix so TOP-include matching and FM components align.
  const suffix = parsed.suffix?.replaceAll('#', '/');
  if (!suffix) {
    return { role: 'source', sourceComponent: 'main' };
  }

  if (isFugrTopInclude(parsed, suffix)) {
    return { role: 'source', sourceComponent: 'main' };
  }

  const includeComponent = fugrIncludeSourceComponent(parsed, suffix, sources);
  if (includeComponent) {
    return { role: 'source', sourceComponent: includeComponent };
  }

  const textPoolComponent = textPoolSourceComponent(parsed, suffix);
  if (textPoolComponent) {
    return { role: 'source', sourceComponent: textPoolComponent };
  }

  const sourceComponent = handler.suffixToSourceKey?.[suffix] ?? suffix;
  return { role: 'source', sourceComponent };
}

function assertSupportsExplicitSources(
  handler: FormatHandler,
  objectType: string,
  sources?: Readonly<Record<string, string>>,
): void {
  if (!sources) return;
  if (Object.keys(sources).length === 0) return;
  if (handler.supportsExplicitSources) return;
  throw new FormatMaterializationError(
    'FORMAT_SOURCE_COMPONENT_UNSUPPORTED',
    `abapGit handler for "${objectType}" does not support explicit source selection.`,
  );
}

/** Serialize option key carrying the preserved object XML metadata content. */
const PRESERVED_PROG_XML_OPTION = 'preservedProgXml';
/** Serialize option key preserving the existing report title in base mode. */
const PROG_TPOOL_PRESERVE_TITLE_OPTION = 'progTpoolPreserveTitle';
/** Serialize option key carrying the preserved class XML metadata content. */
const PRESERVED_CLAS_XML_OPTION = 'preservedClasXml';

/** Trailing materialization inputs forwarded to the handler serialize call. */
interface MaterializeFileOptions {
  sources?: Readonly<Record<string, string>>;
  format?: 'aff' | 'legacy';
  preservedProgXml?: string;
  progTpoolPreserveTitle?: boolean;
  preservedClasXml?: string;
}

async function buildMaterializedFiles(
  handler: FormatHandler,
  object: unknown,
  packageDir: string,
  options: MaterializeFileOptions = {},
): Promise<MaterializedFormatFile[]> {
  const { sources } = options;
  // An explicit `symbols` source replaces all preserved class symbols, so
  // the preserved class XML is not forwarded (and never parsed) then.
  const hasExplicitSymbols = sources !== undefined && 'symbols' in sources;
  const serialized = await handler.serialize(object, {
    ...(sources !== undefined ? { sources } : {}),
    ...(options.format !== undefined ? { format: options.format } : {}),
    ...(options.preservedProgXml !== undefined
      ? { preservedProgXml: options.preservedProgXml }
      : {}),
    ...(options.progTpoolPreserveTitle === true
      ? { progTpoolPreserveTitle: true }
      : {}),
    ...(options.preservedClasXml !== undefined && !hasExplicitSymbols
      ? { preservedClasXml: options.preservedClasXml }
      : {}),
  });
  return serialized
    .map((file): MaterializedFormatFile => {
      const parsed = parseAbapGitFilename(file.path);
      const classification = parsed
        ? classifyFile(parsed, handler, sources)
        : { role: 'source' as const, sourceComponent: 'main' };
      const path = posix.join('src', packageDir, file.path);
      return {
        ...file,
        path,
        ...classification,
      };
    })
    .sort((left, right) => {
      if (left.path < right.path) return -1;
      return left.path > right.path ? 1 : 0;
    });
}

export const abapgitFormatPlugin: FormatPlugin = {
  id: 'abapgit',
  description: 'abapGit serialization format',

  // `supportedTypes` is backed by the live handler registry so registering
  // additional handlers at import time is reflected here without extra work.
  get supportedTypes(): ReadonlyArray<string> {
    return getSupportedTypes();
  },

  getHandler(type: string): FormatHandler | undefined {
    // The concrete abapGit `ObjectHandler` is a structural superset of the
    // generic `FormatHandler`, so this is just a widening cast.
    const handler = getAbapGitHandler(type) as unknown as
      FormatHandler | undefined;
    return handler
      ? {
          ...handler,
          supportsExplicitSources: handler.supportsExplicitSources ?? false,
        }
      : undefined;
  },

  async materialize(input) {
    const handler = this.getHandler(input.objectType);
    if (!handler) {
      throw new FormatMaterializationError(
        'FORMAT_OBJECT_TYPE_UNSUPPORTED',
        `abapGit does not support object type "${input.objectType}".`,
      );
    }

    assertSupportsExplicitSources(handler, input.objectType, input.sources);

    const folderLogic =
      parseFolderLogic(input.formatOptions?.folderLogic) ?? 'prefix';
    const packageDir = calculatePackageDir([...input.packagePath], folderLogic);
    const preservedOption = input.formatOptions?.[PRESERVED_PROG_XML_OPTION];
    const preservedProgXml =
      typeof preservedOption === 'string' ? preservedOption : undefined;
    const preserveTitle =
      input.formatOptions?.[PROG_TPOOL_PRESERVE_TITLE_OPTION] === true;
    const preservedClasOption =
      input.formatOptions?.[PRESERVED_CLAS_XML_OPTION];
    const preservedClasXml =
      typeof preservedClasOption === 'string' ? preservedClasOption : undefined;
    const files = await buildMaterializedFiles(
      handler,
      input.object,
      packageDir,
      {
        sources: input.sources,
        format: input.formatOptions?.format as 'aff' | 'legacy' | undefined,
        preservedProgXml,
        progTpoolPreserveTitle: preserveTitle,
        preservedClasXml,
      },
    );
    return { files };
  },

  parseFilename(filename: string) {
    const parsed = parseAbapGitFilename(filename);
    return parsed ?? undefined;
  },
};

export default abapgitFormatPlugin;
