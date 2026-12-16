/**
 * Function Group (FUGR) object handler for abapGit format
 *
 * FUGR is a compound object — abapGit serializes it as multiple files:
 *   {name}.fugr.xml                      — Main metadata (AREAT + INCLUDES + FUNCTIONS)
 *   {name}.fugr.l{name}top.abap          — TOP-include source (editable)
 *   {name}.fugr.l{name}top.xml           — TOP-include PROGDIR metadata
 *   {name}.fugr.sapl{name}.abap          — Main program source (system-generated)
 *   {name}.fugr.sapl{name}.xml           — Main program PROGDIR metadata
 *   {name}.fugr.{funcname}.abap          — Function module source (per FM)
 *   {name}.fugr.{include}.abap           — Custom include source (per FUGR/I)
 *   {name}.fugr.{include}.xml            — Custom include PROGDIR metadata
 *
 * Note: FM metadata is stored INSIDE the main XML under <FUNCTIONS>,
 * NOT in separate per-FM XML files (that's how abapGit works).
 * Custom embedded includes (FUGR/I) are listed under <INCLUDES> in the
 * main XML and materialize as distinct source-map components keyed
 * `include:<name_lower>` so they are never serialized as function modules.
 */

import { AdkFunctionGroup, AdkFunctionInclude } from '../adk';
import { fugr, prog, type InferAbapGitType } from '../../../schemas/generated';
import {
  createHandler,
  unwrapData,
  type HandlerContext,
  type SerializedFile,
} from '../base';
import { shouldIncludeSource } from '../source-inclusion';
import { formatAbapGitXml } from '../xml-format';

type FugrObject = InstanceType<typeof AdkFunctionGroup>;
type FugrContext = HandlerContext<FugrObject>;
type SourceMap = Readonly<Record<string, string>> | undefined;

function buildMainXmlFile(
  obj: FugrObject,
  objectName: string,
  nameUpper: string,
  functions: Record<string, unknown>[],
  customIncludeNamesUpper: readonly string[],
  ctx: FugrContext,
): SerializedFile {
  const values: Record<string, unknown> = {
    AREAT: (obj as any).description ?? '',
    INCLUDES: {
      SOBJ_NAME: [
        `L${nameUpper}TOP`,
        `SAPL${nameUpper}`,
        ...customIncludeNamesUpper,
      ],
    },
  };
  if (functions.length > 0) {
    values.FUNCTIONS = { item: functions };
  }
  const serializer = `LCL_OBJECT_${ctx.type}`;
  const fullPayload = {
    abapGit: {
      abap: { version: '1.0', values },
      version: 'v1.0.0',
      serializer,
      serializer_version: 'v1.0.0',
    },
  };
  const xmlContent = formatAbapGitXml(
    fugr.build(fullPayload, { pretty: true }),
  );
  return ctx.createFile(`${objectName}.${ctx.fileExtension}.xml`, xmlContent);
}

type FmList = {
  fmItems: FmDescriptor[];
  functions: Record<string, unknown>[];
  includeItems: IncludeDescriptor[];
  customIncludeNamesUpper: string[];
};

/**
 * Source-map key prefix for embedded function-group includes (FUGR/I).
 * Flow manifest components and explicit serialize sources carry custom
 * includes as `include:<name_lower>` so they can never be mistaken for
 * function modules, whose bare keys serialize under <FUNCTIONS>.
 */
const INCLUDE_SOURCE_PREFIX = 'include:';

/** Deterministic code-point ordering for include names. */
function compareIncludeNames(left: string, right: string): number {
  if (left < right) return -1;
  return left > right ? 1 : 0;
}

/**
 * Custom-include names (lowercase decoded identities) carried by an
 * explicit source map under the `include:` prefix. Classification is
 * derived per call from the caller's own sources — no module-global
 * state — so concurrent materialize() calls cannot race across awaits
 * and direct classifyFile() calls never observe stale registrations.
 */
export function fugrIncludeNamesFromSources(
  sources: Readonly<Record<string, string>> | undefined,
): ReadonlySet<string> {
  const names = new Set<string>();
  if (!sources) return names;
  for (const key of Object.keys(sources)) {
    if (!key.toLowerCase().startsWith(INCLUDE_SOURCE_PREFIX)) continue;
    const name = key.slice(INCLUDE_SOURCE_PREFIX.length).toLowerCase();
    if (name !== '') names.add(name);
  }
  return names;
}

