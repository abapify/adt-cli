/**
 * Tool: sap_write – canonical source-write facade.
 *
 * This facade intentionally covers object creation with initial source,
 * full-source update, method-scoped source edit, destructive object
 * deletion, object cloning, and two-phase local checkin backed by the
 * fine-grained operation helpers. Object creation, source writing, object
 * deletion, object cloning, and checkin apply mutate SAP repository state
 * and remain write-gated; deletion additionally requires explicit
 * destructive-delete enablement.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { AdtClient } from '@abapify/adt-client';
import type { ToolContext } from '../types';
import { sessionOrConnectionShape } from './shared-schemas';
import {
  errorResult,
  successResult,
  type TextToolResult,
  type ToolExtra,
} from './read-operations';
import {
  executeSourceWrite,
  executeSourceWriteWithClient,
  type SourceWriteOperationInput,
} from './source-write-operations';
import {
  executeCreateObjectOperation,
  type CreateObjectSuccessPayload,
} from './object-creation-operations';
import { isSourceBackedObjectType } from './object-creation';
import { resolveClient } from './session-helpers';
import { mcpErrorResult } from './utils';
import { executeCheckinOperation } from './checkin-operations';
import { executeDeleteObjectOperation } from './object-deletion-operations';
import {
  executeCloneObjectOperation,
  normalizeCloneObjectType,
  unsupportedCloneTypeError,
} from './clone-object-operations';
import { isCloneObjectType } from '@abapify/adt-services';
import {
  facadeConnectionArgs,
  validateFacadeActionInput,
} from './facade-validation';

export const SAP_WRITE_ACTIONS = [
  'create_object_with_source',
  'update_source',
  'edit_method',
  'delete_object',
  'clone_object',
  'checkin_dry_run',
  'checkin_apply',
] as const;

export type SapWriteAction = (typeof SAP_WRITE_ACTIONS)[number];

const writeOptionsShape = {
  lintBeforeWrite: z.boolean().optional(),
  lintPreset: z.enum(['btp', 'onpremise']).optional(),
  transport: z.string().optional(),
} as const;

const facadeConnectionValidationShape = {
  action: z.enum(SAP_WRITE_ACTIONS),
  destination: z.string().optional(),
  baseUrl: z.string().optional(),
  client: z.string().optional(),
  username: z.string().optional(),
  password: z.string().optional(),
  systemId: z.string().optional(),
} as const;

const nonBlankString = z.string().refine((value) => value.trim().length > 0, {
  message: 'String must not be blank',
});

const nonPaddedNonBlankString = nonBlankString.refine(
  (value) => value.trim() === value,
  { message: 'String must not have leading or trailing whitespace' },
);

const checkinOptionsShape = {
  format: z.string().optional(),
  rootPackage: z.string().optional(),
  transport: z.string().optional(),
  objectTypes: z.array(nonPaddedNonBlankString).optional(),
  activate: z.boolean().optional(),
  unlock: z.boolean().optional(),
  abapLanguageVersion: z.string().optional(),
} as const;

const checkinInputSchema = z.strictObject({
  ...facadeConnectionValidationShape,
  sourceDir: nonBlankString,
  ...checkinOptionsShape,
});

const createObjectWithSourceInputSchema = z.strictObject({
  ...facadeConnectionValidationShape,
  objectName: nonPaddedNonBlankString,
  objectType: nonPaddedNonBlankString.refine(
    (value) => isSourceBackedObjectType(value.toUpperCase()),
    {
      message:
        'objectType must be a source-backed creation type (PROG, INCL, CLAS, INTF, DDLS, DCLS, BDEF, SRVD)',
    },
  ),
  description: z.string(),
  packageName: nonPaddedNonBlankString.optional(),
  transport: nonPaddedNonBlankString.optional(),
  sourceCode: z.string(),
  lintBeforeWrite: z.boolean().optional(),
  lintPreset: z.enum(['btp', 'onpremise']).optional(),
});

const deleteObjectInputSchema = z.strictObject({
  ...facadeConnectionValidationShape,
  objectName: nonPaddedNonBlankString,
  // Destructive object evidence must be explicit: the facade requires an
  // explicit objectType even though fine-grained delete_object accepts an
  // optional type hint. Lowercase input remains accepted because uppercase
  // normalization is adapter behavior in the shared operation.
  objectType: nonPaddedNonBlankString,
  transport: nonPaddedNonBlankString.optional(),
});

const cloneObjectInputSchema = z.strictObject({
  ...facadeConnectionValidationShape,
  sourceObjectName: nonPaddedNonBlankString,
  // Lowercase and qualified aliases remain valid input because uppercase plus
  // runtime-base normalization is adapter behavior. Unsupported base types
  // are checked after shape validation so the facade can return the exact
  // fine-grained compatibility text before client resolution.
  sourceObjectType: nonPaddedNonBlankString,
  targetObjectName: nonPaddedNonBlankString,
  targetDescription: z.string().optional(),
  targetPackage: nonPaddedNonBlankString.optional(),
  transport: nonPaddedNonBlankString.optional(),
});

const WRITE_ACTION_INPUT_SCHEMAS = {
  create_object_with_source: createObjectWithSourceInputSchema,
  delete_object: deleteObjectInputSchema,
  clone_object: cloneObjectInputSchema,
  update_source: z.looseObject({
    objectName: z.string().min(1),
    objectType: z.string().min(1).optional(),
    sourceCode: z.string(),
    ...writeOptionsShape,
  }),
  edit_method: z.looseObject({
    objectName: z.string().min(1),
    objectType: z.string().min(1).optional(),
    methodName: z.string().min(1),
    sourceCode: z.string(),
    ...writeOptionsShape,
  }),
  checkin_dry_run: checkinInputSchema,
  checkin_apply: checkinInputSchema,
} as const;

const WRITE_ACTION_ROUTING_FIELDS = [
  'action',
  'destination',
  'baseUrl',
  'client',
  'username',
  'password',
  'systemId',
] as const;

const SOURCE_WRITE_ACTION_ALLOWED_FIELDS = [
  ...WRITE_ACTION_ROUTING_FIELDS,
  'objectName',
  'objectType',
  'sourceCode',
  'lintBeforeWrite',
  'lintPreset',
  'transport',
] as const;

/**
 * Exact key allowlists for actions whose input schemas intentionally keep
 * the loose fine-grained compatibility shape. Every key outside the
 * action-specific contract — cross-action fields and truly unknown keys
 * alike — is rejected before client resolution. Actions backed by strict
 * object schemas already fail closed on unknown keys during schema parsing
 * and need no allowlist here.
 */
