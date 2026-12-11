/**
 * Package Get Command
 *
 * Get details about a specific ABAP package.
 * Usage: npx adt get package <name>
 *        npx adt get package <name> --objects
 */

import { Command } from 'commander';
import chalk from 'chalk';
import { getAdtClientV2 } from '../../utils/adt-client-v2';
import { render, router } from '../../ui';
import { asText } from '../../utils/text';
import { AdkPackage } from '@abapify/adk';
import type {
  AbapObject,
  AdkPackageRecursiveObjectListingMetadata,
  PackageObjectListingMetadata,
} from '@abapify/adk';
import { adtLink, packageLink } from '../../ui/components';
import { formatReturnedRowsEvidence } from './listing-output';

// =============================================================================
// Objects Section Renderer
// =============================================================================

/**
 * Render objects section using the same visual style as Section/Field components.
 * Groups objects by type with ADT links for each object name.
 */
export function renderObjectsSection(
  objects: AbapObject[],
  pkgName: string,
  includesSubpackages: boolean,
  objectListing:
    PackageObjectListingMetadata | AdkPackageRecursiveObjectListingMetadata,
): void {
  // Group by type
  const byType = new Map<string, AbapObject[]>();
  for (const obj of objects) {
    const list = byType.get(obj.type) ?? [];
    list.push(obj);
    byType.set(obj.type, list);
  }

  // Section header (matches Section component style: empty line + underlined title)
  console.log();
  console.log(
    chalk.underline(
      `▼ Objects (${formatReturnedRowsEvidence(objects.length, objectListing.completeness)})`,
    ),
  );

  for (const [type, list] of [...byType.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    console.log(chalk.dim(`  ${type} (${list.length} returned rows)`));
    for (const obj of [...list].sort((a, b) => a.name.localeCompare(b.name))) {
      const nameStr = adtLink({
        name: obj.name,
        type: obj.type,
        uri: obj.uri,
      });
      const desc = obj.description ? chalk.dim(` — ${obj.description}`) : '';
      const objectPackage = obj.package;
      const pkgNote =
        includesSubpackages &&
        objectPackage.toUpperCase() !== pkgName.toUpperCase()
          ? ` [${packageLink(objectPackage)}]`
          : '';
      console.log(`    ${nameStr}${desc}${pkgNote}`);
    }
  }
}

// =============================================================================
// Command
// =============================================================================

export function buildPackageGetJsonPayload(input: {
  packageResponse: unknown;
  objects?: unknown;
  objectListing?:
    PackageObjectListingMetadata | AdkPackageRecursiveObjectListingMetadata;
}): unknown {
  if (!input.objects) return input.packageResponse;
  return {
    ...(input.packageResponse as Record<string, unknown>),
    objects: input.objects,
    objectListing: input.objectListing,
  };
}

export const packageGetCommand = new Command('package')
  .argument('<name>', 'Package name to inspect')
  .description('Get details about a specific ABAP package')
  .option('--json', 'Output as JSON', false)
  .option('--objects', 'List objects in the package')
  .option('--no-sub-packages', 'Exclude subpackages when listing objects')
  .action(async (name, options) => {
    try {
      const client = await getAdtClientV2();

      // Always fetch package details
      const pkgResponse = await client.adt.packages.get(name);

      // Fetch objects if requested, keeping bounded-listing evidence.
      let objects: AbapObject[] | undefined;
      let objectListing:
        | PackageObjectListingMetadata
        | AdkPackageRecursiveObjectListingMetadata
        | undefined;
      if (options.objects) {
        const pkg = await AdkPackage.get(name.toUpperCase());
        const listing = options.subPackages
          ? await pkg.listAllObjects()
          : await pkg.listObjects();
        objects = listing.objects;
        objectListing = listing.objectListing;
      }

      // JSON output (includes objects and structured evidence when --objects is passed)
      if (options.json) {
        const output = buildPackageGetJsonPayload({
          packageResponse: pkgResponse,
          objects,
          objectListing,
        });
        console.log(JSON.stringify(output, null, 2));
        return;
      }

      // Render package page
      const route = router.get('DEVC');
      const pkgData =
        (pkgResponse as { package?: Record<string, unknown> })?.package ??
        pkgResponse ??
        {};
      if (route) {
        const page = route.page(pkgData, { name });
        render(page);
      } else {
        // Fallback: simple output.
        // JSON.stringify can throw on circular refs / BigInt — fall back
        // to plain String coercion so `package get` never crashes during
        // the fallback render path.
        const pkgAny = pkgData as Record<string, unknown>;
        const toDisplay = (v: unknown, fallback: string): string => {
          if (v === undefined || v === null || v === '') return fallback;
          if (typeof v === 'object') {
            try {
              return JSON.stringify(v);
            } catch {
              return asText(v);
            }
          }
          return asText(v);
        };
        console.log(`📦 Package: ${toDisplay(pkgAny.name, name)}`);
        console.log(`   Type: ${toDisplay(pkgAny.type, 'N/A')}`);
        console.log(`   Description: ${toDisplay(pkgAny.description, 'N/A')}`);
        const attrs = pkgAny.attributes as Record<string, unknown> | undefined;
        console.log(`   Package Type: ${toDisplay(attrs?.packageType, 'N/A')}`);
      }

      // Render objects section (extension, not replacement)
      if (objects && objectListing) {
        renderObjectsSection(
          objects,
          name.toUpperCase(),
          options.subPackages ?? true,
          objectListing,
        );
      }
    } catch (error) {
      console.error(
        `❌ Failed to get package:`,
        error instanceof Error ? error.message : String(error),
      );
      process.exit(1);
    }
  });
