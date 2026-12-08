/**
 * Tool: sap_transport – opt-in partial read-only transport facade.
 *
 * This slice intentionally covers read-only current-transport composition,
 * list/inspection behavior, object reads, and typed metadata. Transport
 * mutation, task management, and general filtered search remain outside this
 * facade slice.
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
  executeTransportInspectCurrent,
  executeTransportList,
  executeTransportMetadata,
  executeTransportObjects,
} from './transport-operations';
import {
  facadeConnectionArgs,
  validateFacadeActionInput,
} from './facade-validation';
import {
  CTS_INSPECT_CURRENT_OWNER_PATTERN,
  CTS_INSPECT_CURRENT_STATUS_PATTERN,
  CTS_INSPECT_CURRENT_TRFUNCTION_PATTERN,
  isValidCtsInspectCurrentOwnerToken,
} from '@abapify/adt-services';

export const SAP_TRANSPORT_ACTIONS = [
  'inspect_current',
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

const inspectCurrentOwner = z
  .string()
  .regex(
    CTS_INSPECT_CURRENT_OWNER_PATTERN,
    'must be a SAP user name or explicit wildcard',
  )
  .refine(
    isValidCtsInspectCurrentOwnerToken,
    'must use single dots only between owner name segments',
  );

const TRANSPORT_ACTION_INPUT_SCHEMAS = {
  inspect_current: z.looseObject({
    owner: z.union([z.literal('*'), inspectCurrentOwner]).optional(),
    trfunction: z
      .string()
      .regex(
        CTS_INSPECT_CURRENT_TRFUNCTION_PATTERN,
        'must be one transport function code or explicit wildcard',
      )
      .optional(),
    status: z
      .string()
      .regex(
        CTS_INSPECT_CURRENT_STATUS_PATTERN,
        'must be one transport status code or explicit wildcard',
      )
      .optional(),
  }),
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
  inspect_current: [
    'transport',
    'maxResults',
    'objFunc',
    'pgmid',
    'type',
    'alsoTransports',
  ],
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

function definedInput<Input extends object>(input: Input): Partial<Input> {
  return Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined),
  ) as Partial<Input>;
}

async function executeTransportAction(
  ctx: ToolContext,
  args: Record<string, unknown> & { action: SapTransportAction },
  extra: ToolExtra,
): Promise<TextToolResult> {
  switch (args.action) {
    case 'inspect_current': {
      const validated = validateTransportActionInput(
        'inspect_current',
        TRANSPORT_ACTION_INPUT_SCHEMAS.inspect_current,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeTransportInspectCurrent(
        ctx,
        {
          ...facadeConnectionArgs(args),
          ...definedInput(validated.input),
        },
        extra,
      );
    }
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
          ...definedInput(validated.input),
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
          ...definedInput(validated.input),
          transport: validated.input.transport,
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
    "EXPERIMENTAL partial read-only transport facade: inspect the current user's first matching transport as one composite, list transports, inspect one transport, list filtered transport objects, or read typed transport metadata through one explicit transport action. General search filters, create/update/release/delete, and task management are not facade actions.",
    {
      ...sessionOrConnectionShape,
      action: z
        .enum(SAP_TRANSPORT_ACTIONS)
        .describe(
          'Transport action to execute. This partial read-only facade implements inspect_current, list, inspect, objects, and metadata only.',
        ),
      maxResults: z
        .number()
        .optional()
        .describe('Maximum number of list results (default: 50)'),
      transport: z
        .string()
        .optional()
        .describe(
          'Transport request or task number required by inspect, objects, and metadata; rejected for inspect_current and list',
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
          'Transport owner filter for inspect_current only; omitted means the typed current SAP user, explicit * means any owner. Rejected by other actions.',
        ),
      status: z
        .string()
        .optional()
        .describe(
          'Transport status filter for inspect_current only (default D/modifiable). Rejected by other actions.',
        ),
      trfunction: z
        .string()
        .optional()
        .describe(
          'Transport function filter for inspect_current only (default K/workbench). Rejected by other actions.',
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