/**
 * The `include:<name_lower>` source component for a FUGR filename suffix
 * when the current call's explicit sources carry that custom include,
 * otherwise undefined (function modules keep their bare-name component).
 */
export function fugrCustomIncludeComponent(
  suffixDecoded: string,
  sources: Readonly<Record<string, string>> | undefined,
): string | undefined {
  const lower = suffixDecoded.toLowerCase();
  return fugrIncludeNamesFromSources(sources).has(lower)
    ? `${INCLUDE_SOURCE_PREFIX}${lower}`
    : undefined;
}

function deriveFmList(
  suppliedSources: SourceMap,
  sourceKeyName: string,
): FmList {
  if (!suppliedSources) {
    return {
      fmItems: [],
      functions: [],
      includeItems: [],
      customIncludeNamesUpper: [],
    };
  }
  // Source-map keys carry the decoded ADT identity (`l/ns/fg_demotop`), not
  // the legacy `#`-escaped filename form of the object name.
  const topKey = `l${sourceKeyName}top`;
  const lowerTopKey = topKey.toLowerCase();
  const lowerSap = `sapl${sourceKeyName}`.toLowerCase();
  const fmItems: FmDescriptor[] = [];
  const includeItems: IncludeDescriptor[] = [];
  for (const key of Object.keys(suppliedSources)) {
    const lower = key.toLowerCase();
    if (lower.startsWith(INCLUDE_SOURCE_PREFIX)) {
      // Custom embedded include: strip the unambiguous prefix and keep the
      // decoded ADT identity (lowercase, `/NS/...` form) as the name.
      const name = key.slice(INCLUDE_SOURCE_PREFIX.length).toLowerCase();
      if (name !== '' && name !== lowerTopKey && name !== lowerSap) {
        includeItems.push({ key, name });
      }
      continue;
    }
    if (lower === 'main' || lower === lowerTopKey || lower === lowerSap) {
      continue;
    }
    fmItems.push({ key, name: lower });
  }
  includeItems.sort((left, right) =>
    compareIncludeNames(left.name, right.name),
  );
  const functions = fmItems.map((fm: any) => ({
    FUNCNAME: fm.key.toUpperCase(),
  }));
  return {
    fmItems,
    functions,
    includeItems,
    customIncludeNamesUpper: includeItems.map((item) =>
      item.name.toUpperCase(),
    ),
  };
}

/** Resolve a source-map key case-insensitively with exact-case preference:
 * ADT source identity keys are usually lowercase, but a mixed-case feed key
 * must not silently omit the TOP include that deriveFmList() still excludes
 * from the function-module list. */
function suppliedSourceIgnoringCase(
  sources: NonNullable<SourceMap>,
  key: string,
): string | undefined {
  const exact = sources[key];
  if (exact !== undefined) return exact;
  const lower = key.toLowerCase();
  const match = Object.keys(sources).find(
    (candidate) => candidate.toLowerCase() === lower,
  );
  return match === undefined ? undefined : sources[match];
}

async function buildTopSourceFile(
  obj: FugrObject,
  objectName: string,
  sourceKeyName: string,
  suppliedSources: SourceMap,
  ctx: FugrContext,
): Promise<SerializedFile | undefined> {
  const hasExplicitSources = suppliedSources !== undefined;
  // Source-map keys carry the decoded ADT identity (`l/ns/fg_demotop`).
  const topKey = `l${sourceKeyName}top`;
  const suppliedTopSource = suppliedSources
    ? (suppliedSources.main ??
      suppliedSourceIgnoringCase(suppliedSources, topKey))
    : undefined;
  try {
    const topSource =
      suppliedTopSource !== undefined || !hasExplicitSources
        ? (suppliedTopSource ?? (await (obj as any).getSource()))
        : undefined;
    if (shouldIncludeSource(topSource, suppliedTopSource)) {
      return ctx.createFile(
        `${objectName}.${ctx.fileExtension}.l${objectName}top.abap`,
        topSource,
      );
    }
  } catch {
    // Source not available — skip
  }
  return undefined;
}

