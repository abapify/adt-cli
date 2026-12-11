/**
 * Tool: sap_transport – canonical transport facade.
 *
 * This facade intentionally covers read-only current-transport composition,
 * list/inspection behavior, object reads, typed metadata, exactly one
 * write-gated task-creation mutation, exactly one write-gated composite
 * request-with-initial-task creation mutation, exactly one write-gated
 * release mutation, exactly one write-gated reassignment mutation, exactly
 * one write-gated metadata update mutation, and exactly one write-gated
 * destructive delete mutation. General filtered search, broader task
 * management, and other transport mutations remain outside this facade.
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
  executeTransportCreateRequestWithTask,
  executeTransportCreateTask,
  executeTransportDelete,
  executeTransportInspect,
  executeTransportInspectCurrent,
  executeTransportList,
  executeTransportMetadata,
  executeTransportObjects,
  executeTransportReassign,
  executeTransportRelease,
  executeTransportUpdate,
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
  'create_task',
  'create_request_with_task',
  'release',
  'reassign',
  'update',
  'delete',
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

const createTaskOwner = z
  .string()
  .regex(CTS_INSPECT_CURRENT_OWNER_PATTERN, 'must be a SAP user name')
  .refine(
    isValidCtsInspectCurrentOwnerToken,
    'must use single dots only between owner name segments',
  );

const updateField = z
  .string()
  .refine(
    (value) => value.length > 0 && value.trim() === value,
    'must not be blank or whitespace-padded',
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
  create_task: z.looseObject({
    transport: requiredTransport,
    owner: createTaskOwner,
  }),
  create_request_with_task: z.looseObject({
    description: z
      .string()
      .refine(
        (value) => value.length > 0 && value.trim() === value,
        'must not be blank or whitespace-padded',
      ),
    type: z.enum(['K', 'W']).optional(),
    target: z
      .string()
      .refine((value) => value.trim().length > 0, 'must not be blank')
      .optional(),
    project: z
      .string()
      .refine((value) => value.trim().length > 0, 'must not be blank')
      .optional(),
    owner: createTaskOwner.optional(),
  }),
  release: z.looseObject({
    transport: requiredTransport,
    releaseAll: z.boolean().optional(),
  }),
  reassign: z.looseObject({
    transport: requiredTransport,
    newOwner: createTaskOwner,
    recursive: z.boolean().optional(),
  }),
  update: z
    .looseObject({
      transport: requiredTransport,
      description: updateField.optional(),
      target: updateField.optional(),
      project: updateField.optional(),
    })
    .refine(
      (input) =>
        input.description !== undefined ||
        input.target !== undefined ||
        input.project !== undefined,
      'requires at least one of description, target, or project',
    ),
  delete: z.looseObject({
    transport: requiredTransport,
  }),
} as const;

const TRANSPORT_RAW_URI_FIELDS = [
  'objectUri',
  'objectUris',
  'transportUri',
] as const;

const TRANSPORT_CREATE_FIELDS = ['description', 'target', 'project'] as const;

const TRANSPORT_CREATE_TASK_IRRELEVANT_FIELDS = [
  'maxResults',
  'objFunc',
  'pgmid',
  'type',
  'alsoTransports',
  'status',
  'trfunction',
  'user',
  ...TRANSPORT_CREATE_FIELDS,
  'transportNumber',
  'newOwner',
  'releaseAll',
  'recursive',
] as const;

const TRANSPORT_CREATE_REQUEST_IRRELEVANT_FIELDS = [
  'transport',
  'maxResults',
  'objFunc',
  'pgmid',
  'alsoTransports',
  'status',
  'trfunction',
  'user',
  'transportNumber',
  'newOwner',
  'releaseAll',
  'recursive',
] as const;

const TRANSPORT_RELEASE_IRRELEVANT_FIELDS = [
  'maxResults',
  'objFunc',
  'pgmid',
  'type',
  'alsoTransports',
  'owner',
  'status',
  'trfunction',
  'user',
  ...TRANSPORT_CREATE_FIELDS,
  'transportNumber',
  'newOwner',
  'recursive',
] as const;

const TRANSPORT_REASSIGN_IRRELEVANT_FIELDS = [
  'maxResults',
  'objFunc',
  'pgmid',
  'type',
  'alsoTransports',
  'owner',
  'status',
  'trfunction',
  'user',
  ...TRANSPORT_CREATE_FIELDS,
  'transportNumber',
  'releaseAll',
] as const;

const TRANSPORT_UPDATE_IRRELEVANT_FIELDS = [
  'maxResults',
  'objFunc',
  'pgmid',
  'type',
  'alsoTransports',
  'owner',
  'status',
  'trfunction',
  'user',
  'transportNumber',
  'newOwner',
  'releaseAll',
  'recursive',
] as const;

const TRANSPORT_DELETE_IRRELEVANT_FIELDS = [
  'maxResults',
  'objFunc',
  'pgmid',
  'type',
  'alsoTransports',
  'owner',
  'status',
  'trfunction',
  'user',
  ...TRANSPORT_CREATE_FIELDS,
  'transportNumber',
  'newOwner',
  'releaseAll',
  'recursive',
] as const;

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
    ...TRANSPORT_CREATE_FIELDS,
    'releaseAll',
    'transportNumber',
    'newOwner',
    'recursive',
    ...TRANSPORT_RAW_URI_FIELDS,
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
    ...TRANSPORT_CREATE_FIELDS,
    'releaseAll',
    'transportNumber',
    'newOwner',
    'recursive',
    ...TRANSPORT_RAW_URI_FIELDS,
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
    ...TRANSPORT_CREATE_FIELDS,
    'releaseAll',
    'transportNumber',
    'newOwner',
    'recursive',
    ...TRANSPORT_RAW_URI_FIELDS,
  ],
  objects: [
    'maxResults',
    'owner',
    'status',
    'trfunction',
    ...TRANSPORT_CREATE_FIELDS,
    'releaseAll',
    'transportNumber',
    'newOwner',
    'recursive',
    ...TRANSPORT_RAW_URI_FIELDS,
  ],
  metadata: [
    'maxResults',
    'objFunc',
    'pgmid',
    'type',
    'alsoTransports',
    'owner',
    'status',
    'trfunction',
    ...TRANSPORT_CREATE_FIELDS,
    'releaseAll',
    'transportNumber',
    'newOwner',
    'recursive',
    ...TRANSPORT_RAW_URI_FIELDS,
  ],
  create_task: [
    ...TRANSPORT_CREATE_TASK_IRRELEVANT_FIELDS,
    ...TRANSPORT_RAW_URI_FIELDS,
  ],
  create_request_with_task: [
    ...TRANSPORT_CREATE_REQUEST_IRRELEVANT_FIELDS,
    ...TRANSPORT_RAW_URI_FIELDS,
  ],
  release: [
    ...TRANSPORT_RELEASE_IRRELEVANT_FIELDS,
    ...TRANSPORT_RAW_URI_FIELDS,
  ],
  reassign: [
    ...TRANSPORT_REASSIGN_IRRELEVANT_FIELDS,
    ...TRANSPORT_RAW_URI_FIELDS,
  ],
  update: [...TRANSPORT_UPDATE_IRRELEVANT_FIELDS, ...TRANSPORT_RAW_URI_FIELDS],
  delete: [...TRANSPORT_DELETE_IRRELEVANT_FIELDS, ...TRANSPORT_RAW_URI_FIELDS],
};

const TRANSPORT_CONNECTION_ALLOWED_FIELDS = [
  'action',
  'destination',
  'baseUrl',
  'client',
  'username',
  'password',
  'systemId',
] as const;

const TRANSPORT_UPDATE_ALLOWED_FIELDS = new Set([
  ...TRANSPORT_CONNECTION_ALLOWED_FIELDS,
  'transport',
  'description',
  'target',
  'project',
]);

const TRANSPORT_DELETE_ALLOWED_FIELDS = new Set([
  ...TRANSPORT_CONNECTION_ALLOWED_FIELDS,
  'transport',
]);

function validateTransportActionInput<Schema extends z.ZodType>(
  action: SapTransportAction,
  schema: Schema,
  args: unknown,
) {
  if (
    (action === 'update' || action === 'delete') &&
    args &&
    typeof args === 'object' &&
    !Array.isArray(args)
  ) {
    const allowedFields =
      action === 'update'
        ? TRANSPORT_UPDATE_ALLOWED_FIELDS
        : TRANSPORT_DELETE_ALLOWED_FIELDS;
    const unknownFields = Object.keys(args).filter(
      (field) => !allowedFields.has(field),
    );
    if (unknownFields.length > 0) {
      return {
        ok: false as const,
        result: errorResult(
          `Invalid sap_transport input for action '${action}': action does not accept ${unknownFields.join(', ')}`,
        ),
      };
    }
  }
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

type TransportActionArgs = Record<string, unknown> & {
  action: SapTransportAction;
};

async function executeValidatedTransportAction<
  Schema extends z.ZodType,
>(options: {
  action: SapTransportAction;
  schema: Schema;
  args: TransportActionArgs;
  execute: (input: z.output<Schema>) => Promise<TextToolResult>;
}): Promise<TextToolResult> {
  const validated = validateTransportActionInput(
    options.action,
    options.schema,
    options.args,
  );
  if (!validated.ok) return validated.result;
  return options.execute(validated.input);
}

export async function executeTransportAction(
  ctx: ToolContext,
  args: TransportActionArgs,
  extra: ToolExtra,
): Promise<TextToolResult> {
  switch (args.action) {
    case 'inspect_current':
      return executeValidatedTransportAction({
        action: 'inspect_current',
        schema: TRANSPORT_ACTION_INPUT_SCHEMAS.inspect_current,
        args,
        execute: (input) =>
          executeTransportInspectCurrent(
            ctx,
            {
              ...facadeConnectionArgs(args),
              ...definedInput(input),
            },
            extra,
          ),
      });
    case 'list':
      return executeValidatedTransportAction({
        action: 'list',
        schema: TRANSPORT_ACTION_INPUT_SCHEMAS.list,
        args,
        execute: (input) =>
          executeTransportList(
            ctx,
            {
              ...facadeConnectionArgs(args),
              ...definedInput(input),
            },
            extra,
          ),
      });
    case 'inspect':
      return executeValidatedTransportAction({
        action: 'inspect',
        schema: TRANSPORT_ACTION_INPUT_SCHEMAS.inspect,
        args,
        execute: (input) =>
          executeTransportInspect(
            ctx,
            {
              ...facadeConnectionArgs(args),
              transport: input.transport,
            },
            extra,
          ),
      });
    case 'objects':
      return executeValidatedTransportAction({
        action: 'objects',
        schema: TRANSPORT_ACTION_INPUT_SCHEMAS.objects,
        args,
        execute: (input) =>
          executeTransportObjects(
            ctx,
            {
              ...facadeConnectionArgs(args),
              ...definedInput(input),
              transport: input.transport,
            },
            extra,
          ),
      });
    case 'metadata':
      return executeValidatedTransportAction({
        action: 'metadata',
        schema: TRANSPORT_ACTION_INPUT_SCHEMAS.metadata,
        args,
        execute: (input) =>
          executeTransportMetadata(
            ctx,
            {
              ...facadeConnectionArgs(args),
              transport: input.transport,
            },
            extra,
          ),
      });
    case 'create_task':
      return executeValidatedTransportAction({
        action: 'create_task',
        schema: TRANSPORT_ACTION_INPUT_SCHEMAS.create_task,
        args,
        execute: (input) =>
          executeTransportCreateTask(
            ctx,
            {
              ...facadeConnectionArgs(args),
              transport: input.transport,
              owner: input.owner,
            },
            extra,
          ),
      });
    case 'create_request_with_task':
      return executeValidatedTransportAction({
        action: 'create_request_with_task',
        schema: TRANSPORT_ACTION_INPUT_SCHEMAS.create_request_with_task,
        args,
        execute: (input) =>
          executeTransportCreateRequestWithTask(
            ctx,
            {
              ...facadeConnectionArgs(args),
              ...definedInput(input),
              description: input.description,
            },
            extra,
          ),
      });
    case 'release':
      return executeValidatedTransportAction({
        action: 'release',
        schema: TRANSPORT_ACTION_INPUT_SCHEMAS.release,
        args,
        execute: (input) =>
          executeTransportRelease(
            ctx,
            {
              ...facadeConnectionArgs(args),
              transport: input.transport,
              releaseAll: input.releaseAll,
            },
            extra,
          ),
      });
    case 'reassign':
      return executeValidatedTransportAction({
        action: 'reassign',
        schema: TRANSPORT_ACTION_INPUT_SCHEMAS.reassign,
        args,
        execute: (input) =>
          executeTransportReassign(
            ctx,
            {
              ...facadeConnectionArgs(args),
              transport: input.transport,
              newOwner: input.newOwner,
              recursive: input.recursive,
            },
            extra,
          ),
      });
    case 'update':
      return executeValidatedTransportAction({
        action: 'update',
        schema: TRANSPORT_ACTION_INPUT_SCHEMAS.update,
        args,
        execute: (input) =>
          executeTransportUpdate(
            ctx,
            {
              ...facadeConnectionArgs(args),
              ...definedInput(input),
              transport: input.transport,
            },
            extra,
          ),
      });
    case 'delete':
      return executeValidatedTransportAction({
        action: 'delete',
        schema: TRANSPORT_ACTION_INPUT_SCHEMAS.delete,
        args,
        execute: (input) =>
          executeTransportDelete(
            ctx,
            {
              ...facadeConnectionArgs(args),
              transport: input.transport,
            },
            extra,
          ),
      });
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
  const inputShape = {
    ...sessionOrConnectionShape,
    action: z
      .enum(SAP_TRANSPORT_ACTIONS)
      .describe(
        'Transport action to execute. Exactly inspect_current, list, inspect, objects, metadata, write-gated create_task, write-gated create_request_with_task, write-gated release, write-gated reassign, write-gated update, and write-gated destructive delete are implemented.',
      ),
    maxResults: z
      .number()
      .optional()
      .describe('Maximum number of list results (default: 50)'),
    transport: z
      .string()
      .optional()
      .describe(
        'Transport request or task number required by inspect, objects, metadata, create_task, release, reassign, update, and delete; rejected for inspect_current, list, and server-generated create_request_with_task',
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
        "For objects, object type filter (comma-separated, e.g. 'CLAS,TABL'); '*' = any non-empty value and omission includes objects with no type. For create_request_with_task, this same facade field is the transport type and accepts only K or W.",
      ),
    alsoTransports: z
      .array(z.string())
      .optional()
      .describe(
        'Additional transport numbers for objects merging (deduplicated by pgmid/type/name)',
      ),
    description: z
      .string()
      .optional()
      .describe(
        'Transport description required by create_request_with_task and optional for update; rejected by other actions.',
      ),
    target: z
      .string()
      .optional()
      .describe(
        'Transport target system optional for create_request_with_task and update; rejected by other actions.',
      ),
    project: z
      .string()
      .optional()
      .describe(
        'CTS project optional for create_request_with_task and update; rejected by other actions.',
      ),
    owner: z
      .string()
      .optional()
      .describe(
        'Transport owner filter for inspect_current, required SAP task owner for create_task, or optional initial task owner for create_request_with_task; inspect_current omission means the typed current SAP user and explicit * means any owner there. Rejected by other actions.',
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
    releaseAll: z
      .boolean()
      .optional()
      .describe(
        'Optional only for release: release all modifiable tasks before the request (default false). Rejected by all other actions.',
      ),
    newOwner: z
      .string()
      .optional()
      .describe(
        'Required only for reassign: SAP username of the new transport owner. Rejected by all other actions.',
      ),
    recursive: z
      .boolean()
      .optional()
      .describe(
        'Optional only for reassign: also reassign all modifiable tasks (default false). Rejected by all other actions.',
      ),
  };
  server.registerTool(
    'sap_transport',
    {
      description:
        "Canonical transport facade: inspect the current user's first matching transport as one composite, list transports, inspect one transport, list filtered transport objects, read typed transport metadata, create and verify one transport task, create one transport request with its initial task, release one transport, reassign one transport, update transport metadata, or delete one transport through one explicit transport action. Exactly the actions listed in the action enum are implemented; general search filters and broader task management are not facade actions. Task creation, composite request creation, release, reassignment, update, and delete mutate SAP transport state and are write-gated; delete is destructive. Composite creation performs no implicit rollback beyond the shared fine-grained behavior.",
      inputSchema: z.strictObject(inputShape),
    },
    async (args, extra) =>
      executeTransportAction(
        ctx,
        args as Record<string, unknown> & { action: SapTransportAction },
        extra ?? {},
      ),
  );
}
