/**
 * abapGit Deserializer - Export (File → ADK)
 *
 * Reads abapGit format files and yields AdkObject instances.
 * Uses a true generator pattern for memory efficiency.
 *
 * Delegates type-specific deserialization to handlers via fromAbapGit().
 */

import type { FileTree, ExportOptions } from '@abapify/adt-plugin';
import { createAdk, type AdtClient, type AdkObject } from '@abapify/adk';
import { getHandler, getSupportedTypes } from './handlers';
import type { ObjectPayload } from './handlers/base';
import {
  parseAbapGitMetadata,
  resolvePackageFromDir,
  stripSlashes,
} from './folder-logic';
import { abapLangVerToAdt } from './handlers/lang';
import {
  extractCustomIncludeNames,
  extractFunctionDescriptors,
} from './handlers/objects/fugr';

/**
 * abapGit file naming convention:
 * - XML metadata: {name}.{type}.xml (e.g., zcl_myclass.clas.xml)
 * - AFF JSON metadata: {name}.{type}.json (e.g., zfoo.bdef.json)
 * - Source code: {name}.{type}.abap (e.g., zcl_myclass.clas.abap)
 * - Source includes: {name}.{type}.{suffix}.abap (e.g., zcl_myclass.clas.testclasses.abap)
 * - AFF source files: {name}.{type}.abdl, {name}.{type}.acds, {name}.{type}.asrvd
 */

import {
  decodeAbapGitObjectName,
  decodeAffObjectName,
  parseAbapGitFilename,
} from './filename-parser';

// Re-export for backward compatibility — format-plugin and other modules
// import parseAbapGitFilename from deserializer.
export { decodeAffObjectName, parseAbapGitFilename };

/** Narrow fail-closed error for the read-only PROG/PX import slice. */
export class AbapGitUnsupportedTextPoolImportError extends Error {
  readonly code = 'ABAPGIT_PROG_TEXTPOOL_IMPORT_UNSUPPORTED' as const;

  constructor(path: string) {
    super(
      `PROG/PX text-pool .properties import is not supported in this read-only slice: ${path}`,
    );
    this.name = 'AbapGitUnsupportedTextPoolImportError';
  }
}

/**
 * Fail-closed error for `.properties` files that are shaped like a PROG
 * text-pool companion (`{name}.prog….properties`) but are not accepted by
 * `parseAbapGitFilename` — e.g. an uppercase language suffix
 * (`texts.ENG`), an unknown text-pool segment, or a malformed language
 * token. Without this guard such files fall through the parser and get
 * attached as opaque binary companions, silently dropping their payload.
 */
export class AbapGitInvalidProgPropertiesCompanionError extends Error {
  readonly code = 'ABAPGIT_PROG_PROPERTIES_COMPANION_INVALID' as const;

  constructor(path: string) {
    super(
      `Invalid PROG .properties companion (not a valid text-pool filename shape): ${path}`,
    );
    this.name = 'AbapGitInvalidProgPropertiesCompanionError';
  }
}

/**
 * Companion shape for PROG `.properties` files: second dot-segment is the
 * `prog` type and the filename ends in `.properties`. Matched
 * case-insensitively — the binary-companion indexer uppercases the type
 * segment, so `PROG`/`Prog` variants would attach just the same. PROG
 * objects have no legitimate binary `.properties` companions (their only
 * `.properties` files are text pools), so anything the strict parser
 * rejects here is invalid input, never a payload to preserve.
 */
const PROG_PROPERTIES_COMPANION_SHAPE = /^[^.]+\.prog(?:\..*)?\.properties$/i;

/**
 * Group related files by object (name + type)
 */
interface ObjectFiles {
  name: string;
  type: string;
  /** Legacy XML metadata file path (if present) */
  xmlFile?: string;
  /** AFF JSON metadata file path (if present) */
  jsonFile?: string;
  sourceFiles: Array<{ path: string; suffix?: string; binary?: boolean }>;
}

/**
 * Resolve folder logic and start dir from .abapgit.xml
 */