function buildProgramFiles(
  objectName: string,
  nameUpper: string,
  fixpt: string,
  ctx: FugrContext,
): SerializedFile[] {
  const ext = ctx.fileExtension;
  return [
    ctx.createFile(
      `${objectName}.${ext}.l${objectName}top.xml`,
      buildProgdirXml(`L${nameUpper}TOP`, 'I', fixpt),
    ),
    ctx.createFile(
      `${objectName}.${ext}.sapl${objectName}.abap`,
      buildMainProgramSource(nameUpper),
    ),
    ctx.createFile(
      `${objectName}.${ext}.sapl${objectName}.xml`,
      buildProgdirXml(`SAPL${nameUpper}`, 'F', fixpt),
    ),
  ];
}

async function buildFunctionModuleFiles(
  obj: FugrObject,
  fmItems: FmDescriptor[],
  suppliedSources: SourceMap,
  ctx: FugrContext,
): Promise<SerializedFile[]> {
  const objectName = ctx.getObjectName(obj);
  const files: SerializedFile[] = [];
  const hasExplicitSources = suppliedSources !== undefined;
  for (const fm of fmItems) {
    const sourceKey = fm.key ?? fm.name;
    // Legacy abapGit filenames escape `/` in namespaced FM names as `#`.
    const funcName = fm.name.toLowerCase().replaceAll('/', '#');
    const suppliedFmSource = suppliedSources?.[sourceKey];
    if (hasExplicitSources && suppliedFmSource === undefined) {
      continue;
    }
    try {
      const source =
        suppliedFmSource ??
        (await obj.client.adt.functions.groups.fmodules.source.main.get(
          obj.name,
          fm.name,
        ));
      if (shouldIncludeSource(source, suppliedFmSource)) {
        files.push(
          ctx.createFile(
            `${objectName}.${ctx.fileExtension}.${funcName}.abap`,
            source,
          ),
        );
      }
    } catch {
      // Source not available — skip
    }
  }
  return files;
}

/**
 * Build per-include source + PROGDIR files for custom embedded includes.
 * Filenames escape `/` in namespaced include names as `#`, preserving the
 * same convention as function-module files. Live source reads go through
 * the ADK boundary (`AdkFunctionInclude.getSource()`); a failed read
 * propagates instead of emitting an incomplete export whose main XML
 * still lists the include.
 */
async function buildCustomIncludeFiles(
  obj: FugrObject,
  includeItems: IncludeDescriptor[],
  suppliedSources: SourceMap,
  fixpt: string,
  ctx: FugrContext,
): Promise<SerializedFile[]> {
  const objectName = ctx.getObjectName(obj);
  const ext = ctx.fileExtension;
  const files: SerializedFile[] = [];
  const hasExplicitSources = suppliedSources !== undefined;
  for (const include of includeItems) {
    const sourceKey = include.key ?? include.name;
    const includeFileName = include.name.toLowerCase().replaceAll('/', '#');
    const suppliedSource = suppliedSources?.[sourceKey];
    if (hasExplicitSources && suppliedSource === undefined) {
      continue;
    }
    const source =
      suppliedSource ??
      (await new AdkFunctionInclude(
        { client: obj.client },
        obj.name,
        include.name,
      ).getSource());
    // A successful read is always retained — including an empty '' live
    // read, which must round-trip just like an explicit '' source so an
    // import can clear an existing include. (Failed reads propagate
    // above and never reach this point.)
    if (source !== undefined) {
      files.push(
        ctx.createFile(`${objectName}.${ext}.${includeFileName}.abap`, source),
        ctx.createFile(
          `${objectName}.${ext}.${includeFileName}.xml`,
          buildProgdirXml(include.name.toUpperCase(), 'I', fixpt),
        ),
      );
    }
  }
  return files;
}

/**
 * Map ADT processingType to abapGit REMOTE_CALL flag
 */
function processingTypeToRemoteCall(
  processingType?: string,
): string | undefined {
  switch (processingType) {
    case 'rfc':
      return 'R';
    case 'update':
      return undefined; // UPDATE_TASK handles this
    default:
      return undefined;
  }
}

/**
 * Map abapGit REMOTE_CALL flag to ADT processingType
 */
function remoteCallToProcessingType(
  remoteCall?: string,
  updateTask?: string,
): string {
  if (remoteCall === 'R') return 'rfc';
  if (updateTask && updateTask !== '' && updateTask !== ' ') return 'update';
  return 'normal';
}

