/**
 * Tool: sap_admin – opt-in partial administration facade.
 *
 * This slice intentionally covers only exact MCP session lifecycle control and
 * system-info/service-discovery reads, and four read-only FLP queries. It delegates
 * every action to the same operation implementation as the corresponding
 * fine-grained tool.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import {
  errorResult,
  executeDiscoveryRead,
  executeSystemInfoRead,
  type TextToolResult,
  type ToolExtra,
} from './read-operations';
import { systemInfoReadInputShape } from './system-info';
import {
  facadeConnectionArgs,
  validateFacadeActionInput,
} from './facade-validation';
import {
  executeSessionConnect,
  executeSessionDisconnect,
} from './session-control-operations';
import {
  executeGetFlpTileRead,
  executeListFlpCatalogsRead,
  executeListFlpGroupsRead,
  executeListFlpTilesRead,
} from './flp-operations';

export const SAP_ADMIN_ACTIONS = [
  'connect',
  'disconnect',
  'system_info',
  'discovery',
  'flp_list_catalogs',
  'flp_list_groups',
  'flp_list_tiles',
  'flp_get_tile',
] as const;

export type SapAdminAction = (typeof SAP_ADMIN_ACTIONS)[number];

const ADMIN_CONNECTION_INPUT_SHAPE = {
  destination: z.string().optional(),
  baseUrl: sessionOrConnectionShape.baseUrl,
  client: sessionOrConnectionShape.client,
  username: sessionOrConnectionShape.username,
  password: sessionOrConnectionShape.password,
  systemId: sessionOrConnectionShape.systemId,
} as const;

const ADMIN_ACTION_INPUT_SCHEMAS = {
  connect: z.looseObject(ADMIN_CONNECTION_INPUT_SHAPE),
  disconnect: z.looseObject({
    destination: z.string().optional(),
  }),
  system_info: z.looseObject({
    scope: systemInfoReadInputShape.scope,
  }),
  discovery: z.looseObject({
    filter: z.string().optional(),
  }),
  flp_list_catalogs: z.looseObject(ADMIN_CONNECTION_INPUT_SHAPE),
  flp_list_groups: z.looseObject(ADMIN_CONNECTION_INPUT_SHAPE),
  flp_list_tiles: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    catalogId: z.string().min(1).optional(),
  }),
  flp_get_tile: z.looseObject({
    ...ADMIN_CONNECTION_INPUT_SHAPE,
    tileId: z.string().min(1),
  }),
} as const;

const ADMIN_ROUTING_FIELDS = [
  'action',
  'destination',
  'baseUrl',
  'client',
  'username',
  'password',
  'systemId',
] as const;

const ADMIN_ACTION_ALLOWED_FIELDS: Record<SapAdminAction, readonly string[]> = {
  connect: ADMIN_ROUTING_FIELDS,
  disconnect: ['action', 'destination'],
  system_info: [...ADMIN_ROUTING_FIELDS, 'scope'],
  discovery: [...ADMIN_ROUTING_FIELDS, 'filter'],
  flp_list_catalogs: ADMIN_ROUTING_FIELDS,
  flp_list_groups: ADMIN_ROUTING_FIELDS,
  flp_list_tiles: [...ADMIN_ROUTING_FIELDS, 'catalogId'],
  flp_get_tile: [...ADMIN_ROUTING_FIELDS, 'tileId'],
};

const ADMIN_ACTION_IRRELEVANT_FIELDS: Record<
  SapAdminAction,
  readonly string[]
> = {
  connect: [
    'scope',
    'filter',
    'catalogId',
    'tileId',
    'objectUri',
    'objectUris',
  ],
  disconnect: [
    'baseUrl',
    'client',
    'username',
    'password',
    'systemId',
    'scope',
    'filter',
    'catalogId',
    'tileId',
    'objectUri',
    'objectUris',
  ],
  system_info: ['filter', 'catalogId', 'tileId', 'objectUri', 'objectUris'],
  discovery: ['scope', 'catalogId', 'tileId', 'objectUri', 'objectUris'],
  flp_list_catalogs: [
    'scope',
    'filter',
    'catalogId',
    'tileId',
    'objectUri',
    'objectUris',
  ],
  flp_list_groups: [
    'scope',
    'filter',
    'catalogId',
    'tileId',
    'objectUri',
    'objectUris',
  ],
  flp_list_tiles: ['scope', 'filter', 'tileId', 'objectUri', 'objectUris'],
  flp_get_tile: ['scope', 'filter', 'catalogId', 'objectUri', 'objectUris'],
};

function validateAdminActionInput<Schema extends z.ZodType>(
  action: SapAdminAction,
  schema: Schema,
  args: unknown,
) {
  return validateFacadeActionInput({
    toolName: 'sap_admin',
    action,
    schema,
    args,
    irrelevantFields: ADMIN_ACTION_IRRELEVANT_FIELDS[action],
    allowedFields: ADMIN_ACTION_ALLOWED_FIELDS[action],
  });
}

type AdminActionArgs = Record<string, unknown> & {
  action: SapAdminAction;
};

type AdminActionExecutor<Schema extends z.ZodType> = (
  ctx: ToolContext,
  args: AdminActionArgs,
  extra: ToolExtra,
  input: z.output<Schema>,
) => Promise<TextToolResult>;

/**
 * Shared validation seam for facade actions. The public dispatch below stays
 * explicit and static; this helper only removes repeated validation plumbing.
 */
