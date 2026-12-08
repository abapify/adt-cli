/**
 * Tool: sap_transport – opt-in partial read-only transport facade.
 *
 * This slice intentionally covers only transport list/inspection behavior
 * backed by the current fine-grained CTS read tools. Transport mutation,
 * task management, filtered search, and composite current-state inspection
 * remain outside this facade slice.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import {
  errorResult,
  type TextToolResult,
  type ToolExtra,
} from './read-operations';
import {
  executeTransportInspect,
  executeTransportList,
  executeTransportMetadata,
  executeTransportObjects,
} from './transport-operations';
import {
  facadeConnectionArgs,
  validateFacadeActionInput,
} from './facade-validation';

export const SAP_TRANSPORT_ACTIONS = [
  'list',
  'inspect',
  'objects',
  'metadata',
] as const;

export type SapTransportAction = (typeof SAP_TRANSPORT_ACTIONS)[number];

const requiredTransport = z
  .string()
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u,
    'must be a path-safe transport number',
  );

const TRANSPORT_ACTION_INPUT_SCHEMAS = {
  list: z.looseObject({
    maxResults: z.number().optional(),
  }),
  inspect: z.looseObject({
    transport: requiredTransport,
  }),
  objects: z.looseObject({
    transport: requiredTransport,
    objFunc: z.string().optional(),
    pgmid: z.string().optional(),
    type: z.string().optional(),
    alsoTransports: z.array(requiredTransport).optional(),
  }),
  metadata: z.looseObject({
    transport: requiredTransport,
  }),
} as const;

const TRANSPORT_ACTION_IRRELEVANT_FIELDS: Record<
  SapTransportAction,
  readonly string[]
> = {
  list: [
    'transport',
    'objFunc',
    'pgmid',
    'type',
    'alsoTransports',
    'owner',
    'status',
    'trfunction',
  ],
  inspect: [
    'maxResults',
    'objFunc',
    'pgmid',
    'type',
    'alsoTransports',
    'owner',
    'status',
    'trfunction',
  ],
  objects: ['maxResults', 'owner', 'status', 'trfunction'],
  metadata: [
    'maxResults',
    'objFunc',
    'pgmid',
    'type',
    'alsoTransports',
    'owner',
    'status',
    'trfunction',
  ],
};

function validateTransportActionInput<Schema extends z.ZodType>(
  action: SapTransportAction,
  schema: Schema,
  args: unknown,
) {
  return validateFacadeActionInput({
    toolName: 'sap_transport',
    action,
    schema,
    args,
    irrelevantFields: TRANSPORT_ACTION_IRRELEVANT_FIELDS[action],
  });
}

async function executeTransportAction(
  ctx: ToolContext,
  args: Record<string, unknown> & { action: SapTransportAction },
  extra: ToolExtra,
): Promise<TextToolResult> {
  switch (args.action) {
    case 'list': {
      const validated = validateTransportActionInput(
        'list',
        TRANSPORT_ACTION_INPUT_SCHEMAS.list,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeTransportList(
        ctx,
        {
          ...facadeConnectionArgs(args),
          ...(validated.input.maxResults !== undefined
            ? { maxResults: validated.input.maxResults }
            : {}),
        },
        extra,
      );
    }
    case 'inspect': {
      const validated = validateTransportActionInput(
        'inspect',
        TRANSPORT_ACTION_INPUT_SCHEMAS.inspect,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeTransportInspect(
        ctx,
        {
          ...facadeConnectionArgs(args),
          transport: validated.input.transport,
        },
        extra,
      );
    }
    case 'objects': {
      const validated = validateTransportActionInput(
        'objects',
        TRANSPORT_ACTION_INPUT_SCHEMAS.objects,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeTransportObjects(
        ctx,
        {
          ...facadeConnectionArgs(args),
          transport: validated.input.transport,
          ...(validated.input.objFunc !== undefined
            ? { objFunc: validated.input.objFunc }
            : {}),
          ...(validated.input.pgmid !== undefined
            ? { pgmid: validated.input.pgmid }
            : {}),
          ...(validated.input.type !== undefined
            ? { type: validated.input.type }
            : {}),
          ...(validated.input.alsoTransports !== undefined
            ? { alsoTransports: validated.input.alsoTransports }
            : {}),
        },
        extra,
      );
    }
    case 'metadata': {
      const validated = validateTransportActionInput(
        'metadata',
        TRANSPORT_ACTION_INPUT_SCHEMAS.metadata,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeTransportMetadata(
        ctx,
        {
          ...facadeConnectionArgs(args),
          transport: validated.input.transport,
        },
        extra,
      );
    }
    default:
      return errorResult(
        `Unknown sap_transport action: ${String(args.action)}`,
      );
  }
}

export function registerSapTransportTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'sap_transport',
    'EXPERIMENTAL partial read-only transport facade: list transports, inspect one transport, list filtered transport objects, or read typed transport metadata through one explicit transport action. Only list, inspect, objects, and metadata are implemented in this slice; composite inspection, search filters, create/update/release/delete, and task management are not facade actions.',
    {
      ...sessionOrConnectionShape,
      action: z
        .enum(SAP_TRANSPORT_ACTIONS)
        .describe(
          'Transport action to execute. This partial read-only facade implements list, inspect, objects, and metadata only.',
        ),
      maxResults: z
        .number()
        .optional()
        .describe('Maximum number of list results (default: 50)'),
      transport: z
        .string()
        .optional()
        .describe(
          'Transport request or task number required by inspect, objects, and metadata; rejected for list',
        ),
      objFunc: z
        .string()
        .optional()
        .describe(
          "Object function filter for objects (comma-separated). 'D' = deletions only, '*' = any non-empty.",
        ),
      pgmid: z
        .string()
        .optional()
        .describe(
          "Program ID filter for objects (comma-separated, e.g. 'R3TR' or 'R3TR,LIMU'). '*' = any non-empty value; omit the filter to include objects with no program ID.",
        ),
      type: z
        .string()
        .optional()
        .describe(
          "Object type filter for objects (comma-separated, e.g. 'CLAS,TABL'). '*' = any non-empty value; omit the filter to include objects with no type.",
        ),
      alsoTransports: z
        .array(z.string())
        .optional()
        .describe(
          'Additional transport numbers for objects merging (deduplicated by pgmid/type/name)',
        ),
      owner: z
        .string()
        .optional()
        .describe(
          'Projection-only transport owner filter; rejected by every implemented action in this slice',
        ),
      status: z
        .string()
        .optional()
        .describe(
          'Projection-only transport status filter; rejected by every implemented action in this slice',
        ),
      trfunction: z
        .string()
        .optional()
        .describe(
          'Projection-only transport function filter; rejected by every implemented action in this slice',
        ),
      objectUri: z.never().optional(),
      objectUris: z.never().optional(),
      transportUri: z.never().optional(),
    },
    async (args, extra) =>
      executeTransportAction(
        ctx,
        args as Record<string, unknown> & { action: SapTransportAction },
        extra ?? {},
      ),
  );
}