/**
 * Decode FUGR source suffix keys from filename form to ADT identity:
 * filenames escape `/` as `#` (namespaced groups serialize as
 * `#ns#fg_demo.fugr.l#ns#fg_demotop.abap`), while source-map keys carry
 * the decoded identity — decode the suffix keys first.
 */
function decodeFugrSourceSuffixes(
  sources: Record<string, string>,
): Record<string, string> {
  const decodedSources: Record<string, string> = {};
  for (const [suffix, content] of Object.entries(sources)) {
    decodedSources[suffix.replaceAll('#', '/')] = content;
  }
  return decodedSources;
}

interface FugrSourceSplit {
  fmSources: Record<string, string>;
  includeSources: Record<string, string>;
}

/**
 * Split decoded FUGR sources into function-module sources and custom
 * embedded-include sources. A suffix is a custom embedded include
 * (FUGR/I) when it carries the `include:` source-key prefix or when the
 * main XML `<INCLUDES>` list names it (beyond the system TOP/SAPL
 * programs) — never classify those as function modules. Include keys are
 * stored lowercased so deserializer lookups are case-insensitive.
 */
function splitFugrSources(
  obj: FugrObject,
  decodedSources: Record<string, string>,
): FugrSourceSplit {
  const name = obj.name.toLowerCase();
  const topKey = `l${name}top`;
  const mainProgramKey = `sapl${name}`;
  const knownIncludes = new Set(
    ((obj as unknown as { _includeNames?: string[] })._includeNames ?? []).map(
      (includeName) => includeName.toLowerCase(),
    ),
  );
  const fmSources: Record<string, string> = {};
  const includeSources: Record<string, string> = {};
  for (const [suffix, content] of Object.entries(decodedSources)) {
    const classification = classifyFugrSuffix(
      suffix,
      topKey,
      mainProgramKey,
      knownIncludes,
    );
    if (classification.kind === 'include') {
      includeSources[classification.name] = content;
    } else if (classification.kind === 'fm') {
      // FM source — key is the function name (lowercase)
      fmSources[suffix] = content;
    }
    // 'system' suffixes (main/TOP/SAPL) are skipped here; TOP is handled
    // as the group's pending main source by setSources.
  }
  return { fmSources, includeSources };
}

type FugrSuffixClassification =
  { kind: 'system' } | { kind: 'include'; name: string } | { kind: 'fm' };

/** Classify one decoded FUGR source suffix (flat, no nested branching). */
function classifyFugrSuffix(
  suffix: string,
  topKey: string,
  mainProgramKey: string,
  knownIncludes: ReadonlySet<string>,
): FugrSuffixClassification {
  const lowerSuffix = suffix.toLowerCase();
  if (
    lowerSuffix === 'main' ||
    lowerSuffix === topKey ||
    lowerSuffix === mainProgramKey
  ) {
    return { kind: 'system' };
  }
  if (lowerSuffix.startsWith(INCLUDE_SOURCE_PREFIX)) {
    const name = lowerSuffix.slice(INCLUDE_SOURCE_PREFIX.length);
    const isSystem = name === topKey || name === mainProgramKey;
    return isSystem ? { kind: 'system' } : { kind: 'include', name };
  }
  return knownIncludes.has(lowerSuffix)
    ? { kind: 'include', name: lowerSuffix }
    : { kind: 'fm' };
}

