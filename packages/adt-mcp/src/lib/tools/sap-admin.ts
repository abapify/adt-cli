/**
 * Tool: sap_admin – opt-in partial administration facade.
 *
 * This slice intentionally covers only exact MCP session lifecycle control and
 * system-info/service-discovery reads. It delegates every action to the same
 * operation implementation as the corresponding fine-grained tool.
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

export const SAP_ADMIN_ACTIONS = [
  'connect',
  'disconnect',
  'system_info',
  'discovery',
] as const;

export type SapAdminAction = (typeof SAP_ADMIN_ACTIONS)[number];

const ADMIN_ACTION_INPUT_SCHEMAS = {
  connect: z.looseObject({
    destination: z.string().optional(),
    baseUrl: sessionOrConnectionShape.baseUrl,
    client: sessionOrConnectionShape.client,
    username: sessionOrConnectionShape.username,
    password: sessionOrConnectionShape.password,
    systemId: sessionOrConnectionShape.systemId,
  }),
  disconnect: z.looseObject({
    destination: z.string().optional(),
  }),
  system_info: z.looseObject({
    scope: systemInfoReadInputShape.scope,
  }),
  discovery: z.looseObject({
    filter: z.string().optional(),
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
};

const ADMIN_ACTION_IRRELEVANT_FIELDS: Record<
  SapAdminAction,
  readonly string[]
> = {
  connect: ['scope', 'filter', 'objectUri', 'objectUris'],
  disconnect: [
    'baseUrl',
    'client',
    'username',
    'password',
    'systemId',
    'scope',
    'filter',
    'objectUri',
    'objectUris',
  ],
  system_info: ['filter', 'objectUri', 'objectUris'],
  discovery: ['scope', 'objectUri', 'objectUris'],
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
        'EXPERIMENTAL partial administration facade: manage MCP transport session lifecycle, inspect SAP system information, or discover ADT services through one explicit administration action. Only connect, disconnect, system_info, and discovery are implemented in this slice; gcts, rfc, flp, certificates, and generic operation dispatch are not implemented.',
      inputSchema: z.strictObject({
        baseUrl: sessionOrConnectionShape.baseUrl.describe(
          'SAP system base URL. Accepted for connect/system_info/discovery routing; rejected by disconnect.',
        ),
        client: sessionOrConnectionShape.client.describe(
          'SAP client number. Accepted for connect/system_info/discovery routing; rejected by disconnect.',
        ),
        username: sessionOrConnectionShape.username.describe(
          'Username for basic auth. Accepted for connect/system_info/discovery routing; rejected by disconnect.',
        ),
        password: sessionOrConnectionShape.password.describe(
          'Password for basic auth. Accepted for connect/system_info/discovery routing; rejected by disconnect.',
        ),
        systemId: sessionOrConnectionShape.systemId.describe(
          'Logical system id. Accepted for connect/system_info/discovery routing; rejected by disconnect.',
        ),
        action: z
          .enum(SAP_ADMIN_ACTIONS)
          .describe(
            'Administration action to execute. This partial facade implements exactly connect, disconnect, system_info, and discovery.',
          ),
        scope: systemInfoReadInputShape.scope.describe(
          'Optional only for system_info: what to retrieve (default: both). Rejected by connect, disconnect, and discovery.',
        ),
        filter: z
          .string()
          .optional()
          .describe(
            'Optional only for discovery: filter workspaces by title substring. Rejected by connect, disconnect, and system_info.',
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
