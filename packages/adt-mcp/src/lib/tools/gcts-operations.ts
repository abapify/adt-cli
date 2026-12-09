/**
 * Shared gCTS operation implementations.
 *
 * Fine-grained gCTS tools and the explicit typed sap_admin facade actions are
 * thin adapters over these functions. Keeping endpoint selection, success
 * serialization, validation ordering, and compatibility error prefixes here
 * prevents semantic drift between the two MCP surfaces.
 */

import {
  assertSafeGctsBranchName,
  assertSafeGctsRepositoryId,
} from '@abapify/adt-contracts';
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

type GctsClientOperationInvoker<Args extends LegacyConnectionArgs> = (
  client: ResolvedClient['client'],
  args: Args,
) => Promise<unknown>;

function createGctsClientOperation<Args extends LegacyConnectionArgs>(
  errorPrefix: string,
  invoke: GctsClientOperationInvoker<Args>,
  validate?: (args: Args) => void,
): (ctx: ToolContext, args: Args, extra: ToolExtra) => Promise<TextToolResult> {
  return async (ctx, args, extra) => {
    try {
      validate?.(args);
      const { client } = await resolveClient(ctx, args, extra);
      return successResult(await invoke(client, args));
    } catch (error) {
      return operationError(errorPrefix, error);
    }
  };
}

export const executeGctsListReposRead =
  createGctsClientOperation<LegacyConnectionArgs>(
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
  createGctsClientOperation<GctsRepositoryInput>(
    'gcts_get_repo failed',
    async (client, args) => {
      const res = await client.adt.gcts.repository.get(args.rid);
      return res.result ?? res;
    },
  );

export const executeGctsListBranchesRead =
  createGctsClientOperation<GctsRepositoryInput>(
    'gcts_list_branches failed',
    async (client, args) => {
      const res = await client.adt.gcts.branches.list(args.rid);
      return res.branches ?? [];
    },
  );

export const executeGctsLogRead =
  createGctsClientOperation<GctsRepositoryInput>(
    'gcts_log failed',
    async (client, args) => {
      const res = await client.adt.gcts.repository.log(args.rid);
      return res.commits ?? [];
    },
  );

export interface GctsCreateRepoInput extends LegacyConnectionArgs {
  rid: string;
  url: string;
  vsid?: string;
  role?: 'SOURCE' | 'TARGET';
  type?: 'GITHUB' | 'GIT';
  startingFolder?: string;
  vcsToken?: string;
}

/** Exact shared implementation behind fine-grained and facade create-repo. */
export async function executeGctsCreateRepo(
  ctx: ToolContext,
  args: GctsCreateRepoInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const config: Array<{ key: string; value: string }> = [];
    if (args.startingFolder)
      config.push({ key: 'VCS_TARGET_DIR', value: args.startingFolder });
    if (args.vcsToken)
      config.push({ key: 'CLIENT_VCS_AUTH_TOKEN', value: args.vcsToken });

    const body = {
      repository: args.rid,
      data: {
        rid: args.rid,
        name: args.rid,
        vsid: args.vsid ?? '6IT',
        url: args.url,
        role: args.role ?? 'SOURCE',
        type: args.type ?? 'GITHUB',
        connection: 'ssl',
        ...(config.length > 0 ? { config } : {}),
      },
    };
    const res = await client.adt.gcts.repository.create(body);
    return successResult(res.repository ?? res.result ?? res);
  } catch (error) {
    return operationError('gcts_create_repo failed', error);
  }
}

/** Exact shared implementation behind fine-grained and facade clone-repo. */
export const executeGctsCloneRepo =
  createGctsClientOperation<GctsRepositoryInput>(
    'gcts_clone_repo failed',
    (client, args) => client.adt.gcts.repository.clone(args.rid),
  );

/** Exact shared implementation behind fine-grained and facade delete-repo. */
export const executeGctsDeleteRepo =
  createGctsClientOperation<GctsRepositoryInput>(
    'gcts_delete_repo failed',
    (client, args) => client.adt.gcts.repository.delete(args.rid),
  );

/** Exact shared implementation behind fine-grained and facade pull. */
export const executeGctsPull = createGctsClientOperation<GctsRepositoryInput>(
  'gcts_pull failed',
  (client, args) => client.adt.gcts.repository.pull(args.rid),
);

/** Exact shared implementation behind fine-grained and facade push. */
export const executeGctsPush = createGctsClientOperation<GctsRepositoryInput>(
  'gcts_push failed',
  (client, args) => client.adt.gcts.repository.push(args.rid),
  (args) => assertSafeGctsRepositoryId(args.rid),
);