function createAdminAction<Schema extends z.ZodType>(
  action: SapAdminAction,
  schema: Schema,
  execute: AdminActionExecutor<Schema>,
) {
  return async (
    ctx: ToolContext,
    args: AdminActionArgs,
    extra: ToolExtra,
  ): Promise<TextToolResult> => {
    const validated = validateAdminActionInput(action, schema, args);
    if (!validated.ok) return validated.result;
    return execute(ctx, args, extra, validated.input);
  };
}

const executeAdminConnect = createAdminAction(
  'connect',
  ADMIN_ACTION_INPUT_SCHEMAS.connect,
  (ctx, args, extra) =>
    executeSessionConnect(ctx, facadeConnectionArgs(args), extra),
);

const executeAdminDisconnect = createAdminAction(
  'disconnect',
  ADMIN_ACTION_INPUT_SCHEMAS.disconnect,
  (ctx, args, extra) =>
    executeSessionDisconnect(ctx, facadeConnectionArgs(args), extra),
);

const executeAdminSystemInfo = createAdminAction(
  'system_info',
  ADMIN_ACTION_INPUT_SCHEMAS.system_info,
  (ctx, args, extra, input) =>
    executeSystemInfoRead(
      ctx,
      {
        ...facadeConnectionArgs(args),
        ...(input.scope !== undefined ? { scope: input.scope } : {}),
      },
      extra,
    ),
);

const executeAdminDiscovery = createAdminAction(
  'discovery',
  ADMIN_ACTION_INPUT_SCHEMAS.discovery,
  (ctx, args, extra, input) =>
    executeDiscoveryRead(
      ctx,
      {
        ...facadeConnectionArgs(args),
        ...(input.filter !== undefined ? { filter: input.filter } : {}),
      },
      extra,
    ),
);

const executeAdminFlpListCatalogs = createAdminAction(
  'flp_list_catalogs',
  ADMIN_ACTION_INPUT_SCHEMAS.flp_list_catalogs,
  (ctx, args, extra) =>
    executeListFlpCatalogsRead(ctx, facadeConnectionArgs(args), extra),
);

const executeAdminFlpListGroups = createAdminAction(
  'flp_list_groups',
  ADMIN_ACTION_INPUT_SCHEMAS.flp_list_groups,
  (ctx, args, extra) =>
    executeListFlpGroupsRead(ctx, facadeConnectionArgs(args), extra),
);

const executeAdminFlpListTiles = createAdminAction(
  'flp_list_tiles',
  ADMIN_ACTION_INPUT_SCHEMAS.flp_list_tiles,
  (ctx, args, extra, input) =>
    executeListFlpTilesRead(
      ctx,
      {
        ...facadeConnectionArgs(args),
        ...(input.catalogId !== undefined
          ? { catalogId: input.catalogId }
          : {}),
      },
      extra,
    ),
);