async function resolveFolderConfig(fileTree: FileTree): Promise<{
  folderLogic: import('./folder-logic').FolderLogic;
  startDir: string;
  hasAbapGitXml: boolean;
}> {
  let folderLogic: import('./folder-logic').FolderLogic = 'prefix';
  let startDir = '';
  const hasAbapGitXml = await fileTree.exists('.abapgit.xml');
  if (hasAbapGitXml) {
    try {
      const xml = await fileTree.read('.abapgit.xml');
      const meta = parseAbapGitMetadata(xml);
      folderLogic = meta.folderLogic;
      startDir = stripSlashes(meta.startingFolder);
    } catch {
      // Fall through to defaults if XML parsing fails
    }
  }
  return { folderLogic, startDir, hasAbapGitXml };
}

/**
 * Parse a metadata file path into an object key and register it in the map.
 */
function registerMetadataFile(
  path: string,
  supportedTypes: Set<string>,
  objectMap: Map<string, ObjectFiles>,
  field: 'xmlFile' | 'jsonFile',
): void {
  const filename = path.slice(path.lastIndexOf('/') + 1);
  const parsed = parseAbapGitFilename(filename);
  if (!parsed) return;
  if (!supportedTypes.has(parsed.type.toLowerCase())) return;
  if (parsed.suffix) return;

  const key = `${parsed.name}:${parsed.type}`;
  if (!objectMap.has(key)) {
    objectMap.set(key, {
      name: parsed.name,
      type: parsed.type,
      sourceFiles: [],
    });
  }
  objectMap.get(key)![field] = path;
}

/**
 * PROG/PX `.properties` files are exact immutable checkout outputs in this
 * slice, but import/write support is intentionally absent. Refuse them loudly
 * instead of silently dropping owned payload bytes during deserialization.
 */
function assertNoUnsupportedTextPoolProperties(allFiles: string[]): void {
  for (const sourcePath of allFiles) {
    const filename = sourcePath.slice(sourcePath.lastIndexOf('/') + 1);
    if (parseAbapGitFilename(filename)?.extension === 'properties') {
      throw new AbapGitUnsupportedTextPoolImportError(sourcePath);
    }
    // Fail closed: a PROG `.properties` companion the strict parser does
    // not accept must never reach collectBinaryCompanions, where it would
    // be attached as an opaque binary payload and silently dropped.
    if (PROG_PROPERTIES_COMPANION_SHAPE.test(filename)) {
      throw new AbapGitInvalidProgPropertiesCompanionError(sourcePath);
    }
  }
}

/**
 * Collect all source files and attach them to their objects in the map.
 */
async function collectSourceFiles(
  fileTree: FileTree,
  objectMap: Map<string, ObjectFiles>,
): Promise<void> {
  const [abapFiles, abdlFiles, acdsFiles, asrvdFiles, xmlFiles, allFiles] =
    await Promise.all([
      fileTree.glob('**/*.abap'),
      fileTree.glob('**/*.abdl'),
      fileTree.glob('**/*.acds'),
      fileTree.glob('**/*.asrvd'),
      fileTree.glob('**/*.xml'),
      fileTree.glob('**/*'),
    ]);
  for (const sourcePath of [
    ...abapFiles,
    ...abdlFiles,
    ...acdsFiles,
    ...asrvdFiles,
  ]) {
    const filename = sourcePath.slice(sourcePath.lastIndexOf('/') + 1);
    const parsed = parseAbapGitFilename(filename);
    if (!parsed) continue;
    const obj = objectMap.get(`${parsed.name}:${parsed.type}`);
    if (obj) obj.sourceFiles.push({ path: sourcePath, suffix: parsed.suffix });
  }

  assertNoUnsupportedTextPoolProperties(allFiles);
  collectXmlCompanions(xmlFiles, objectMap);
  collectBinaryCompanions(allFiles, objectMap);
}

/**
 * Suffixed XML companions (e.g. {name}.form.tdlines_E.xml) are sources,
 * not metadata — non-suffixed .xml files are already the xmlFile.
 *
 * A suffixed `.xml` companion that shares its suffix with an `.abap`
 * source file is never added as a source, and FUGR/FUGS PROGDIR
 * companions (`{group}.fugr.{include}.xml`, `{group}.fugr.l{group}top.xml`)
 * are excluded unconditionally: loadObjectSources() would otherwise
 * overwrite ABAP source content with PROGDIR XML, or turn a missing
 * `.abap` file's metadata into pending ABAP source. XML-only companions
 * without an `.abap` sibling for other handlers (e.g. FORM tdlines)
 * keep their historical source behavior.
 */