export interface GctsDeleteBranchInput extends LegacyConnectionArgs {
  rid: string;
  name: string;
}

/** Exact shared implementation behind fine-grained and facade branch delete. */
export const executeGctsDeleteBranch =
  createGctsClientOperation<GctsDeleteBranchInput>(
    'gcts_delete_branch failed',
    (client, args) => client.adt.gcts.branches.delete(args.rid, args.name),
    (args) => {
      assertSafeGctsRepositoryId(args.rid);
      assertSafeGctsBranchName(args.name);
    },
  );

export interface GctsCommitInput extends GctsRepositoryInput {
  message?: string;
  description?: string;
  corrnr?: string;
  devc?: string;
}

/** Exact shared implementation behind fine-grained and facade commit. */
export const executeGctsCommit = createGctsClientOperation<GctsCommitInput>(
  'gcts_commit failed',
  async (client, args) => {
    const objects = args.corrnr
      ? [{ object: args.corrnr, type: 'TRANSPORT' }]
      : [
          {
            object: (args.devc ?? args.rid).toUpperCase(),
            type: 'FULL_PACKAGE',
          },
        ];
    const defaultMsg = args.corrnr
      ? `Transport ${args.corrnr}`
      : `Export package ${(args.devc ?? args.rid).toUpperCase()}`;
    const body = {
      message: args.message ?? defaultMsg,
      autoPush: 'true' as const,
      objects,
      ...(args.description ? { description: args.description } : {}),
    };
    return client.adt.gcts.commits.commit(args.rid, body);
  },
  (args) => {
    if (args.corrnr !== undefined && args.devc !== undefined) {
      throw new Error('corrnr and devc are mutually exclusive');
    }
    if (args.corrnr === '') {
      throw new Error('corrnr must not be empty when supplied');
    }
    if (args.devc === '') {
      throw new Error('devc must not be empty when supplied');
    }
  },
);

export interface GctsCreateBranchInput extends LegacyConnectionArgs {
  rid: string;
  name: string;
  localOnly?: boolean;
  symbolic?: boolean;
  peeled?: boolean;
}

/** Exact shared implementation behind fine-grained and facade create-branch. */
export async function executeGctsCreateBranch(
  ctx: ToolContext,
  args: GctsCreateBranchInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  try {
    const { client } = await resolveClient(ctx, args, extra);
    const body = {
      branch: args.name,
      type: args.localOnly ? ('local' as const) : ('global' as const),
      isSymbolic: Boolean(args.symbolic),
      isPeeled: Boolean(args.peeled),
    };
    const res = await client.adt.gcts.branches.create(args.rid, body);
    return successResult(res.branch ?? res);
  } catch (error) {
    return operationError('gcts_create_branch failed', error);
  }
}

interface GctsCurrentBranchInput extends LegacyConnectionArgs {
  rid: string;
  currentBranch?: string;
}

async function resolveGctsCurrentBranch(
  client: ResolvedClient['client'],
  args: GctsCurrentBranchInput,
): Promise<string> {
  let current = args.currentBranch;
  if (!current) {
    const repository = await client.adt.gcts.repository.get(args.rid);
    current = repository.result?.branch || 'main';
  }
  return current;
}

export interface GctsCheckoutBranchInput extends GctsCurrentBranchInput {
  branch: string;
}

/** Exact shared implementation behind fine-grained and facade checkout. */
export const executeGctsCheckoutBranch =
  createGctsClientOperation<GctsCheckoutBranchInput>(
    'gcts_checkout_branch failed',
    async (client, input) => {
      const current = await resolveGctsCurrentBranch(client, input);
      return client.adt.gcts.repository.checkout(
        input.rid,
        current,
        input.branch,
      );
    },
  );

export interface GctsSwitchBranchInput extends GctsCurrentBranchInput {
  target: string;
}

/** Exact shared implementation behind fine-grained and facade switch. */
export const executeGctsSwitchBranch =
  createGctsClientOperation<GctsSwitchBranchInput>(
    'gcts_switch_branch failed',
    async (client, input) => {
      const current = await resolveGctsCurrentBranch(client, input);
      return client.adt.gcts.branches.switch(input.rid, current, input.target);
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
 * typed get/list read aliases and write-gated set/unset aliases; it does not
 * expose the coarse mixed-action compatibility shape.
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