const WRITE_ACTION_ALLOWED_FIELDS: Partial<
  Record<SapWriteAction, readonly string[]>
> = {
  update_source: SOURCE_WRITE_ACTION_ALLOWED_FIELDS,
  edit_method: [...SOURCE_WRITE_ACTION_ALLOWED_FIELDS, 'methodName'],
};

const WRITE_ACTION_IRRELEVANT_FIELDS: Record<
  SapWriteAction,
  readonly string[]
> = {
  create_object_with_source: [
    // Method-scoped edit fields are a different action's input.
    'methodName',
    // Activation intentionally remains a separate explicit facade step.
    'activate',
    // Checkin-only fields do not apply to single-object creation.
    'sourceDir',
    'format',
    'rootPackage',
    'objectTypes',
    'unlock',
    'abapLanguageVersion',
    // The two-phase checkin dry-run flag is never a raw input here.
    'dryRun',
    // Raw object URI escape hatches are rejected on every write action.
    'objectUri',
    'objectUris',
  ],
  // update_source and edit_method are governed by the exact key allowlists
  // in WRITE_ACTION_ALLOWED_FIELDS, which subsume every irrelevant field.
  update_source: [],
  edit_method: [],
  delete_object: [
    // Creation/source-write fields are a different action's input.
    'description',
    'packageName',
    'methodName',
    'sourceCode',
    'lintBeforeWrite',
    'lintPreset',
    // Activation intentionally remains a separate explicit facade step.
    'activate',
    // Checkin-only fields do not apply to single-object deletion.
    'sourceDir',
    'format',
    'rootPackage',
    'objectTypes',
    'unlock',
    'abapLanguageVersion',
    // The two-phase checkin dry-run flag is never a raw input here.
    'dryRun',
    // Raw object URI escape hatches are rejected on every write action.
    'objectUri',
    'objectUris',
  ],
  clone_object: [
    // Generic object/creation/source-write/deletion fields are different
    // actions' input; clone evidence uses the clone-specific fields only.
    'objectName',
    'objectType',
    'packageName',
    'description',
    'sourceCode',
    'lintBeforeWrite',
    'lintPreset',
    // Method-scoped edit fields are a different action's input.
    'methodName',
    // Activation intentionally remains a separate explicit facade step.
    'activate',
    // Checkin-only fields do not apply to single-object cloning.
    'sourceDir',
    'format',
    'rootPackage',
    'objectTypes',
    'unlock',
    'abapLanguageVersion',
    // The two-phase checkin dry-run flag is never a raw input here.
    'dryRun',
    // Other write-control flags are not effective input for clone.
    'releaseAll',
    'recursive',
    // Raw object URI escape hatches are rejected on every write action.
    'objectUri',
    'objectUris',
  ],
  checkin_dry_run: [
    'dryRun',
    'objectName',
    'objectType',
    'methodName',
    'sourceCode',
    'lintBeforeWrite',
    'lintPreset',
    'objectUri',
    'objectUris',
  ],
  checkin_apply: [
    'dryRun',
    'objectName',
    'objectType',
    'methodName',
    'sourceCode',
    'lintBeforeWrite',
    'lintPreset',
    'objectUri',
    'objectUris',
  ],
};

