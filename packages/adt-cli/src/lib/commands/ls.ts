/**
 * adt ls - List ABAP objects in repository
 *
 * Scans the current directory for ABAP objects and outputs their ADT URIs.
 * Supports multiple formats (abapgit, AFF) with auto-detection.
 *
 * Usage:
 *   adt ls                    # Output URIs (one per line)
 *   adt ls --json             # Output JSON with details
 *   adt ls --type CLAS,INTF   # Filter by object type
 *   adt ls --output file.txt  # Write to file
 */

import { Command } from 'commander';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import {
  hasAffMetadataShape,
  isAbapgitEnhoSourceFile,
  parseAbapgitEnhoEvidenceFile,
  parseAffEnhoEvidenceFile,
  type SerializedObjectFileInput,
  type ParsedEnhoFile,
} from './ls-enho';

interface AbapObject {
  uri: string;
  type: string;
  name: string;
  path: string;
}

interface ScanResult {
  objects: AbapObject[];
  diagnostics: string[];
}

interface ObjectFileScan {
  object?: AbapObject;
  diagnostic?: string;
}

type ObjectFileScanner = (
  input: SerializedObjectFileInput,
) => Promise<ObjectFileScan | undefined>;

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

function normalizeAbapgitObjectName(fileNameName: string): string {
  // abapGit writes /NS/ object namespace separators as #ns# in file names.
  return fileNameName.toUpperCase().replace(/#/g, '/');
}

function objectUri(input: { uriPath: string; name: string }): string {
  return `${input.uriPath}/${encodeURIComponent(input.name.toLowerCase())}`;
}

function relativeObjectPath(input: { fullPath: string; dir: string }): string {
  return input.fullPath.replace(`${input.dir}/`, '');
}

/**
 * Detect repository format
 */
async function detectFormat(
  dir: string,
): Promise<'abapgit' | 'aff' | 'unknown'> {
  // Check for .abapgit.xml
  if (existsSync(join(dir, '.abapgit.xml'))) {
    return 'abapgit';
  }
  if (existsSync(join(dir, 'src', '.abapgit.xml'))) {
    return 'abapgit';
  }

  // Check for AFF format (look for .json files with AFF root metadata)
  const srcDir = join(dir, 'src');
  if (existsSync(srcDir)) {
    try {
      const files = await readdir(srcDir, { recursive: true });
      for (const file of files) {
        if (file.toString().endsWith('.json')) {
          const content = await readFile(
            join(srcDir, file.toString()),
            'utf-8',
          );
          if (hasAffMetadataShape(content)) {
            return 'aff';
          }
        }
      }
    } catch {
      // Ignore errors
    }
  }

  return 'unknown';
}

function parseAbapgitObjectFile(
  input: SerializedObjectFileInput,
): AbapObject | undefined {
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

function deduplicateObjects(objects: AbapObject[]): AbapObject[] {
  const byUri = new Map<string, AbapObject>();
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
}): Promise<ScanResult> {
  const diagnostics = new Set<string>();
  const srcDir = join(input.dir, 'src');
  if (!existsSync(srcDir)) return { objects: [], diagnostics: [] };

  const scannedFiles = await scanObjectTree(srcDir, {
    dir: input.dir,
    scanFile: input.scanFile,
  });
  const objects: AbapObject[] = [];
  for (const scanned of scannedFiles) {
    if (scanned.diagnostic) diagnostics.add(scanned.diagnostic);
    if (scanned.object) objects.push(scanned.object);
  }
  return {
    objects: input.deduplicate ? deduplicateObjects(objects) : objects,
    diagnostics: [...diagnostics].sort(),
  };
}

interface ScanFileRules {
  isEvidenceFile: (input: SerializedObjectFileInput) => boolean;
  parseEvidenceFile: (
    input: SerializedObjectFileInput,
  ) => Promise<ParsedEnhoFile | undefined>;
  parseMappedFile: (input: SerializedObjectFileInput) => AbapObject | undefined;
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
async function scanAbapgitFormat(dir: string): Promise<ScanResult> {
  return scanRepositoryFormat({
    dir,
    scanFile: (input) => scanFileUsingRules(input, ABAPGIT_SCAN_RULES),
    deduplicate: true,
  });
}

function affFileType(fileName: string): string | undefined {
  const parts = fileName.split('.');
  if (parts.length < 3 || parts[parts.length - 1] !== 'json') {
    return undefined;
  }
  return parts[parts.length - 2]?.toLowerCase();
}

function parseAffMappedObjectFile(input: {
  fileName: string;
  fullPath: string;
  dir: string;
  type: string;
}): AbapObject | undefined {
  const parts = input.fileName.split('.');
  if (parts.length < 3) return undefined;
  const type = input.type;
  const name = parts.slice(0, -2).join('.').toUpperCase();
  const uriPath = TYPE_TO_URI_PATH.get(type);
  if (!uriPath) return undefined;

  return {
    uri: `${uriPath}/${name.toLowerCase()}`,
    type: type.toUpperCase(),
    name,
    path: relativeObjectPath(input),
  };
}

function parseAffNonEnhoObjectFile(
  input: SerializedObjectFileInput,
): AbapObject | undefined {
  const type = affFileType(input.fileName);
  if (!type || type === 'enho') return undefined;
  return parseAffMappedObjectFile({ ...input, type });
}

const AFF_SCAN_RULES: ScanFileRules = {
  isEvidenceFile: (input) =>
    affFileType(input.fileName) === 'enho' ||
    input.fileName.endsWith('.enho.abap'),
  parseEvidenceFile: parseAffEnhoEvidenceFile,
  parseMappedFile: parseAffNonEnhoObjectFile,
};

/**
 * Scan AFF format repository
 * Pattern: src/<type>/<name>.<type>.json (metadata) + .abap (source)
 */
async function scanAffFormat(dir: string): Promise<ScanResult> {
  return scanRepositoryFormat({
    dir,
    scanFile: (input) => scanFileUsingRules(input, AFF_SCAN_RULES),
    deduplicate: false,
  });
}

/**
 * Main ls command
 */
export const lsCommand = new Command('ls')
  .description('List ABAP objects in repository')
  .option('--json', 'Output as JSON')
  .option(
    '-t, --type <types>',
    'Filter by object type (comma-separated, e.g., CLAS,INTF)',
  )
  .option('-o, --output <file>', 'Write output to file')
  .option(
    '-d, --dir <directory>',
    'Directory to scan (default: current directory)',
  )
  .action(async (options) => {
    const dir = options.dir || process.cwd();

    // Detect format
    const format = await detectFormat(dir);

    if (format === 'unknown') {
      console.error('❌ Could not detect repository format (abapgit or AFF)');
      console.error(
        '   Make sure .abapgit.xml or AFF .json files exist in the repository',
      );
      process.exit(1);
    }

    // Scan objects based on format
    const scan =
      format === 'abapgit'
        ? await scanAbapgitFormat(dir)
        : await scanAffFormat(dir);
    let objects = scan.objects;
    for (const diagnostic of scan.diagnostics) {
      console.error(`⚠️ ${diagnostic}`);
    }

    // Filter by type if specified
    if (options.type) {
      const types = new Set(options.type.toUpperCase().split(','));
      objects = objects.filter((obj) => types.has(obj.type));
    }

    // Sort by name
    objects.sort((a, b) => a.name.localeCompare(b.name));

    // Format output
    let output: string;
    if (options.json) {
      output = JSON.stringify(objects, null, 2);
    } else {
      // Default: one URI per line
      output = objects.map((obj) => obj.uri).join('\n');
    }

    // Write to file or stdout
    if (options.output) {
      await writeFile(options.output, output + '\n');
      console.error(
        `✅ Written ${objects.length} objects to ${options.output}`,
      );
    } else {
      console.log(output);
    }
  });