function createFunctionGroupHandler(type: 'FUGR' | 'FUGS') {
  return createHandler<FugrObject, typeof fugr>(type, {
    schema: fugr,
    version: 'v1.0.0',
    serializer: `LCL_OBJECT_${type}`,
    serializer_version: 'v1.0.0',

    // SAP → Git: Map ADK object to abapGit values
    // Note: FUNCTIONS are added dynamically in the custom serialize method
    toAbapGit: (raw) => {
      const obj = unwrapData<FugrObject>(raw);

      const name = obj.name.toUpperCase();
      return {
        AREAT: (obj as any).description ?? '',
        INCLUDES: {
          SOBJ_NAME: [`L${name}TOP`, `SAPL${name}`],
        },
      };
    },

    // Custom serialize: generate the full multi-file structure including FMs.
    serialize: async (obj, ctx, options) => {
      const objectName = ctx.getObjectName(obj); // lowercase, `#`-escaped
      // Source-map keys carry the decoded ADT identity, not the escaped
      // filename form: `/NS/FG_DEMO` serializes as `#ns#fg_demo` filenames
      // but sources are keyed `l/ns/fg_demotop` / `sapl/ns/fg_demo`.
      const sourceKeyName = objectName.replaceAll('#', '/');
      const nameUpper = obj.name.toUpperCase();
      const suppliedSources: SourceMap = options?.sources;
      const hasExplicitSources = suppliedSources !== undefined;

      let fmItems: FmDescriptor[];
      let functions: Record<string, unknown>[];
      let includeItems: IncludeDescriptor[];
      let customIncludeNamesUpper: string[];
      if (hasExplicitSources) {
        ({ fmItems, functions, includeItems, customIncludeNamesUpper } =
          deriveFmList(suppliedSources, sourceKeyName));
      } else {
        fmItems = await discoverFunctionModules(obj);
        functions = await serializeFunctions(obj, fmItems);
        includeItems = await discoverFunctionGroupIncludes(obj);
        customIncludeNamesUpper = includeItems.map((item) =>
          item.name.toUpperCase(),
        );
      }
      const data = ctx.getData(obj);
      const fixpt = data.fixPointArithmetic ? 'X' : '';

      const topFile = await buildTopSourceFile(
        obj,
        objectName,
        sourceKeyName,
        suppliedSources,
        ctx,
      );
      return [
        buildMainXmlFile(
          obj,
          objectName,
          nameUpper,
          functions,
          customIncludeNamesUpper,
          ctx,
        ),
        ...(topFile ? [topFile] : []),
        ...buildProgramFiles(objectName, nameUpper, fixpt, ctx),
        ...(await buildFunctionModuleFiles(obj, fmItems, suppliedSources, ctx)),
        ...(await buildCustomIncludeFiles(
          obj,
          includeItems,
          suppliedSources,
          fixpt,
          ctx,
        )),
      ];
    },

    // Git → SAP: Map abapGit values to ADK data
    fromAbapGit: ({ AREAT, FUNCTIONS, INCLUDES }) => ({
      name: '', // Resolved from filename by deserializer
      type: 'FUGR/F',
      description: AREAT,
      language: 'EN',
      masterLanguage: 'EN',
      // Store FUNCTIONS metadata for the deserializer to extract child FMs
      _functions: FUNCTIONS,
      // Store the raw INCLUDES list so setSources/deserializer can tell
      // custom embedded includes (FUGR/I) apart from function modules.
      _includes: extractIncludeNames(INCLUDES),
    }),

    // Git → SAP: Set source files on ADK object
    // FUGR sources arrive with dynamic suffixes like l{name}top and sapl{name}.
    // The TOP-include (l{name}top) is the main editable source.
    // FM sources arrive with the FM name as suffix key.
    setSources: (obj, sources) => {
      const decodedSources = decodeFugrSourceSuffixes(sources);
      const topKey = `l${obj.name.toLowerCase()}top`;
      // Case-insensitive TOP lookup: a mixed-case filename suffix
      // (`Lzfg_DemoTop`) must still land on the group's pending source
      // instead of falling through to the FM source map.
      const topEntry = Object.entries(decodedSources).find(
        ([suffix]) => suffix.toLowerCase() === topKey,
      );
      const mainSource = decodedSources.main ?? topEntry?.[1];
      if (mainSource !== undefined) {
        (obj as unknown as { _pendingSource: string })._pendingSource =
          mainSource;
      }

      const { fmSources, includeSources } = splitFugrSources(
        obj,
        decodedSources,
      );

      // Store FM sources on the object for the deserializer to extract later
      if (Object.keys(fmSources).length > 0) {
        (
          obj as unknown as { _pendingFmSources: Record<string, string> }
        )._pendingFmSources = fmSources;
      }
      if (Object.keys(includeSources).length > 0) {
        (
          obj as unknown as {
            _pendingIncludeSources: Record<string, string>;
          }
        )._pendingIncludeSources = includeSources;
      }
      // Note: sapl{name} (main program) is system-generated and not deployed via ADT
    },
  });
}

export const functionGroupHandler = createFunctionGroupHandler('FUGR');

// FUGS (function group with screens) inherits the full FUGR serializer
// upstream — same payload, same multi-file layout, .fugs extension.
export const functionGroupScreensHandler = createFunctionGroupHandler('FUGS');

