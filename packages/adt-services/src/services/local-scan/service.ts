/**
 * Transport-agnostic local repository object scanning.
 *
 * Scans a local directory for ABAP objects serialized in abapGit or AFF
 * format and produces their ADT URIs. Local filesystem scanning only —
 * no live SAP access. Diagnostics are returned as structured data; this
 * service never prints output, prompts, or exits the process.
 */

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import {
  affMetadataObjectType,
  hasAffMetadataShape,
  isAbapgitEnhoSourceFile,
  parseAbapgitEnhoEvidenceFile,
  parseAffEnhoEvidenceFile,
  type SerializedObjectFileInput,
  type ParsedEnhoFile,
} from './enho';
import {
  normalizeAbapgitObjectName,
  normalizeAffObjectName,
  objectUri,
} from './object-names';
import { createConcurrencyLimiter } from './concurrency';

export interface ScannedRepositoryObject {
  uri: string;
  type: string;
  name: string;
  path: string;
}

export type LocalRepositoryFormat = 'abapgit' | 'aff' | 'unknown';

export interface LocalRepositoryScanResult {
  objects: ScannedRepositoryObject[];
  diagnostics: string[];
}

export interface ScanLocalRepositoryInput {
  dir: string;
  /**
   * Repository format to scan. Defaults to auto-detection via
   * {@link detectRepositoryFormat}.
   */
  format?: Exclude<LocalRepositoryFormat, 'unknown'>;
}

export interface ScanLocalRepositoryResult extends LocalRepositoryScanResult {
  format: LocalRepositoryFormat;
}

interface ObjectFileScan {
  object?: ScannedRepositoryObject;
  diagnostic?: string;
}

type ObjectFileScanner = (
  input: SerializedObjectFileInput,
) => Promise<ObjectFileScan | undefined>;

const SCAN_FILE_CONCURRENCY = 5;

// Map file extensions/types to ADT URI paths
const TYPE_TO_URI_PATH = new Map<string, string>([
  ['clas', '/sap/bc/adt/oo/classes'],
  ['intf', '/sap/bc/adt/oo/interfaces'],
  ['prog', '/sap/bc/adt/programs/programs'],
  ['fugr', '/sap/bc/adt/functions/groups'],
  ['tabl', '/sap/bc/adt/ddic/tables'],
  ['dtel', '/sap/bc/adt/ddic/dataelements'],
  ['doma', '/sap/bc/adt/ddic/domains'],
  ['shlp', '/sap/bc/adt/ddic/searchhelps'],
  ['ttyp', '/sap/bc/adt/ddic/tabletypes'],
  ['view', '/sap/bc/adt/ddic/views'],
  ['ddls', '/sap/bc/adt/ddic/ddl/sources'],
  ['dcls', '/sap/bc/adt/acm/dcl/sources'],
  ['bdef', '/sap/bc/adt/bo/behaviordefinitions'],
  ['srvd', '/sap/bc/adt/ddic/srvd/sources'],
  ['srvb', '/sap/bc/adt/businessservices/bindings'],
  ['msag', '/sap/bc/adt/messageclass'],
  ['tran', '/sap/bc/adt/transactions'],
  ['enhs', '/sap/bc/adt/enhancements/enhspots'],
  ['xslt', '/sap/bc/adt/xslt/transformations'],
  // Add more as needed
]);

function relativeObjectPath(input: { fullPath: string; dir: string }): string {
  return input.fullPath.replace(`${input.dir}/`, '');
}

/**
 * Detect repository format
 */
