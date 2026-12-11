/**
 * adt package list <name> - List objects/subpackages in a package
 *
 * Usage:
 *   adt package list ZMYPKG
 *   adt package list ZMYPKG --recursive
 *   adt package list ZMYPKG --long
 *   adt package list ZMYPKG --subpackages-only
 */

import { Command } from 'commander';
import chalk from 'chalk';
import { getAdtClientV2, getCliContext } from '../../utils/adt-client-v2';
import { createProgressReporter } from '../../utils/progress-reporter';
import { createCliLogger } from '../../utils/logger-config';
import { asText } from '../../utils/text';
import { formatReturnedRowsEvidence } from './listing-output';
import { AdkPackage } from '@abapify/adk';
import type {
  AbapObject,
  AdkPackageRecursiveObjectListingMetadata,
  AdkPackageRecursiveSubpackageListingMetadata,
  PackageObjectListingCompleteness,
  PackageObjectListingMetadata,
  PackageSubpackageListingMetadata,
} from '@abapify/adk';

// Stringify an unknown field safely (avoids "[object Object]").
// JSON.stringify can throw on circular refs / BigInt — fall back to
// plain String coercion so `package list` never crashes on output.
function asStr(v: unknown, fallback = ''): string {
  if (v === undefined || v === null) return fallback;
  if (typeof v === 'object') {
    try {
      return JSON.stringify(v);
    } catch {
      return asText(v);
    }
  }
  return asText(v);
}

function readPublicField(row: unknown, key: string): unknown {
  if (typeof row !== 'object') return undefined;
  if (row === null) return undefined;
  try {
    return (row as Record<string, unknown>)[key];
  } catch {
    return undefined;
  }
}

function normalizeSubpackageForJson(row: unknown): Record<string, unknown> {
  if (typeof row === 'string') return { name: row };
  const normalized: Record<string, unknown> = {
    name: asStr(readPublicField(row, 'name')),
  };
  for (const key of ['type', 'description'] as const) {
    const value = readPublicField(row, key);
    if (typeof value === 'string' && value.length > 0) normalized[key] = value;
  }
  const uri = readPublicField(row, 'uri') ?? readPublicField(row, 'objectUri');
  if (typeof uri === 'string' && uri.length > 0) normalized.uri = uri;
  return normalized;
}

function normalizeSubpackagesForJson(subpackages: unknown): unknown {
  if (!Array.isArray(subpackages)) return subpackages;
  return subpackages.map((row) => normalizeSubpackageForJson(row));
}

export function buildPackageListJsonPayload(input: {
  subpackages: unknown;
  objects?: unknown;
  subpackageListing:
    | PackageSubpackageListingMetadata
    | AdkPackageRecursiveSubpackageListingMetadata;
  objectListing?:
    PackageObjectListingMetadata | AdkPackageRecursiveObjectListingMetadata;
}): Record<string, unknown> {
  return {
    subpackages: normalizeSubpackagesForJson(input.subpackages),
    subpackageListing: input.subpackageListing,
    ...(input.objects ? { objects: input.objects } : {}),
    ...(input.objectListing ? { objectListing: input.objectListing } : {}),
  };
}

// Print the subpackage list section.
function printSubpackages(
  subpackages: AbapObject[],
  long: boolean,
  objectListing: {
    completeness: PackageObjectListingCompleteness;
  },
): void {
  console.log(
    chalk.underline(
      `\n▼ Subpackages (${formatReturnedRowsEvidence(subpackages.length, objectListing.completeness)})`,
    ),
  );
  for (const sp of subpackages) {
    const spObj = sp as unknown as Record<string, unknown>;
    if (long) {
      console.log(
        `  ${chalk.cyan(asStr(spObj.name))}  ${chalk.dim(asStr(spObj.description))}`,
      );
    } else {
      console.log(`  ${asStr(spObj.name)}`);
    }
  }
}

// Print the flat object name list (short mode).
function printObjectNames(objects: AbapObject[]): void {
  for (const obj of objects) {
    console.log(`  ${asStr((obj as unknown as Record<string, unknown>).name)}`);
  }
}

// Group objects by type (insertion order preserved).
function groupObjectsByType(objects: AbapObject[]): Map<string, AbapObject[]> {
  const byType = new Map<string, AbapObject[]>();
  for (const obj of objects) {
    const type = asStr((obj as unknown as Record<string, unknown>).type);
    const list = byType.get(type) ?? [];
    list.push(obj);
    byType.set(type, list);
  }
  return byType;
}

// Print one object row in long mode.
function printObjectRow(
  obj: AbapObject,
  opts: { recursive: boolean; pkgName: string },
): void {
  const o = obj as unknown as Record<string, unknown>;
  const objPkg = asStr(o.package);
  const pkgNote =
    opts.recursive && objPkg.toUpperCase() !== opts.pkgName.toUpperCase()
      ? chalk.dim(` [${objPkg}]`)
      : '';
  console.log(
    `    ${chalk.green(asStr(o.name))}${pkgNote}  ${chalk.dim(asStr(o.description))}`,
  );
}

