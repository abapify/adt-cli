/**
 * Tool: sap_admin – opt-in partial read-only administration facade.
 *
 * This slice intentionally covers only exact system-info and service-discovery
 * reads. It delegates every action to the same operation implementation as the
 * corresponding fine-grained read tool.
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

export const SAP_ADMIN_ACTIONS = ['system_info', 'discovery'] as const;

export type SapAdminAction = (typeof SAP_ADMIN_ACTIONS)[number];

const ADMIN_ACTION_INPUT_SCHEMAS = {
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
  system_info: [...ADMIN_ROUTING_FIELDS, 'scope'],
  discovery: [...ADMIN_ROUTING_FIELDS, 'filter'],
};

const ADMIN_ACTION_IRRELEVANT_FIELDS: Record<
  SapAdminAction,
  readonly string[]
> = {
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

async function executeAdminSystemInfo(
  ctx: ToolContext,
  args: AdminActionArgs,
  extra: ToolExtra,
): Promise<TextToolResult> {
  const validated = validateAdminActionInput(
    'system_info',
    ADMIN_ACTION_INPUT_SCHEMAS.system_info,
    args,
  );
  if (!validated.ok) return validated.result;
  return executeSystemInfoRead(
    ctx,
    {
      ...facadeConnectionArgs(args),
      ...(validated.input.scope !== undefined
        ? { scope: validated.input.scope }
        : {}),
    },
    extra,
  );
}

async function executeAdminDiscovery(
  ctx: ToolContext,
  args: AdminActionArgs,
  extra: ToolExtra,
): Promise<TextToolResult> {
  const validated = validateAdminActionInput(
    'discovery',
    ADMIN_ACTION_INPUT_SCHEMAS.discovery,
    args,
  );
  if (!validated.ok) return validated.result;
  return executeDiscoveryRead(
    ctx,
    {
      ...facadeConnectionArgs(args),
      ...(validated.input.filter !== undefined
        ? { filter: validated.input.filter }
        : {}),
    },
    extra,
  );
}

async function executeAdminAction(
  ctx: ToolContext,
  args: AdminActionArgs,
  extra: ToolExtra,
): Promise<TextToolResult> {
  switch (args.action) {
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
        'EXPERIMENTAL partial read-only administration facade: inspect SAP system information or discover ADT services through one explicit administration read action. Only system_info and discovery are implemented in this slice; connect, disconnect, gcts, rfc, flp, certificates, and generic operation dispatch are not implemented.',
      inputSchema: z.strictObject({
        ...sessionOrConnectionShape,
        action: z
          .enum(SAP_ADMIN_ACTIONS)
          .describe(
            'Administration read action to execute. This partial facade implements only system_info and discovery.',
          ),
        scope: systemInfoReadInputShape.scope.describe(
          'Optional only for system_info: what to retrieve (default: both). Rejected by discovery.',
        ),
        filter: z
          .string()
          .optional()
          .describe(
            'Optional only for discovery: filter workspaces by title substring. Rejected by system_info.',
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