export async function detectRepositoryFormat(
  dir: string,
): Promise<LocalRepositoryFormat> {
  // Check for .abapgit.xml
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Format detection intentionally probes a fixed marker path under the operator-selected local repository.
  if (existsSync(join(dir, '.abapgit.xml'))) {
    return 'abapgit';
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Format detection intentionally probes a fixed marker path under the operator-selected local repository.
  if (existsSync(join(dir, 'src', '.abapgit.xml'))) {
    return 'abapgit';
  }

  // Check for AFF format (look for .json files with AFF root metadata)
  const srcDir = join(dir, 'src');
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Format detection intentionally checks the fixed src directory under the operator-selected local repository.
  if (existsSync(srcDir) && (await srcTreeContainsAffMetadata(srcDir))) {
    return 'aff';
  }

  return 'unknown';
}

/**
 * Scan a directory tree for `.json` files carrying AFF root metadata.
 * Filesystem, read, or parse iteration errors abort detection and yield
 * `false`, matching the previous ignore-errors behavior.
 */
async function srcTreeContainsAffMetadata(srcDir: string): Promise<boolean> {
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- AFF detection intentionally enumerates the fixed src directory under the operator-selected local repository.
    const files = await readdir(srcDir, { recursive: true });
    for (const file of files) {
      if (file.toString().endsWith('.json')) {
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- AFF detection intentionally reads metadata files discovered within the operator-selected repository's src tree.
        const content = await readFile(join(srcDir, file.toString()), 'utf-8');
        if (hasAffMetadataShape(content)) {
          return true;
        }
      }
    }
  } catch {
    // Ignore errors
  }
  return false;
}

function parseAbapgitObjectFile(
  input: SerializedObjectFileInput,
): ScannedRepositoryObject | undefined {
  const isAbapSource = input.fileName.endsWith('.abap');
  const isXsltMetadata =
    input.fileName.endsWith('.xslt.xml') &&
    !input.fileName.endsWith('.xslt.source.xml');
  if (!isAbapSource && !isXsltMetadata) return undefined;

  const parts = input.fileName.split('.');
  if (parts.length < 3) return undefined;
  const type = parts.at(-2)?.toLowerCase();
  if (!type) return undefined;
  const name = normalizeAbapgitObjectName(parts.slice(0, -2).join('.'));
  const uriPath = TYPE_TO_URI_PATH.get(type);
  if (!uriPath) return undefined;

  return {
    uri: objectUri({ uriPath, name }),
    type: type.toUpperCase(),
    name,
    path: relativeObjectPath(input),
  };
}

function deduplicateObjects(
  objects: ScannedRepositoryObject[],
): ScannedRepositoryObject[] {
  const byUri = new Map<string, ScannedRepositoryObject>();
  for (const object of objects) {
    const existing = byUri.get(object.uri);
    if (!existing || object.path.endsWith('.xml')) {
      byUri.set(object.uri, object);
    }
  }
  return [...byUri.values()];
}

interface ScanContext {
  dir: string;
  scanFile: ObjectFileScanner;
}

async function scanObjectTree(
  currentDir: string,
  context: ScanContext,
): Promise<ObjectFileScan[]> {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Object scanning intentionally traverses the operator-selected repository's src tree.
  const entries = await readdir(currentDir, { withFileTypes: true });
  const perEntry = await Promise.all(
    entries.map(async (entry): Promise<ObjectFileScan[]> => {
      const fullPath = join(currentDir, entry.name);
      if (entry.isDirectory()) return scanObjectTree(fullPath, context);
      if (!entry.isFile()) return [];
      const scanned = await context.scanFile({
        fileName: entry.name,
        fullPath,
        dir: context.dir,
      });
      return scanned ? [scanned] : [];
    }),
  );
  return perEntry.flat();
}

async function scanRepositoryFormat(input: {
  dir: string;
  scanFile: ObjectFileScanner;
  deduplicate: boolean;
}): Promise<LocalRepositoryScanResult> {
  const diagnostics = new Set<string>();
  const srcDir = join(input.dir, 'src');
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- Object scanning intentionally checks the fixed src directory under the operator-selected local repository.
  if (!existsSync(srcDir)) return { objects: [], diagnostics: [] };

  const limitFileScan = createConcurrencyLimiter(SCAN_FILE_CONCURRENCY);
  const scannedFiles = await scanObjectTree(srcDir, {
    dir: input.dir,
    scanFile: (file) => limitFileScan(() => input.scanFile(file)),
  });
  const objects: ScannedRepositoryObject[] = [];
  for (const scanned of scannedFiles) {
    if (scanned.diagnostic) diagnostics.add(scanned.diagnostic);
    if (scanned.object) objects.push(scanned.object);
  }
  return {
    objects: input.deduplicate ? deduplicateObjects(objects) : objects,
    diagnostics: [...diagnostics].sort((a, b) => a.localeCompare(b)),
  };
}

