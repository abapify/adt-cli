/**
 * adt cts tr inspect-current - Inspect the first matching current transport
 *
 * Composite read-only command backed by the shared adt-services implementation.
 */

import { Command } from 'commander';
import {
  inspectCurrentCtsTransport,
  validateCtsInspectCurrentInput,
  type CtsInspectCurrentResult,
} from '@abapify/adt-services';
import { getAdtClientV2 } from '../../../utils/adt-client-v2';

function printInspectCurrentText(result: CtsInspectCurrentResult): void {
  const { selection, header, objects } = result;
  console.log(`📦 Current transport: ${result.transport}`);
  console.log(
    `   Selection: owner=${selection.owner} (${selection.ownerSource}), trfunction=${selection.trfunction}, status=${selection.status}`,
  );
  console.log(`   Matches: ${result.matchCount}`);
  console.log(`   Description: ${header.desc || '(no description)'}`);
  console.log(
    `   Owner: ${header.owner || 'unknown'} | Status: ${header.status || 'unknown'}`,
  );
  console.log(`   Objects (${objects.objects.length}):`);
  for (const object of objects.objects) {
    const funcLabel = object.obj_func ? ` [obj_func=${object.obj_func}]` : '';
    console.log(
      `     ${object.pgmid}/${object.type} ${object.name}${funcLabel}`,
    );
  }
}

export const ctsInspectCurrentCommand = new Command('inspect-current')
  .description(
    'Inspect the first matching modifiable workbench transport for the current SAP user',
  )
  .option(
    '--owner <user>',
    'Transport owner override (exact SAP user or explicit *)',
  )
  .option(
    '--trfunction <code>',
    'Transport function override (K/W/T/S/R/X/Q or explicit *)',
  )
  .option(
    '--status <code>',
    'Transport status override (D/O/P/R/L or explicit *)',
  )
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    try {
      const input = validateCtsInspectCurrentInput({
        owner: options.owner,
        trfunction: options.trfunction,
        status: options.status,
      });
      const client = await getAdtClientV2();
      const result = await inspectCurrentCtsTransport(client, input);

      if (options.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        printInspectCurrentText(result);
      }
    } catch (error) {
      console.error(
        '❌ Inspect current transport failed:',
        error instanceof Error ? error.message : String(error),
      );
      process.exit(1);
    }
  });
