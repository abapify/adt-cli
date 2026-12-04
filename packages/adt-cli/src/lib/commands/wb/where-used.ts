/**
 * `adt wb where-used <object> [--type <TYPE>]` — find all usages of an object.
 *
 * Delegates to the shared typed `UsageReferencesService` on
 * `@abapify/adt-client`, which runs the real SAP ADT 2-step POST flow
 * (same protocol the MCP `find_references` tool speaks) via the typed
 * contract `client.adt.repository.informationsystem.usageReferences.{scope,search}`:
 *
 *   1. POST /repository/informationsystem/usageReferences/scope
 *   2. POST /repository/informationsystem/usageReferences
 *
 * The older GET /usages endpoint does not exist on real SAP systems
 * (verified on TRL, 2025-11).
 */

import { Command } from 'commander';
import { getAdtClientV2 } from '../../utils/adt-client-v2';
import { resolveObjectUri } from './utils';

interface Usage {
  uri?: string;
  parentUri?: string;
  name?: string;
  type?: string;
  packageName?: string;
}

/** Print where-used results as a human-readable list. */
function printWhereUsedResult(
  objectName: string,
  objectUri: string,
  parsed: {
    numberOfResults?: string;
    description?: string;
    usages: Usage[];
  },
): void {
  console.log(`🔍 Where-used: ${objectName}`);
  console.log(`   URI: ${objectUri}`);
  if (parsed.description) console.log(`   ${parsed.description}`);
  if (parsed.usages.length === 0) {
    console.log('\nNo references found.');
    return;
  }
  const totalSuffix = parsed.numberOfResults
    ? ` of ${parsed.numberOfResults}`
    : '';
  console.log(`\nFound ${parsed.usages.length}${totalSuffix} reference(s):`);
  for (const u of parsed.usages) {
    const typeSuffix = u.type ? ` (${u.type})` : '';
    const head = `  • ${u.name ?? '(unnamed)'}${typeSuffix}`;
    console.log(head);
    if (u.uri) console.log(`      ${u.uri}`);
    if (u.packageName) console.log(`      package: ${u.packageName}`);
  }
}

export const whereUsedCommand = new Command('where-used')
  .description('Find all usages (where-used) of an ABAP object or symbol')
  .argument('<object>', 'Object name to search references for')
  .option('-t, --type <type>', 'Object type (CLAS, PROG, INTF, TABL, …)')
  .option('--uri <uri>', 'Direct ADT URI (skips name resolution)')
  .option('-m, --max <number>', 'Maximum number of results', '100')
  .option('--json', 'Output results as JSON')
  .action(async (objectName: string, options) => {
    try {
      const adtClient = await getAdtClientV2();
      // Strict integer validation: `Number.parseInt` accepts prefixes
      // ('1.5' → 1, '2x' → 2), which would silently truncate the result
      // list instead of using the default, and an oversized all-digit
      // value converts to a non-safe number. Only a complete non-negative
      // safe integer passes; anything else falls back to the default 100.
      const rawMax = String(options.max).trim();
      const numericMax = Number(rawMax);
      const maxResults =
        /^\d+$/.test(rawMax) && Number.isSafeInteger(numericMax)
          ? numericMax
          : 100;

      let objectUri: string | undefined = options.uri;
      if (!objectUri) {
        objectUri = await resolveObjectUri(adtClient, objectName, options.type);
        if (!objectUri) {
          console.error(`❌ Object '${objectName}' not found`);
          process.exit(1);
        }
      }

      const result = await adtClient.services.usageReferences.findReferences({
        uri: objectUri,
        maxResults,
      });

      // Map into the exact historical CLI shape (undefined keys omitted in
      // JSON output exactly as before).
      const usages: Usage[] = result.references.map((ref) => ({
        uri: ref.uri,
        parentUri: ref.parentUri,
        name: ref.name,
        type: ref.type,
        packageName: ref.packageName,
      }));
      const payload = {
        objectName,
        objectUri,
        numberOfResults: result.numberOfResults,
        description: result.description,
        usages,
      };

      if (options.json) {
        console.log(JSON.stringify(payload, null, 2));
        return;
      }

      printWhereUsedResult(objectName, objectUri, payload);
    } catch (error) {
      console.error(
        '❌ Where-used failed:',
        error instanceof Error ? error.message : String(error),
      );
      process.exit(1);
    }
  });
