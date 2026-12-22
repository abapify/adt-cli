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
 *
 * Thin commander adapter — the scanning business logic lives in the
 * transport-agnostic local-scan service of `@abapify/adt-services`.
 */

import { Command } from 'commander';
import { writeFile } from 'node:fs/promises';
import { scanLocalRepository } from '@abapify/adt-services';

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

    // Detect format and scan objects
    const scan = await scanLocalRepository({ dir });

    if (scan.format === 'unknown') {
      console.error('❌ Could not detect repository format (abapgit or AFF)');
      console.error(
        '   Make sure .abapgit.xml or AFF .json files exist in the repository',
      );
      process.exit(1);
    }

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