function validateWriteActionInput<Schema extends z.ZodType>(
  action: SapWriteAction,
  schema: Schema,
  args: unknown,
) {
  return validateFacadeActionInput({
    toolName: 'sap_write',
    action,
    schema,
    args,
    irrelevantFields: WRITE_ACTION_IRRELEVANT_FIELDS[action],
    ...(WRITE_ACTION_ALLOWED_FIELDS[action]
      ? { allowedFields: WRITE_ACTION_ALLOWED_FIELDS[action] }
      : {}),
  });
}

function writeOptions(input: {
  lintBeforeWrite?: boolean;
  lintPreset?: 'btp' | 'onpremise';
  transport?: string;
}): Pick<
  SourceWriteOperationInput,
  'lintBeforeWrite' | 'lintPreset' | 'transport'
> {
  return {
    ...(input.lintBeforeWrite !== undefined
      ? { lintBeforeWrite: input.lintBeforeWrite }
      : {}),
    ...(input.lintPreset !== undefined ? { lintPreset: input.lintPreset } : {}),
    ...(input.transport !== undefined ? { transport: input.transport } : {}),
  };
}

function checkinOperationArgs(
  args: Record<string, unknown>,
  input: {
    sourceDir: string;
    format?: string;
    rootPackage?: string;
    transport?: string;
    objectTypes?: string[];
    activate?: boolean;
    unlock?: boolean;
    abapLanguageVersion?: string;
  },
  dryRun: boolean,
) {
  return {
    ...facadeConnectionArgs(args),
    sourceDir: input.sourceDir,
    ...(input.format !== undefined ? { format: input.format } : {}),
    ...(input.rootPackage !== undefined
      ? { rootPackage: input.rootPackage }
      : {}),
    ...(input.transport !== undefined ? { transport: input.transport } : {}),
    ...(input.objectTypes !== undefined
      ? { objectTypes: input.objectTypes }
      : {}),
    dryRun,
    ...(input.activate !== undefined ? { activate: input.activate } : {}),
    ...(input.unlock !== undefined ? { unlock: input.unlock } : {}),
    ...(input.abapLanguageVersion !== undefined
      ? { abapLanguageVersion: input.abapLanguageVersion }
      : {}),
  };
}

async function executeCheckinFacadeAction(
  ctx: ToolContext,
  args: Record<string, unknown>,
  action: 'checkin_dry_run' | 'checkin_apply',
  extra: ToolExtra,
): Promise<TextToolResult> {
  const validated = validateWriteActionInput(
    action,
    WRITE_ACTION_INPUT_SCHEMAS[action],
    args,
  );
  if (!validated.ok) return validated.result;
  return executeCheckinOperation(
    ctx,
    checkinOperationArgs(args, validated.input, action === 'checkin_dry_run'),
    extra,
  );
}

type CreateObjectWithSourceInput = z.output<
  typeof createObjectWithSourceInputSchema
>;

type CreateObjectShellOutcome =
  | { ok: true; payload: CreateObjectSuccessPayload }
  | { ok: false; result: TextToolResult };

function createShellFailureResult(errorText: string): TextToolResult {
  return errorResult(
    `Create object with source failed during object creation (no source write was attempted): ${errorText}`,
  );
}