function collectXmlCompanions(
  xmlFiles: string[],
  objectMap: Map<string, ObjectFiles>,
): void {
  for (const sourcePath of xmlFiles) {
    const filename = sourcePath.slice(sourcePath.lastIndexOf('/') + 1);
    const parsed = parseAbapGitFilename(filename);
    if (!parsed?.suffix) continue;
    const obj = objectMap.get(`${parsed.name}:${parsed.type}`);
    if (!obj) continue;
    // FUGR/FUGS suffixed XML companions are always PROGDIR metadata —
    // never pending ABAP source, even when the `.abap` sibling is
    // missing. Other handlers keep their XML-only companion behavior
    // (e.g. FORM tdlines).
    const objTypeUpper = obj.type.toUpperCase();
    if (objTypeUpper === 'FUGR' || objTypeUpper === 'FUGS') continue;
    const hasAbapSibling = obj.sourceFiles.some(
      (sourceFile) =>
        sourceFile.suffix === parsed.suffix &&
        sourceFile.path.toLowerCase().endsWith('.abap'),
    );
    if (hasAbapSibling) continue;
    obj.sourceFiles.push({ path: sourcePath, suffix: parsed.suffix });
  }
}

/**
 * Binary/other companions ({name}.{type}.{filename}, e.g. SMIM MIME
 * objects) don't match the source/metadata extensions at all.
 */
/** Exported for unit tests: binary/other companion filename indexing. */
export function collectBinaryCompanions(
  allFiles: string[],
  objectMap: Map<string, ObjectFiles>,
): void {
  for (const sourcePath of allFiles) {
    const filename = sourcePath.slice(sourcePath.lastIndexOf('/') + 1);
    const match = /^([^.]+)\.([^.]+)\..+$/.exec(filename);
    if (!match) continue;
    // Companion filenames escape `/` as `#` (namespaced SMIM/IATU objects
    // serialize as `#ns#...`), so decode through the shared object-name
    // decoding before indexing into the object map.
    const objectName = decodeAbapGitObjectName(
      decodeAffObjectName(match[1]),
      match[2],
    ).toUpperCase();
    const key = `${objectName}:${match[2].toUpperCase()}`;
    const obj = objectMap.get(key);
    if (!obj) continue;
    if (parseAbapGitFilename(filename)) continue; // already handled above
    const suffix = filename.slice(match[1].length + match[2].length + 2);
    obj.sourceFiles.push({ path: sourcePath, suffix, binary: true });
  }
}

/**
 * Parse metadata (XML or JSON) and return values + isAffJson flag.
 */
async function parseMetadata(
  fileTree: FileTree,
  objFiles: ObjectFiles,
  handler: NonNullable<ReturnType<typeof getHandler>>,
): Promise<{ values: Record<string, unknown>; isAffJson: boolean } | null> {
  if (objFiles.jsonFile) {
    const jsonContent = await fileTree.read(objFiles.jsonFile);
    let jsonData: Record<string, unknown>;
    try {
      jsonData = JSON.parse(jsonContent) as Record<string, unknown>;
    } catch (parseError) {
      console.error(
        `Failed to parse AFF JSON ${objFiles.jsonFile}:`,
        parseError,
      );
      return null;
    }
    const values = handler?.fromAffJson
      ? (handler.fromAffJson(jsonData) as Record<string, unknown>)
      : jsonData;
    return { values, isAffJson: true };
  }
  if (objFiles.xmlFile) {
    const xmlContent = await fileTree.read(objFiles.xmlFile);
    const parsed = handler!.schema.parse(xmlContent);
    const parsedRecord = parsed as Record<string, unknown> | undefined;
    // Raw-document formats (e.g. DMEE `<DMEEX>`/`<DMEE>` roots) have no
    // abapGit envelope: the parsed root plus the original XML text is the
    // values payload, so the handler receives its raw document verbatim.
    if (!parsedRecord || !('abapGit' in parsedRecord)) {
      return {
        values: { ...(parsedRecord ?? {}), xmlContent },
        isAffJson: false,
      };
    }
    const abapGit = (parsed as any)?.abapGit ?? {};
    // Raw XML formats (SSFO, eCATT family, FDT0...) store the SAP XML
    // root directly under abapGit instead of abap/values.
    const values =
      abapGit.abap?.values ??
      Object.fromEntries(
        Object.entries(abapGit).filter(
          ([key]) =>
            !['version', 'serializer', 'serializer_version'].includes(key),
        ),
      );
    return { values, isAffJson: false };
  }
  return null;
}