interface ScanFileRules {
  isEvidenceFile: (input: SerializedObjectFileInput) => boolean;
  parseEvidenceFile: (
    input: SerializedObjectFileInput,
  ) => Promise<ParsedEnhoFile | undefined>;
  parseMappedFile: (
    input: SerializedObjectFileInput,
  ) => ScannedRepositoryObject | undefined;
}

async function scanFileUsingRules(
  input: SerializedObjectFileInput,
  rules: ScanFileRules,
): Promise<ObjectFileScan | undefined> {
  if (rules.isEvidenceFile(input)) return rules.parseEvidenceFile(input);
  const object = rules.parseMappedFile(input);
  return object ? { object } : undefined;
}

const ABAPGIT_SCAN_RULES: ScanFileRules = {
  isEvidenceFile: (input) =>
    input.fileName.endsWith('.enho.xml') ||
    isAbapgitEnhoSourceFile(input.fileName),
  parseEvidenceFile: parseAbapgitEnhoEvidenceFile,
  parseMappedFile: parseAbapgitObjectFile,
};

/**
 * Scan abapgit format repository
 * Patterns: src/<type>/<name>.<type>.abap and XSLT metadata
 * src/<type>/<name>.xslt.xml (source lives in <name>.xslt.source.xml).
 */
export async function scanAbapgitFormat(
  dir: string,
): Promise<LocalRepositoryScanResult> {
  return scanRepositoryFormat({
    dir,
    scanFile: (input) => scanFileUsingRules(input, ABAPGIT_SCAN_RULES),
    deduplicate: true,
  });
}

function parseAffMappedObjectFile(input: {
  fileName: string;
  fullPath: string;
  dir: string;
  type: string;
}): ScannedRepositoryObject | undefined {
  const parts = input.fileName.split('.');
  if (parts.length < 3) return undefined;
  const type = input.type;
  const name = normalizeAffObjectName(parts.slice(0, -2).join('.'));
  const uriPath = TYPE_TO_URI_PATH.get(type);
  if (!uriPath) return undefined;

  return {
    uri: objectUri({ uriPath, name }),
    type: type.toUpperCase(),
    name,
    path: relativeObjectPath(input),
  };
}

function parseAffNonEnhoObjectFile(
  input: SerializedObjectFileInput,
): ScannedRepositoryObject | undefined {
  const type = affMetadataObjectType(input.fileName);
  if (!type || type === 'enho') return undefined;
  return parseAffMappedObjectFile({ ...input, type });
}

const AFF_SCAN_RULES: ScanFileRules = {
  isEvidenceFile: (input) =>
    affMetadataObjectType(input.fileName) === 'enho' ||
    input.fileName.endsWith('.enho.abap'),
  parseEvidenceFile: parseAffEnhoEvidenceFile,
  parseMappedFile: parseAffNonEnhoObjectFile,
};

/**
 * Scan AFF format repository
 * Pattern: src/<type>/<name>.<type>.json (metadata) + .abap (source)
 */
export async function scanAffFormat(
  dir: string,
): Promise<LocalRepositoryScanResult> {
  return scanRepositoryFormat({
    dir,
    scanFile: (input) => scanFileUsingRules(input, AFF_SCAN_RULES),
    deduplicate: false,
  });
}

/**
 * Scan a local repository for serialized ABAP objects.
 *
 * When `input.format` is omitted, the format is auto-detected and reported
 * on the result. An undetectable format yields `format: 'unknown'` with no
 * objects; callers decide how to surface that to users.
 */
export async function scanLocalRepository(
  input: ScanLocalRepositoryInput,
): Promise<ScanLocalRepositoryResult> {
  const format = input.format ?? (await detectRepositoryFormat(input.dir));
  if (format === 'unknown') {
    return { format, objects: [], diagnostics: [] };
  }
  const scan =
    format === 'abapgit'
      ? await scanAbapgitFormat(input.dir)
      : await scanAffFormat(input.dir);
  return { format, objects: scan.objects, diagnostics: scan.diagnostics };
}