const executeAdminFlpGetTile = createAdminAction(
  'flp_get_tile',
  ADMIN_ACTION_INPUT_SCHEMAS.flp_get_tile,
  (ctx, args, extra, input) =>
    executeGetFlpTileRead(
      ctx,
      { ...facadeConnectionArgs(args), tileId: input.tileId },
      extra,
    ),
);

async function executeAdminAction(
  ctx: ToolContext,
  args: AdminActionArgs,
  extra: ToolExtra,
): Promise<TextToolResult> {
  switch (args.action) {
    case 'connect':
      return executeAdminConnect(ctx, args, extra);
    case 'disconnect':
      return executeAdminDisconnect(ctx, args, extra);
    case 'system_info':
      return executeAdminSystemInfo(ctx, args, extra);
    case 'discovery':
      return executeAdminDiscovery(ctx, args, extra);
    case 'flp_list_catalogs':
      return executeAdminFlpListCatalogs(ctx, args, extra);
    case 'flp_list_groups':
      return executeAdminFlpListGroups(ctx, args, extra);
    case 'flp_list_tiles':
      return executeAdminFlpListTiles(ctx, args, extra);
    case 'flp_get_tile':
      return executeAdminFlpGetTile(ctx, args, extra);
    default:
      return errorResult(`Unknown sap_admin action: ${String(args.action)}`);
  }
}

export function registerSapAdminTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.registerTool(
    'sap_admin',
    {
      description:
        'EXPERIMENTAL partial administration facade: manage MCP transport session lifecycle, inspect SAP system information, discover ADT services, or read Fiori Launchpad catalogs, groups, and tiles through one explicit administration action. Only connect, disconnect, system_info, discovery, flp_list_catalogs, flp_list_groups, flp_list_tiles, and flp_get_tile are implemented in this slice; gcts, rfc, certificates, generic operation dispatch, and all other administration actions are not implemented.',
      inputSchema: z.strictObject({
        baseUrl: sessionOrConnectionShape.baseUrl.describe(
          'SAP system base URL. Accepted for connect/system_info/discovery/FLP-read routing; rejected by disconnect.',
        ),
        client: sessionOrConnectionShape.client.describe(
          'SAP client number. Accepted for connect/system_info/discovery/FLP-read routing; rejected by disconnect.',
        ),
        username: sessionOrConnectionShape.username.describe(
          'Username for basic auth. Accepted for connect/system_info/discovery/FLP-read routing; rejected by disconnect.',
        ),
        password: sessionOrConnectionShape.password.describe(
          'Password for basic auth. Accepted for connect/system_info/discovery/FLP-read routing; rejected by disconnect.',
        ),
        systemId: sessionOrConnectionShape.systemId.describe(
          'Logical system id. Accepted for connect/system_info/discovery/FLP-read routing; rejected by disconnect.',
        ),
        action: z
          .enum(SAP_ADMIN_ACTIONS)
          .describe(
            'Administration action to execute. This partial facade implements exactly connect, disconnect, system_info, discovery, flp_list_catalogs, flp_list_groups, flp_list_tiles, and flp_get_tile.',
          ),
        scope: systemInfoReadInputShape.scope.describe(
          'Optional only for system_info: what to retrieve (default: both). Rejected by connect, disconnect, discovery, and the FLP read actions.',
        ),
        filter: z
          .string()
          .optional()
          .describe(
            'Optional only for discovery: filter workspaces by title substring. Rejected by connect, disconnect, system_info, and the FLP read actions.',
          ),
        catalogId: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Optional only for flp_list_tiles: non-empty catalog id selecting catalog-bound tiles. Empty strings are rejected as facade validation hardening; rejected by every other action.',
          ),
        tileId: z
          .string()
          .min(1)
          .optional()
          .describe(
            'Required non-empty only for flp_get_tile: full CHIP id. Rejected by every other action.',
          ),
        objectUri: z.never().optional(),
        objectUris: z.never().optional(),
      }),
    },
    async (args, extra) =>
      executeAdminAction(
        ctx,
        args as Record<string, unknown> & { action: SapAdminAction },
        extra ?? {},
      ),
  );
}
