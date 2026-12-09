/**
 * Shared gCTS operation implementations.
 *
 * Fine-grained gCTS tools and the explicit typed sap_admin read-only facade
 * actions are thin adapters over these functions. Keeping endpoint selection,
 * success serialization, validation ordering, and compatibility error prefixes
 * here prevents semantic drift between the two MCP surfaces.
 */

import type { ToolContext } from '../types';
import {
  errorResult,
  successResult,
  type TextToolResult,
  type ToolExtra,
} from './read-operations';
import {
  resolveClient,
  type LegacyConnectionArgs,
  type ResolvedClient,
} from './session-helpers';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function operationError(prefix: string, error: unknown): TextToolResult {
  return errorResult(`${prefix}: ${errorMessage(error)}`);
}

async function executeGctsReadOperation(
  ctx: ToolContext,
  args: LegacyConnectionArgs,
  extra: ToolExtra,
  errorPrefix: string,
  read: (client: ResolvedClient['client']) => Promise<unknown>,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    return successResult(await read(client));
  } catch (error) {
    return operationError(errorPrefix, error);
  }
}

function createGctsReadOperation<Args extends LegacyConnectionArgs>(
  errorPrefix: string,
  read: (client: ResolvedClient['client'], args: Args) => Promise<unknown>,
): (ctx: ToolContext, args: Args, extra: ToolExtra) => Promise<TextToolResult> {
  return (ctx, args, extra) =>
    executeGctsReadOperation(ctx, args, extra, errorPrefix, (client) =>
      read(client, args),
    );
}

export const executeGctsListReposRead =
  createGctsReadOperation<LegacyConnectionArgs>(
    'gcts_list_repos failed',
    async (client) => {
      const res = await client.adt.gcts.repository.list();
      return res.result ?? [];
    },
  );

export interface GctsRepositoryInput extends LegacyConnectionArgs {
  rid: string;
}

export const executeGctsGetRepoRead =
  createGctsReadOperation<GctsRepositoryInput>(
    'gcts_get_repo failed',
    async (client, args) => {
      const res = await client.adt.gcts.repository.get(args.rid);
      return res.result ?? res;
    },
  );

export const executeGctsListBranchesRead =
  createGctsReadOperation<GctsRepositoryInput>(
    'gcts_list_branches failed',
    async (client, args) => {
      const res = await client.adt.gcts.branches.list(args.rid);
      return res.branches ?? [];
    },
  );

export const executeGctsLogRead = createGctsReadOperation<GctsRepositoryInput>(
  'gcts_log failed',
  async (client, args) => {
    const res = await client.adt.gcts.repository.log(args.rid);
    return res.commits ?? [];
  },
);

export interface GctsConfigInput extends LegacyConnectionArgs {
  rid: string;
  action: 'get' | 'set' | 'unset' | 'list';
  key?: string;
  value?: string;
}

/**
 * Exact mixed-action gcts_config operation. The administration facade exposes
 * only the get/list read branches; set/unset remain available only through the
 * write-gated fine-grained compatibility tool.
 */
export async function executeGctsConfig(
  ctx: ToolContext,
  args: GctsConfigInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    if (args.action === 'list') {
      const repo = await client.adt.gcts.repository.get(args.rid);
      return successResult(repo.result?.config ?? []);
    }
    if (!args.key) {
      return operationError(
        'gcts_config failed',
        new Error(`${args.action} requires "key"`),
      );
    }
    if (args.action === 'get') {
      const res = await client.adt.gcts.config.get(args.rid, args.key);
      return successResult(res.result ?? res);
    }
    if (args.action === 'set') {
      if (!args.value) {
        return operationError(
          'gcts_config failed',
          new Error('set requires "value"'),
        );
      }
      const res = await client.adt.gcts.config.set(args.rid, {
        key: args.key,
        value: args.value,
      });
      return successResult(res);
    }
    // unset
    const res = await client.adt.gcts.config.delete(args.rid, args.key);
    return successResult(res);
  } catch (error) {
    return operationError('gcts_config failed', error);
  }
}