/**
 * Build the payload from handler or filename fallback.
 */
function buildPayload(
  handler: NonNullable<ReturnType<typeof getHandler>>,
  values: Record<string, unknown>,
  isAffJson: boolean,
  objFiles: ObjectFiles,
): { name: string; description?: string; [key: string]: unknown } {
  if (isAffJson && handler?.fromAffJson) {
    return values as { name: string; description?: string };
  }
  if (isAffJson) {
    return { name: objFiles.name };
  }
  if (handler?.fromAbapGit) {
    return handler.fromAbapGit(values);
  }
  return { name: objFiles.name };
}

/**
 * Set sources on an ADK object using handler or fallback.
 */
function setObjectSources(
  handler: NonNullable<ReturnType<typeof getHandler>>,
  adkObject: AdkObject,
  sources: Record<string, string>,
): void {
  if (Object.keys(sources).length === 0) return;
  if (handler?.setSources) {
    handler.setSources(adkObject, sources);
    return;
  }
  if (sources['main']) (adkObject as any)._pendingSource = sources['main'];
  if (Object.keys(sources).length > 1) {
    (adkObject as any)._pendingSources = sources;
  }
}

/**
 * Resolve packageRef on an ADK object from folder logic or rootPackage.
 */
function resolvePackageRef(
  adkObject: AdkObject,
  options: ExportOptions | undefined,
  hasAbapGitXml: boolean,
  folderLogic: import('./folder-logic').FolderLogic,
): void {
  if (!options?.rootPackage) return;
  const data = (adkObject as any)._data;
  if (!data || data.packageRef) return;
  if (hasAbapGitXml) {
    const relDir = (adkObject as any)._relDir ?? '';
    const pkgName = resolvePackageFromDir(
      relDir,
      folderLogic,
      options.rootPackage,
    );
    data.packageRef = { name: pkgName };
  } else {
    data.packageRef = { name: options.rootPackage };
  }
}

/**
 * Set abapLanguageVersion on an ADK object if provided in options.
 */
function setAbapLanguageVersion(
  adkObject: AdkObject,
  options: ExportOptions | undefined,
): void {
  if (!options?.abapLanguageVersion) return;
  const data = (adkObject as any)._data;
  if (data && !data.abapLanguageVersion) {
    data.abapLanguageVersion =
      abapLangVerToAdt(options.abapLanguageVersion) ??
      options.abapLanguageVersion;
  }
}

/** Resolved `.abapgit.xml` folder configuration (see `resolveFolderConfig`). */
type FolderConfig = Awaited<ReturnType<typeof resolveFolderConfig>>;

/**
 * Read all source files of an object into a source-key → content map.
 * Binary companions travel base64-encoded.
 */
async function loadObjectSources(
  fileTree: FileTree,
  objFiles: ObjectFiles,
  handler: NonNullable<ReturnType<typeof getHandler>>,
): Promise<Record<string, string>> {
  const contents = await Promise.all(
    objFiles.sourceFiles.map(({ path, binary }) =>
      binary
        ? fileTree.readBuffer(path).then((buffer) => buffer.toString('base64'))
        : fileTree.read(path),
    ),
  );
  const sources: Record<string, string> = {};
  for (const [index, { suffix }] of objFiles.sourceFiles.entries()) {
    const sourceKey = suffix
      ? (handler.suffixToSourceKey?.[suffix] ?? suffix)
      : 'main';
    sources[sourceKey] = contents[index];
  }
  return sources;
}

/**
 * Compute the relative directory for package resolution and attach the
 * folder-logic hints to the ADK object.
 */
function applyFolderInfo(
  adkObject: AdkObject,
  objFiles: ObjectFiles,
  folderConfig: FolderConfig,
): void {
  if (!folderConfig.hasAbapGitXml) return;
  const metadataFile = objFiles.xmlFile ?? objFiles.jsonFile ?? '';
  const sourceDir = metadataFile.split('/').slice(0, -1).join('/');
  const relDir = sourceDir.startsWith(folderConfig.startDir)
    ? sourceDir.slice(folderConfig.startDir.length).replace(/^\/+/, '')
    : sourceDir;
  (adkObject as any)._relDir = relDir;
  (adkObject as any)._folderLogic = folderConfig.folderLogic;
}

