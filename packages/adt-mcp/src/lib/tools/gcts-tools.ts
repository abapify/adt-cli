/**
 * MCP tools for SAP gCTS (git-enabled CTS).
 *
 * Mirrors the CLI subcommands exposed by `@abapify/adt-plugin-gcts-cli` but
 * wraps each contract call in an individual MCP tool. All tools go through
 * `client.adt.gcts.*` (from `@abapify/adt-contracts`) — no manual URLs.
 *
 * One file per tool is the canonical pattern (see `adt-mcp/AGENTS.md`), but
 * the twelve gCTS tools are thin wrappers over single contract calls, so
 * grouping them here keeps the diff small and the pattern obvious. Split
 * into per-file modules once any tool grows non-trivial logic.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import type { TextToolResult, ToolExtra } from './read-operations';
import {
  executeGctsCheckoutBranch,
  executeGctsCloneRepo,
  executeGctsCommit,
  executeGctsConfig,
  executeGctsCreateBranch,
  executeGctsCreateRepo,
  executeGctsDeleteBranch,
  executeGctsDeleteRepo,
  executeGctsGetRepoRead,
  executeGctsListBranchesRead,
  executeGctsListReposRead,
  executeGctsLogRead,
  executeGctsPull,
  executeGctsPush,
  executeGctsSwitchBranch,
} from './gcts-operations';
import type { GctsRepositoryInput } from './gcts-operations';

// ── Individual tool registrations ──────────────────────────────────────────

type GctsRidOperation = (
  ctx: ToolContext,
  args: GctsRepositoryInput,
  extra: ToolExtra,
) => Promise<TextToolResult>;

interface GctsRidToolConfig {
  server: McpServer;
  ctx: ToolContext;
  toolName: string;
  toolDescription: string;
  execute: GctsRidOperation;
}

function registerGctsRidTool({
  server,
  ctx,
  toolName,
  toolDescription,
  execute,
}: GctsRidToolConfig): void {
  server.tool(
    toolName,
    toolDescription,
    { ...sessionOrConnectionShape, rid: z.string().describe('Repository ID') },
    async (args, extra) => execute(ctx, args, extra ?? {}),
  );
}

const GCTS_RID_TOOL_DEFINITIONS = {
  getRepo: {
    toolName: 'gcts_get_repo',
    toolDescription: 'Get a single gCTS repository by RID',
    execute: executeGctsGetRepoRead,
  },
  cloneRepo: {
    toolName: 'gcts_clone_repo',
    toolDescription: 'Clone an existing gCTS repository (POST /clone)',
    execute: executeGctsCloneRepo,
  },
  deleteRepo: {
    toolName: 'gcts_delete_repo',
    toolDescription: 'Delete a gCTS repository (DELETE /repository/<rid>)',
    execute: executeGctsDeleteRepo,
  },
  pull: {
    toolName: 'gcts_pull',
    toolDescription: 'Pull a gCTS repository (GET /pullByCommit)',
    execute: executeGctsPull,
  },
  push: {
    toolName: 'gcts_push',
    toolDescription: 'Push a gCTS repository (GET /push)',
    execute: executeGctsPush,
  },
  listBranches: {
    toolName: 'gcts_list_branches',
    toolDescription: 'List branches of a gCTS repository',
    execute: executeGctsListBranchesRead,
  },
  log: {
    toolName: 'gcts_log',
    toolDescription: 'Show the commit history of a gCTS repository',
    execute: executeGctsLogRead,
  },
} as const;

function createGctsRidToolRegistrar(
  definition: Pick<
    GctsRidToolConfig,
    'toolName' | 'toolDescription' | 'execute'
  >,
): (server: McpServer, ctx: ToolContext) => void {
  return (server, ctx) => registerGctsRidTool({ server, ctx, ...definition });
}

export const registerGctsGetRepoTool = createGctsRidToolRegistrar(
  GCTS_RID_TOOL_DEFINITIONS.getRepo,
);
export const registerGctsCloneRepoTool = createGctsRidToolRegistrar(
  GCTS_RID_TOOL_DEFINITIONS.cloneRepo,
);
export const registerGctsDeleteRepoTool = createGctsRidToolRegistrar(
  GCTS_RID_TOOL_DEFINITIONS.deleteRepo,
);
export const registerGctsPullTool = createGctsRidToolRegistrar(
  GCTS_RID_TOOL_DEFINITIONS.pull,
);
export const registerGctsPushTool = createGctsRidToolRegistrar(
  GCTS_RID_TOOL_DEFINITIONS.push,
);
export const registerGctsListBranchesTool = createGctsRidToolRegistrar(
  GCTS_RID_TOOL_DEFINITIONS.listBranches,
);
export const registerGctsLogTool = createGctsRidToolRegistrar(
  GCTS_RID_TOOL_DEFINITIONS.log,
);

export function registerGctsListReposTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'gcts_list_repos',
    'List gCTS repositories on the SAP system',
    { ...sessionOrConnectionShape },
    async (args, extra) => executeGctsListReposRead(ctx, args, extra ?? {}),
  );
}

export function registerGctsCreateRepoTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'gcts_create_repo',
    'Create a new gCTS repository (POST /repository)',
    {
      ...sessionOrConnectionShape,
      rid: z.string().describe('Repository ID'),
      url: z.string().describe('Git URL (https://...)'),
      vsid: z.string().optional().describe('Virtual system ID (default: 6IT)'),
      role: z
        .enum(['SOURCE', 'TARGET'])
        .optional()
        .describe('Repository role (default: SOURCE)'),
      type: z
        .enum(['GITHUB', 'GIT'])
        .optional()
        .describe('Repository type (default: GITHUB)'),
      startingFolder: z
        .string()
        .optional()
        .describe('Repository start directory (default: src/)'),
      vcsToken: z
        .string()
        .optional()
        .describe('VCS authentication token (if required)'),
    },
    async (args, extra) => executeGctsCreateRepo(ctx, args, extra ?? {}),
  );
}

function gctsBranchNameInputShape(nameDescription: string) {
  return {
    ...sessionOrConnectionShape,
    rid: z.string().describe('Repository ID'),
    name: z.string().describe(nameDescription),
  };
}

export function registerGctsCheckoutBranchTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'gcts_checkout_branch',
    'Check out a branch in a gCTS repository',
    {
      ...sessionOrConnectionShape,
      rid: z.string().describe('Repository ID'),
      branch: z.string().describe('Target branch'),
      currentBranch: z
        .string()
        .optional()
        .describe('Current branch (auto-detected if omitted)'),
    },
    async (args, extra) => executeGctsCheckoutBranch(ctx, args, extra ?? {}),
  );
}

export function registerGctsCreateBranchTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'gcts_create_branch',
    'Create a branch in a gCTS repository',
    {
      ...gctsBranchNameInputShape('New branch name'),
      localOnly: z.boolean().optional().describe('Create a local branch only'),
      symbolic: z.boolean().optional(),
      peeled: z.boolean().optional(),
    },
    async (args, extra) => executeGctsCreateBranch(ctx, args, extra ?? {}),
  );
}

export function registerGctsDeleteBranchTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'gcts_delete_branch',
    'Delete a branch in a gCTS repository',
    gctsBranchNameInputShape('Branch name to delete'),
    async (args, extra) => executeGctsDeleteBranch(ctx, args, extra ?? {}),
  );
}

export function registerGctsSwitchBranchTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'gcts_switch_branch',
    'Switch branches in a gCTS repository',
    {
      ...sessionOrConnectionShape,
      rid: z.string().describe('Repository ID'),
      target: z.string().describe('Target branch'),
      currentBranch: z.string().optional(),
    },
    async (args, extra) => executeGctsSwitchBranch(ctx, args, extra ?? {}),
  );
}

export function registerGctsCommitTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'gcts_commit',
    'Commit a package or transport into a gCTS repository',
    {
      ...sessionOrConnectionShape,
      rid: z.string().describe('Repository ID'),
      message: z.string().optional().describe('Commit message'),
      description: z.string().optional().describe('Long description'),
      corrnr: z
        .string()
        .optional()
        .describe('Transport number (mutually exclusive with devc)'),
      devc: z
        .string()
        .optional()
        .describe('ABAP package name (defaults to RID when corrnr is absent)'),
    },
    async (args, extra) => executeGctsCommit(ctx, args, extra ?? {}),
  );
}

export function registerGctsConfigTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'gcts_config',
    'Get, set, unset, or list gCTS repository configuration entries',
    {
      ...sessionOrConnectionShape,
      rid: z.string().describe('Repository ID'),
      action: z
        .enum(['get', 'set', 'unset', 'list'])
        .describe('Operation to perform'),
      key: z.string().optional().describe('Config key (for get/set/unset)'),
      value: z.string().optional().describe('Config value (for set)'),
    },
    async (args, extra) => executeGctsConfig(ctx, args, extra ?? {}),
  );
}

// ── Aggregate registrar ────────────────────────────────────────────────────

export function registerGctsTools(server: McpServer, ctx: ToolContext): void {
  registerGctsListReposTool(server, ctx);
  registerGctsGetRepoTool(server, ctx);
  registerGctsCreateRepoTool(server, ctx);
  registerGctsCloneRepoTool(server, ctx);
  registerGctsDeleteRepoTool(server, ctx);
  registerGctsPullTool(server, ctx);
  registerGctsPushTool(server, ctx);
  registerGctsCheckoutBranchTool(server, ctx);
  registerGctsListBranchesTool(server, ctx);
  registerGctsCreateBranchTool(server, ctx);
  registerGctsDeleteBranchTool(server, ctx);
  registerGctsSwitchBranchTool(server, ctx);
  registerGctsCommitTool(server, ctx);
  registerGctsLogTool(server, ctx);
  registerGctsConfigTool(server, ctx);
}