// ============================================
// Serialization helpers
// ============================================

/**
 * Minimal FM descriptor discovered from object structure
 */
interface FmDescriptor {
  name: string;
  type?: string;
  /** Original source-map key when the list was derived from explicit sources. */
  key?: string;
}

/**
 * Minimal custom-include descriptor (explicit sources or discovery).
 */
interface IncludeDescriptor {
  /** Decoded ADT identity, lowercase (`/ns/lfgf01` form). */
  name: string;
  /** Original source-map key when derived from explicit sources. */
  key?: string;
}

/**
 * Discover child function modules via object structure endpoint.
 * Falls back to empty list if the endpoint is unavailable.
 */
async function discoverFunctionModules(
  obj: InstanceType<typeof AdkFunctionGroup>,
): Promise<FmDescriptor[]> {
  try {
    const response = await obj.client.adt.functions.groups.objectstructure(
      obj.name,
    );

    // Parse object structure XML to extract FM entries
    // The response contains <objectStructureElement> items with type="FUGR/FF"
    const responseStr = String(response);
    const fmNames: FmDescriptor[] = [];
    const regex = /type="FUGR\/FF"[^>]*adtcore:name="([^"]+)"/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(responseStr)) !== null) {
      fmNames.push({ name: match[1] });
    }

    // Also try alternate attribute order
    const regex2 = /adtcore:name="([^"]+)"[^>]*type="FUGR\/FF"/g;
    while ((match = regex2.exec(responseStr)) !== null) {
      const name = match[1];
      if (name && !fmNames.some((f: any) => f.name === name)) {
        fmNames.push({ name });
      }
    }

    return fmNames;
  } catch {
    return [];
  }
}

/**
 * Discover custom embedded includes through the ADK boundary
 * (`AdkFunctionInclude.listInGroup`). The system TOP/SAPL programs are
 * excluded there (mirroring deriveFmList/extractCustomIncludeNames) so
 * live discovery never emits duplicate <SOBJ_NAME> entries or files.
 * Discovery failures propagate: a failed read must not be mistaken for
 * a group without custom includes. Exported for unit tests.
 */
export async function discoverFunctionGroupIncludes(
  obj: InstanceType<typeof AdkFunctionGroup>,
): Promise<IncludeDescriptor[]> {
  const names = await AdkFunctionInclude.listInGroup(obj.name, {
    client: obj.client,
  });
  return names.map((name) => ({ name }));
}

/**
 * Serialize function module metadata into abapGit FUNCTIONS format.
 * Fetches each FM's metadata via the ADT fmodules contract.
 */
async function serializeFunctions(
  obj: InstanceType<typeof AdkFunctionGroup>,
  fmItems: FmDescriptor[],
): Promise<Record<string, unknown>[]> {
  const functions: Record<string, unknown>[] = [];

  for (const fm of fmItems) {
    try {
      const response = await obj.client.adt.functions.groups.fmodules.get(
        obj.name,
        fm.name,
      );
      const fmData = (response as Record<string, unknown>)
        ?.abapFunctionModule as Record<string, unknown> | undefined;
      if (!fmData) continue;

      // Map ADT metadata to abapGit FUNCTIONS format
      const item: Record<string, unknown> = {
        FUNCNAME: fm.name.toUpperCase(),
        SHORT_TEXT: fmData.description ?? '',
      };

      // Map processing type flags
      const remoteCall = processingTypeToRemoteCall(
        fmData.processingType as string | undefined,
      );
      if (remoteCall) item.REMOTE_CALL = remoteCall;
      if (fmData.basXMLEnabled) item.REMOTE_BASXML = 'X';

      functions.push(item);
    } catch {
      // FM metadata not available — add minimal entry
      functions.push({ FUNCNAME: fm.name.toUpperCase() });
    }
  }

  return functions;
}

// ============================================
// Exported helpers (used by deserializer)
// ============================================

/**
 * Extract function module descriptors from parsed abapGit FUNCTIONS data.
 * Used by the deserializer to create child AdkFunctionModule objects.
 */
export interface FugrFunctionDescriptor {
  funcName: string;
  shortText?: string;
  processingType: string;
  basXMLEnabled: boolean;
}