/**
 * Build one object (plus its FUGR children) from a metadata/source file
 * group. A failure inside one object is logged and swallowed, mirroring
 * the abapGit log-and-continue rule.
 */
async function* buildObject(
  fileTree: FileTree,
  adk: ReturnType<typeof createAdk>,
  objFiles: ObjectFiles,
  handler: NonNullable<ReturnType<typeof getHandler>>,
  options: ExportOptions | undefined,
  folderConfig: FolderConfig,
): AsyncGenerator<AdkObject> {
  try {
    const meta = await parseMetadata(fileTree, objFiles, handler);
    if (!meta) return;
    const { values, isAffJson } = meta;

    // Read source files
    const sources = await loadObjectSources(fileTree, objFiles, handler);

    const payload = buildPayload(handler, values, isAffJson, objFiles);
    const objectName = payload.name || objFiles.name;
    const adkType =
      typeof payload.type === 'string' ? payload.type : objFiles.type;
    const adkObject = adk.getWithData(
      { ...payload, name: objectName },
      adkType,
    ) as AdkObject;

    // FUGR custom includes: stash the raw INCLUDES names so the handler's
    // setSources can keep include sources out of the FM source map.
    const carrier = fugrCarrier(adkObject);
    if (Array.isArray(payload._includes)) {
      carrier._includeNames = payload._includes as string[];
    }

    setObjectSources(handler, adkObject, sources);

    if (payload.description) {
      carrier._pendingDescription = payload.description;
    }

    applyFolderInfo(adkObject, objFiles, folderConfig);

    resolvePackageRef(
      adkObject,
      options,
      folderConfig.hasAbapGitXml,
      folderConfig.folderLogic,
    );
    setAbapLanguageVersion(adkObject, options);

    yield adkObject;

    // For compound objects (FUGR/FUGS share the function-group handler),
    // yield child objects (function modules and custom embedded includes)
    if (
      (objFiles.type === 'FUGR' || objFiles.type === 'FUGS') &&
      (payload._functions || payload._includes)
    ) {
      yield* yieldFugrChildren(adk, payload, objectName, options, adkObject);
    }
  } catch (error) {
    console.error(
      `Failed to deserialize ${objFiles.type} ${objFiles.name}:`,
      error,
    );
  }
}

/**
 * Deserialize abapGit files to ADK objects
 *
 * True generator - yields objects one at a time as they're discovered.
 * Resolves packageRef using abapGit folder logic when rootPackage is provided.
 *
 * @param fileTree - Virtual file system to read from
 * @param client - ADT client for creating ADK objects
 * @param options - Export options (root package, language version, etc.)
 */
export async function* deserialize(
  fileTree: FileTree,
  client: AdtClient,
  options?: ExportOptions,
): AsyncGenerator<AdkObject> {
  const adk = createAdk(client);
  const { folderLogic, startDir, hasAbapGitXml } =
    await resolveFolderConfig(fileTree);

  // Find all metadata files (XML = legacy, JSON = AFF)
  const [xmlFiles, jsonFiles] = await Promise.all([
    fileTree.glob('**/*.xml'),
    fileTree.glob('**/*.json'),
  ]);

  const objectMap = new Map<string, ObjectFiles>();
  const supportedTypes = new Set(
    getSupportedTypes().map((t) => t.toLowerCase()),
  );

  for (const xmlPath of xmlFiles) {
    if (xmlPath.endsWith('.abapgit.xml')) continue;
    if (xmlPath.endsWith('package.devc.xml')) continue;
    registerMetadataFile(xmlPath, supportedTypes, objectMap, 'xmlFile');
  }

  for (const jsonPath of jsonFiles) {
    registerMetadataFile(jsonPath, supportedTypes, objectMap, 'jsonFile');
  }

  await collectSourceFiles(fileTree, objectMap);

  // Process each object and yield
  for (const [, objFiles] of objectMap) {
    if (!objFiles.xmlFile && !objFiles.jsonFile) continue;

    const handler = getHandler(objFiles.type);
    if (!handler) continue;

    yield* buildObject(fileTree, adk, objFiles, handler, options, {
      hasAbapGitXml,
      startDir,
      folderLogic,
    });
  }
}

