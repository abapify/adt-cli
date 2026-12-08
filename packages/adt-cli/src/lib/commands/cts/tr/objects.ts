/**
 * adt cts tr objects <TR> - Query and filter transport objects
 *
 * Supports filtering by obj_func, pgmid, and object type.
 * Multiple transports can be queried with --also-transport.
 *
 * Examples:
 *   adt cts tr objects DEVK900001 --obj-func D --pgmid R3TR --json
 *   adt cts tr objects DEVK900001 --also-transport DEVK900002 --obj-func D --json
 */

import { Command } from 'commander';
import { getAdtClientV2 } from '../../../utils/adt-client-v2';
import { parseFilterOption } from '../../../utils/command-helpers';
import type { TransportObjectSelector } from '@abapify/adk';
import {
  readCtsTransportObjects,
  type CtsTransportObjectsPayload,
} from '@abapify/adt-services';

/** Merge the primary transport with --also-transport numbers. */
function collectTransportNumbers(
  transport: string,
  alsoTransport: string | undefined,
): string[] {
  const alsoTrParsed = parseFilterOption(alsoTransport, true);
  const alsoTrSingle: string[] = alsoTrParsed ? [alsoTrParsed as string] : [];
  const alsoTrArray: string[] = Array.isArray(alsoTrParsed)
    ? alsoTrParsed
    : alsoTrSingle;
  return [transport, ...alsoTrArray];
}

/** Build selector from CLI flags using the parseFilter helper. */
function buildSelector(options: {
  objFunc?: string;
  pgmid?: string;
  type?: string;
}): TransportObjectSelector {
  const selector: TransportObjectSelector = {};

  const objFunc = parseFilterOption(options.objFunc);
  if (objFunc !== undefined) selector.objFunc = objFunc;

  const pgmid = parseFilterOption(options.pgmid);
  if (pgmid !== undefined) selector.pgmid = pgmid;

  const type = parseFilterOption(options.type, true);
  if (type !== undefined) selector.type = type;

  return selector;
}

/** Print the object listing as JSON. */
function printObjectsJson(payload: CtsTransportObjectsPayload): void {
  console.log(JSON.stringify(payload, null, 2));
}

/** Print the object listing as a human-readable list. */
function printObjectsText(payload: CtsTransportObjectsPayload): void {
  console.log(
    `📦 Objects in ${payload.transports.join(', ')} (${payload.objects.length} found):`,
  );
  for (const obj of payload.objects) {
    const funcLabel = obj.obj_func ? ` [obj_func=${obj.obj_func}]` : '';
    const srcLabel =
      payload.transports.length > 1 ? ` (${obj.source_transport})` : '';
    console.log(
      `  ${obj.pgmid}/${obj.type} ${obj.name}${funcLabel}${srcLabel}`,
    );
  }
}

export const ctsObjectsCommand = new Command('objects')
  .description('List objects in a transport request with optional filters')
  .argument('<transport>', 'Transport number (e.g., DEVK900001)')
  .option(
    '--obj-func <func>',
    'Filter by object function code (comma-separated, e.g. D or D,K). Default: all',
  )
  .option(
    '--pgmid <pgmid>',
    'Filter by program ID (comma-separated, e.g. R3TR or R3TR,LIMU). Default: all',
  )
  .option(
    '--type <types>',
    'Filter by object type (comma-separated, e.g. CLAS,TABL). Default: all',
  )
  .option(
    '--also-transport <numbers>',
    'Additional transport numbers to merge (comma-separated)',
  )
  .option('--json', 'Output as JSON')
  .action(async (transport: string, options) => {
    try {
      const client = await getAdtClientV2();

      const allTransportNumbers = collectTransportNumbers(
        transport,
        options.alsoTransport,
      );

      // Build selector from CLI flags using the parseFilter helper
      const selector = buildSelector(options);
      const payload = await readCtsTransportObjects(
        client,
        allTransportNumbers,
        selector,
      );

      if (options.json) {
        printObjectsJson(payload);
      } else {
        printObjectsText(payload);
      }
    } catch (error) {
      console.error(
        '❌ Failed:',
        error instanceof Error ? error.message : String(error),
      );
      process.exit(1);
    }
  });
