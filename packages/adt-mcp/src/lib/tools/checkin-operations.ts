/**
 * Shared checkin operation implementation.
 *
 * The fine-grained `checkin` tool and the canonical `sap_write` facade are thin
 * adapters over this module so both surfaces preserve one behavior
 * implementation. Business logic remains in `CheckinService`.
 */

import { CheckinService } from '@abapify/adt-services';
import { createLockService, FileLockStore } from '@abapify/adt-locks';
import type { ToolContext } from '../types';
import type { TextToolResult, ToolExtra } from './read-operations';
import { resolveClient, type LegacyConnectionArgs } from './session-helpers';

export interface CheckinOperationInput extends LegacyConnectionArgs {
  sourceDir: string;
  format?: string;
  rootPackage?: string;
  transport?: string;
  objectTypes?: string[];
  dryRun?: boolean;
  activate?: boolean;
  unlock?: boolean;
  abapLanguageVersion?: string;
}

export async function executeCheckinOperation(
  ctx: ToolContext,
  args: CheckinOperationInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const lockStore = new FileLockStore();
    const adkContext = {
      client,
      lockStore,
      lockService: createLockService(client, { store: lockStore }),
    };

    const service = new CheckinService();
    const result = await service.checkin({
      sourceDir: args.sourceDir,
      adkContext,
      format: args.format ?? 'abapgit',
      rootPackage: args.rootPackage,
      transport: args.transport,
      objectTypes: args.objectTypes,
      dryRun: args.dryRun,
      activate: args.activate,
      unlock: args.unlock,
      abapLanguageVersion: args.abapLanguageVersion,
    });

    const incompleteApply = result.aborted || result.apply.totals.failed > 0;

    return {
      ...(incompleteApply ? { isError: true as const } : {}),
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            {
              sourceDir: result.sourceDir,
              format: result.format,
              discovered: result.discovered,
              actions: result.actions,
              totals: result.apply.totals,
              aborted: result.aborted,
              summary: result.summary,
              groups: result.groups,
            },
            null,
            2,
          ),
        },
      ],
    };
  } catch (error) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: `checkin failed: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
    };
  }
}