/**
 * Structural carrier for the pending-source fields the FUGR handler's
 * `setSources` stashes on the parent ADK object and the generators below
 * consume. This is the handler-to-deserializer field contract.
 */
interface FugrPendingCarrier {
  _includeNames?: string[];
  _pendingDescription?: string;
  _pendingFmSources?: Record<string, string>;
  _pendingIncludeSources?: Record<string, string>;
  _pendingSource?: string;
}

function fugrCarrier(obj: AdkObject): FugrPendingCarrier {
  return obj as unknown as FugrPendingCarrier;
}

/** Include-source lookup normalized to lowercase keys (case-insensitive). */
function normalizedSourceLookup(
  sources: Record<string, string> | undefined,
): Map<string, string> {
  const lookup = new Map<string, string>();
  for (const [key, content] of Object.entries(sources ?? {})) {
    lookup.set(key.toLowerCase(), content);
  }
  return lookup;
}

/**
 * Yield FUGR child function modules as separate ADK objects.
 */
async function* yieldFugrChildren(
  adk: ReturnType<typeof createAdk>,
  payload: ObjectPayload,
  parentName: string,
  options: ExportOptions | undefined,
  parentObject: AdkObject,
): AsyncGenerator<AdkObject> {
  const carrier = fugrCarrier(parentObject);
  yield* yieldFugrFunctionChildren(
    adk,
    payload,
    parentName,
    options,
    carrier._pendingFmSources,
  );
  yield* yieldFugrIncludeChildren(
    adk,
    payload,
    parentName,
    options,
    carrier._pendingIncludeSources,
  );
}

async function* yieldFugrFunctionChildren(
  adk: ReturnType<typeof createAdk>,
  payload: ObjectPayload,
  parentName: string,
  options: ExportOptions | undefined,
  fmSources: Record<string, string> | undefined,
): AsyncGenerator<AdkObject> {
  const fmDescriptors = extractFunctionDescriptors(payload._functions);
  for (const fm of fmDescriptors) {
    try {
      const fmObject = adk.getWithData(
        {
          name: fm.funcName,
          type: 'FUGR/FF',
          _groupName: parentName,
          description: fm.shortText ?? '',
          processingType: fm.processingType,
          basXMLEnabled: fm.basXMLEnabled,
        },
        'FUGR/FF',
      ) as AdkObject;
      const fmSource = fmSources?.[fm.funcName.toLowerCase()];
      if (fmSource !== undefined) {
        fugrCarrier(fmObject)._pendingSource = fmSource;
      }
      setAbapLanguageVersion(fmObject, options);
      yield fmObject;
    } catch (fmError) {
      console.error(
        `Failed to deserialize FM ${fm.funcName} in FUGR ${parentName}:`,
        fmError,
      );
    }
  }
}

/**
 * Yield custom embedded includes (FUGR/I) listed under <INCLUDES> beyond
 * the system TOP/SAPL programs as dedicated include child objects.
 * Source lookup is case-insensitive and preserves empty-string sources
 * (`!== undefined`, not truthiness) so an empty include file still
 * clears the target include on import.
 */
async function* yieldFugrIncludeChildren(
  adk: ReturnType<typeof createAdk>,
  payload: ObjectPayload,
  parentName: string,
  options: ExportOptions | undefined,
  includeSources: Record<string, string> | undefined,
): AsyncGenerator<AdkObject> {
  const includeNames = extractCustomIncludeNames(payload._includes, parentName);
  const sourceLookup = normalizedSourceLookup(includeSources);
  for (const includeName of includeNames) {
    try {
      const includeObject = adk.getWithData(
        {
          name: includeName,
          type: 'FUGR/I',
          _groupName: parentName,
        },
        'FUGR/I',
      ) as AdkObject;
      const includeSource = sourceLookup.get(includeName.toLowerCase());
      if (includeSource !== undefined) {
        fugrCarrier(includeObject)._pendingSource = includeSource;
      }
      setAbapLanguageVersion(includeObject, options);
      yield includeObject;
    } catch (includeError) {
      console.error(
        `Failed to deserialize include ${includeName} in FUGR ${parentName}:`,
        includeError,
      );
    }
  }
}