async function createObjectShell(
  client: AdtClient,
  input: CreateObjectWithSourceInput,
  objectType: string,
  objectName: string,
): Promise<CreateObjectShellOutcome> {
  try {
    const outcome = await executeCreateObjectOperation(client, {
      objectType,
      objectName,
      description: input.description,
      ...(input.packageName !== undefined
        ? { packageName: input.packageName }
        : {}),
      ...(input.transport !== undefined ? { transport: input.transport } : {}),
    });
    if (!outcome.ok) {
      return { ok: false, result: createShellFailureResult(outcome.errorText) };
    }
    return { ok: true, payload: outcome.payload };
  } catch (error) {
    // Creation failed: the source write must not be attempted.
    return {
      ok: false,
      result: createShellFailureResult(
        error instanceof Error ? error.message : String(error),
      ),
    };
  }
}

async function writeInitialSource(
  client: AdtClient,
  input: CreateObjectWithSourceInput,
  objectType: string,
  objectName: string,
): Promise<TextToolResult> {
  try {
    return await executeSourceWriteWithClient(client, {
      objectName,
      objectType,
      sourceCode: input.sourceCode,
      action: 'update',
      ...writeOptions(input),
    });
  } catch (error) {
    return errorResult(
      `Update source failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function firstTextContent(result: TextToolResult): string | undefined {
  const content = result.content[0];
  return content?.type === 'text' ? content.text : undefined;
}

function shellCreatedWriteFailedResult(
  objectName: string,
  objectType: string,
  createPayload: CreateObjectSuccessPayload,
  writeResult: TextToolResult,
): TextToolResult {
  return errorResult(
    JSON.stringify(
      {
        status: 'shell_created_write_failed',
        objectName,
        objectType,
        create: createPayload,
        writeError:
          firstTextContent(writeResult) ?? 'unknown source write error',
        partialOutcome:
          'The object shell was created successfully but the initial source write failed. The shell may already exist in the target system; this composite never rolls back or deletes it. Complete or correct the source with an explicit update_source write.',
      },
      null,
      2,
    ),
  );
}

function parseWritePayload(writeResult: TextToolResult): unknown {
  const writeSuccessText = firstTextContent(writeResult) ?? '';
  try {
    return JSON.parse(writeSuccessText);
  } catch {
    return writeSuccessText;
  }
}

/**
 * Execute the `create_object_with_source` composite as one request-scoped
 * operation: strict validation first, one client resolution, shell creation
 * through the exact shared creation behavior, then the complete initial
 * source write through the exact full-source write behavior on the same
 * client. The composite never activates the object and never rolls back or
 * deletes the shell when the write fails.
 */
async function executeCreateObjectWithSource(
  ctx: ToolContext,
  args: Record<string, unknown>,
  extra: ToolExtra,
): Promise<TextToolResult> {
  const validated = validateWriteActionInput(
    'create_object_with_source',
    WRITE_ACTION_INPUT_SCHEMAS.create_object_with_source,
    args,
  );
  if (!validated.ok) return validated.result;
  const input = validated.input;

  let client: AdtClient;
  try {
    ({ client } = await resolveClient(ctx, facadeConnectionArgs(args), extra));
  } catch (error) {
    return mcpErrorResult(error, 'Create object with source');
  }

  const objectType = input.objectType.toUpperCase();
  const objectName = input.objectName.toUpperCase();
  const createOutcome = await createObjectShell(
    client,
    input,
    objectType,
    objectName,
  );
  if (!createOutcome.ok) return createOutcome.result;

  const writeResult = await writeInitialSource(
    client,
    input,
    objectType,
    objectName,
  );
  if (writeResult.isError) {
    return shellCreatedWriteFailedResult(
      objectName,
      objectType,
      createOutcome.payload,
      writeResult,
    );
  }

  return successResult({
    status: 'created_with_source',
    objectName,
    objectType,
    create: createOutcome.payload,
    write: parseWritePayload(writeResult),
  });
}

/**
 * Execute the `delete_object` facade action as one request-scoped
 * operation: strict validation first, one client resolution, then the exact
 * shared deletion behavior. Success, fallback not-found, and SAP/client
 * failure projections match fine-grained `delete_object` for the same
 * input. The action performs no extra reads, never activates, and has no
 * rollback semantics or confirmation prompts.
 */
async function executeDeleteObjectFacadeAction(
  ctx: ToolContext,
  args: Record<string, unknown>,
  extra: ToolExtra,
): Promise<TextToolResult> {
  const validated = validateWriteActionInput(
    'delete_object',
    WRITE_ACTION_INPUT_SCHEMAS.delete_object,
    args,
  );
  if (!validated.ok) return validated.result;
  const input = validated.input;

  let client: AdtClient;
  try {
    ({ client } = await resolveClient(ctx, facadeConnectionArgs(args), extra));
  } catch (error) {
    return mcpErrorResult(error, 'Delete object');
  }

  try {
    const outcome = await executeDeleteObjectOperation(client, {
      objectName: input.objectName,
      objectType: input.objectType,
      ...(input.transport !== undefined ? { transport: input.transport } : {}),
    });
    if (!outcome.ok) {
      return errorResult(`Object '${outcome.objectName}' not found`);
    }
    return successResult({
      status: 'deleted',
      objectName: outcome.payload.objectName,
      objectType: outcome.payload.objectType,
    });
  } catch (error) {
    return errorResult(
      `Delete object failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * Execute the `clone_object` facade action as one request-scoped operation:
 * strict validation first, one client resolution, then the exact shared
 * clone behavior. The composite performs no activation and never rolls back
 * or deletes the target shell if copying fails. Success and SAP/client
 * failure projections match fine-grained `clone_object` for the same input.
 */
async function executeCloneObjectFacadeAction(
  ctx: ToolContext,
  args: Record<string, unknown>,
  extra: ToolExtra,
): Promise<TextToolResult> {
  const validated = validateWriteActionInput(
    'clone_object',
    WRITE_ACTION_INPUT_SCHEMAS.clone_object,
    args,
  );
  if (!validated.ok) return validated.result;
  const input = validated.input;

  const sourceType = normalizeCloneObjectType(input.sourceObjectType);
  if (!isCloneObjectType(sourceType)) {
    return errorResult(unsupportedCloneTypeError(sourceType));
  }

  let client: AdtClient;
  try {
    ({ client } = await resolveClient(ctx, facadeConnectionArgs(args), extra));
  } catch (error) {
    return errorResult(
      `Clone object failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  try {
    const outcome = await executeCloneObjectOperation(client, {
      sourceObjectName: input.sourceObjectName,
      sourceObjectType: input.sourceObjectType,
      targetObjectName: input.targetObjectName,
      ...(input.targetDescription !== undefined
        ? { targetDescription: input.targetDescription }
        : {}),
      ...(input.targetPackage !== undefined
        ? { targetPackage: input.targetPackage }
        : {}),
      ...(input.transport !== undefined ? { transport: input.transport } : {}),
    });
    if (!outcome.ok) return errorResult(outcome.errorText);
    return successResult(outcome.payload);
  } catch (error) {
    return errorResult(
      `Clone object failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export async function executeWriteAction(
  ctx: ToolContext,
  args: Record<string, unknown> & { action: SapWriteAction },
  extra: ToolExtra,
): Promise<TextToolResult> {
  switch (args.action) {
    case 'create_object_with_source':
      return executeCreateObjectWithSource(ctx, args, extra);
    case 'update_source': {
      const validated = validateWriteActionInput(
        'update_source',
        WRITE_ACTION_INPUT_SCHEMAS.update_source,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeSourceWrite(
        ctx,
        {
          ...facadeConnectionArgs(args),
          objectName: validated.input.objectName,
          ...(validated.input.objectType
            ? { objectType: validated.input.objectType }
            : {}),
          sourceCode: validated.input.sourceCode,
          action: 'update',
          ...writeOptions(validated.input),
        },
        extra,
      );
    }
    case 'edit_method': {
      const validated = validateWriteActionInput(
        'edit_method',
        WRITE_ACTION_INPUT_SCHEMAS.edit_method,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeSourceWrite(
        ctx,
        {
          ...facadeConnectionArgs(args),
          objectName: validated.input.objectName,
          ...(validated.input.objectType
            ? { objectType: validated.input.objectType }
            : {}),
          methodName: validated.input.methodName,
          sourceCode: validated.input.sourceCode,
          action: 'editMethod',
          ...writeOptions(validated.input),
        },
        extra,
      );
    }
    case 'delete_object':
      return executeDeleteObjectFacadeAction(ctx, args, extra);
    case 'clone_object':
      return executeCloneObjectFacadeAction(ctx, args, extra);
    case 'checkin_dry_run':
      return executeCheckinFacadeAction(ctx, args, 'checkin_dry_run', extra);
    case 'checkin_apply':
      return executeCheckinFacadeAction(ctx, args, 'checkin_apply', extra);
    default:
      return errorResult(`Unknown sap_write action: ${String(args.action)}`);
  }
}

const SAP_WRITE_INPUT_SHAPE = {
  ...sessionOrConnectionShape,
  action: z
    .enum(SAP_WRITE_ACTIONS)
    .describe(
      'Write action to execute. Exactly create_object_with_source, update_source, edit_method, delete_object, clone_object, checkin_dry_run, and checkin_apply are implemented.',
    ),
  objectName: z
    .string()
    .optional()
    .describe(
      'ABAP object name for source-write actions, create_object_with_source, and delete_object',
    ),
  description: z
    .string()
    .optional()
    .describe('Short object description required by create_object_with_source'),
  packageName: z
    .string()
    .optional()
    .describe('Optional package assignment for create_object_with_source'),
  objectType: z
    .string()
    .optional()
    .describe(
      'Object type: required source-backed type for create_object_with_source; required explicit destructive evidence for delete_object; optional URI-resolution hint for source-write actions',
    ),
  methodName: z
    .string()
    .optional()
    .describe(
      'Method name required by edit_method; rejected for update_source',
    ),
  sourceCode: z
    .string()
    .optional()
    .describe(
      'Complete initial/replacement source for create_object_with_source or update_source, or replacement method body for edit_method',
    ),
  lintBeforeWrite: z
    .boolean()
    .optional()
    .describe(
      'When true, run local abaplint pre-check and block write on parser/cloud violations',
    ),
  lintPreset: z
    .enum(['btp', 'onpremise'])
    .optional()
    .describe(
      'Lint preset for lintBeforeWrite gate (btp enables cloud_types checking)',
    ),
  transport: z
    .string()
    .optional()
    .describe('Transport request number (required for transportable objects)'),
  sourceDir: z
    .string()
    .optional()
    .describe(
      'Local directory containing serialised files for checkin actions',
    ),
  format: z
    .string()
    .optional()
    .describe("Checkin format id — e.g. 'abapgit' (default) or 'gcts'"),
  rootPackage: z
    .string()
    .optional()
    .describe('Target root SAP package for checkin'),
  objectTypes: z
    .array(z.string())
    .optional()
    .describe('Optional ABAP object type filter for checkin'),
  activate: z
    .boolean()
    .optional()
    .describe('Activate saved objects after checkin apply (default true)'),
  unlock: z
    .boolean()
    .optional()
    .describe(
      'Release objects only when lock handles were previously persisted',
    ),
  abapLanguageVersion: z
    .string()
    .optional()
    .describe("ABAP language version — e.g. '5' for Cloud"),
  sourceObjectName: z
    .string()
    .optional()
    .describe('Source object name required by clone_object'),
  sourceObjectType: z
    .string()
    .optional()
    .describe(
      'Source object type required by clone_object; lowercase and qualified aliases normalize to supported base types PROG, CLAS, or INTF',
    ),
  targetObjectName: z
    .string()
    .optional()
    .describe('Target object name required by clone_object'),
  targetDescription: z
    .string()
    .optional()
    .describe(
      'Optional clone description; empty or missing input uses the exact fine-grained metadata/Copy of fallback',
    ),
  targetPackage: z
    .string()
    .optional()
    .describe('Optional package assignment for clone_object'),
  objectUri: z.never().optional(),
  objectUris: z.never().optional(),
} as const;

export function registerSapWriteTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.registerTool(
    'sap_write',
    {
      description:
        'Canonical write facade: create an object shell with its complete initial source, update complete object source, replace one method implementation, delete an object, clone an object, or run a two-phase local checkin through explicit write actions. Exactly create_object_with_source, update_source, edit_method, delete_object, clone_object, checkin_dry_run, and checkin_apply are implemented; unlisted actions fail closed. Object creation, source writing, object deletion, object cloning, and checkin apply mutate SAP repository state, use SAP locks/transports/activation as applicable, and require explicit write policy enablement; deletion additionally requires explicit destructive-delete enablement. Composite creation and clone actions never activate; checkin_apply preserves the shared activation behavior controlled by activate (default true). Composites add no rollback beyond the shared fine-grained behavior.',
      inputSchema: z.looseObject(SAP_WRITE_INPUT_SHAPE),
    },
    async (args, extra) =>
      executeWriteAction(
        ctx,
        args as Record<string, unknown> & { action: SapWriteAction },
        extra ?? {},
      ),
  );
}