// Print one type group of the long-mode object list.
function printTypeGroup(
  type: string,
  list: AbapObject[],
  opts: { recursive: boolean; pkgName: string },
): void {
  console.log(chalk.dim(`  ${type} (${list.length} returned rows)`));
  for (const obj of list) {
    printObjectRow(obj, opts);
  }
}

// Print the object list section, grouped by type in long mode.
function printObjects(
  objects: AbapObject[],
  opts: {
    long: boolean;
    recursive: boolean;
    pkgName: string;
    objectListing: {
      completeness: PackageObjectListingCompleteness;
    };
  },
): void {
  console.log(
    chalk.underline(
      `\n▼ Objects (${formatReturnedRowsEvidence(objects.length, opts.objectListing.completeness)})`,
    ),
  );
  if (!opts.long) {
    printObjectNames(objects);
    return;
  }
  // Group by type
  const byType = groupObjectsByType(objects);
  for (const [type, list] of [...byType.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    printTypeGroup(type, list, opts);
  }
}

// Print the human-readable package listing.
export function printPackageListing(
  subpackages: AbapObject[],
  objects: AbapObject[],
  opts: { recursive: boolean; long: boolean; subpackagesOnly: boolean },
  pkgName: string,
  listingEvidence: {
    subpackageListing: {
      completeness: PackageObjectListingCompleteness;
    };
    objectListing?: {
      completeness: PackageObjectListingCompleteness;
    };
  },
): void {
  printSubpackages(subpackages, opts.long, listingEvidence.subpackageListing);
  if (opts.subpackagesOnly) return;
  if (listingEvidence.objectListing) {
    printObjects(objects, {
      long: opts.long,
      recursive: opts.recursive,
      pkgName,
      objectListing: listingEvidence.objectListing,
    });
  } else if (subpackages.length === 0) {
    console.log(chalk.dim('  (empty)'));
  }
}

export const packageListCommand = new Command('list')
  .description('List objects and subpackages in an ABAP package')
  .argument('<name>', 'Package name (e.g., ZMYPKG)')
  .option('-r, --recursive', 'Include objects from subpackages recursively')
  .option('-l, --long', 'Long output — include object type and package columns')
  .option('--subpackages-only', 'List only subpackages, not objects')
  .option('--json', 'Output as JSON')
  .action(async function (
    this: Command,
    name: string,
    options: {
      recursive: boolean;
      long: boolean;
      subpackagesOnly: boolean;
      json: boolean;
    },
  ) {
    const globalOpts = this.optsWithGlobals?.() ?? {};
    const ctx = getCliContext();
    const verboseFlag = globalOpts.verbose ?? ctx.verbose ?? false;
    const compact = !verboseFlag;
    const logger =
      (this as any).logger ??
      ctx.logger ??
      createCliLogger({ verbose: verboseFlag });
    const progress = createProgressReporter({ compact, logger });

    const pkgName = name.toUpperCase();

    try {
      await getAdtClientV2();

      progress.step(`🔍 Loading package ${pkgName}...`);
      const pkg = await AdkPackage.get(pkgName);
      progress.done();

      // Load subpackages with bounded-listing evidence.
      progress.step('📦 Loading subpackages...');
      let subpackages: AbapObject[] = [];
      let subpackageListing:
        | PackageSubpackageListingMetadata
        | AdkPackageRecursiveSubpackageListingMetadata;
      if (options.recursive) {
        const traversal = await pkg.listAllSubpackages();
        subpackages = traversal.subpackages;
        subpackageListing = traversal.objectListing;
      } else {
        const listing = await pkg.listSubpackages();
        subpackages = listing.subpackages;
        subpackageListing = listing.objectListing;
      }
      progress.done();

      // Load objects (if not --subpackages-only) with bounded-listing evidence.
      let objects: AbapObject[] | undefined;
      let objectListing:
        | PackageObjectListingMetadata
        | AdkPackageRecursiveObjectListingMetadata
        | undefined;
      if (!options.subpackagesOnly) {
        progress.step('📄 Loading objects...');
        const listing = options.recursive
          ? await pkg.listAllObjects()
          : await pkg.listObjects();
        objects = listing.objects;
        objectListing = listing.objectListing;
        progress.done();
      }

      if (options.json) {
        console.log(
          JSON.stringify(
            buildPackageListJsonPayload({
              subpackages,
              objects,
              subpackageListing,
              objectListing,
            }),
            null,
            2,
          ),
        );
        return;
      }

      printPackageListing(subpackages, objects ?? [], options, pkgName, {
        subpackageListing,
        objectListing,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error('❌ List failed:', message);
      process.exit(1);
    }
  });