export function extractFunctionDescriptors(
  functions: unknown,
): FugrFunctionDescriptor[] {
  if (!functions) return [];

  // Handle both { item: [...] } and direct array forms
  const functionsRecord = functions as Record<string, unknown> | undefined;
  let items: Record<string, unknown>[];
  if (Array.isArray(functions)) {
    items = functions as Record<string, unknown>[];
  } else if (Array.isArray(functionsRecord?.item)) {
    items = functionsRecord.item as Record<string, unknown>[];
  } else if (functionsRecord?.item) {
    items = [functionsRecord.item as Record<string, unknown>];
  } else {
    items = [];
  }

  return (items as Array<Record<string, unknown>>).map((fm: any) => ({
    funcName: String((fm.FUNCNAME as string | undefined) ?? ''),
    shortText: fm.SHORT_TEXT
      ? String(fm.SHORT_TEXT as string | number | boolean)
      : undefined,
    processingType: remoteCallToProcessingType(
      fm.REMOTE_CALL as string | undefined,
      fm.UPDATE_TASK as string | undefined,
    ),
    basXMLEnabled: fm.REMOTE_BASXML === 'X',
  }));
}

/**
 * Extract include names from parsed abapGit INCLUDES data.
 *
 * Handles the `{ SOBJ_NAME: string | string[] }` and bare-array forms.
 * Returns upper-case decoded ADT identities; callers filter out the
 * system TOP/SAPL programs for a concrete group.
 */
export function extractIncludeNames(includes: unknown): string[] {
  if (!includes) return [];
  const record = includes as Record<string, unknown>;
  const raw = Array.isArray(includes) ? includes : record.SOBJ_NAME;
  const list = (Array.isArray(raw) ? raw : [raw]).filter(
    (name): name is string => typeof name === 'string' && name !== '',
  );
  return list.map((name) => name.toUpperCase());
}

/**
 * Custom embedded include names (upper-case) from a raw INCLUDES list,
 * excluding the group's system TOP and SAPL programs.
 */
export function extractCustomIncludeNames(
  includes: unknown,
  groupName: string,
): string[] {
  const upper = groupName.toUpperCase();
  return extractIncludeNames(includes).filter(
    (name) => name !== `L${upper}TOP` && name !== `SAPL${upper}`,
  );
}

// ============================================
// XML building helpers
// ============================================

/**
 * Build PROGDIR XML for an include program through the typed PROG schema
 * (shared with the PROG handler).
 * PROGDIR is SAP-internal metadata that abapGit stores but ADT doesn't expose.
 * SUBC: I = Include, F = Function pool; RLOAD E applies only to the
 * function-pool main program.
 */
function buildProgdirXml(
  programName: string,
  subc: 'I' | 'F',
  fixpt: string,
): string {
  const values = {
    PROGDIR: {
      NAME: programName,
      STATE: 'A',
      SUBC: subc,
      ...(fixpt ? { FIXPT: fixpt } : {}),
      ...(subc === 'F' ? { RLOAD: 'E' } : {}),
      UCCHECK: 'X',
    },
  };
  const xml = prog.build(
    {
      abap: { version: '1.0', values },
      version: 'v1.0.0',
      serializer: 'LCL_OBJECT_PROG',
      serializer_version: 'v1.0.0',
    } as unknown as InferAbapGitType<typeof prog>,
    { pretty: true },
  );
  return formatAbapGitXml(xml);
}

/**
 * Build the standard main program source (SAPL{NAME}).
 * This is system-generated and contains INCLUDE declarations.
 */
function buildMainProgramSource(nameUpper: string): string {
  return `*******************************************************************
*   System-defined Include-files.                                 *
*******************************************************************
  INCLUDE L${nameUpper}TOP.                    " Global Declarations
  INCLUDE L${nameUpper}UXX.                    " Function Modules

*******************************************************************
*   User-defined Include-files (if necessary).                    *
*******************************************************************
* INCLUDE L${nameUpper}F...                    " Subroutines
* INCLUDE L${nameUpper}O...                    " PBO-Modules
* INCLUDE L${nameUpper}I...                    " PAI-Modules
* INCLUDE L${nameUpper}E...                    " Events
* INCLUDE L${nameUpper}P...                    " Local class implement.
* INCLUDE L${nameUpper}T99.                    " ABAP Unit tests
`;
}
