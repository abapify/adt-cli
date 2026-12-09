/**
 * Tool: sap_write – opt-in partial source-write facade.
 *
 * This slice intentionally covers full-source update, method-scoped source
 * edit, and two-phase local checkin backed by the fine-grained operation
 * helpers. Source writing and checkin apply mutate SAP repository state and
 * remain write-gated.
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
  executeSourceWrite,
  type SourceWriteOperationInput,
} from './source-write-operations';
import { executeCheckinOperation } from './checkin-operations';
import {
  facadeConnectionArgs,
  validateFacadeActionInput,
} from './facade-validation';

export const SAP_WRITE_ACTIONS = [
  'update_source',
  'edit_method',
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

const WRITE_ACTION_INPUT_SCHEMAS = {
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

const WRITE_ACTION_IRRELEVANT_FIELDS: Record<
  SapWriteAction,
  readonly string[]
> = {
  update_source: ['methodName', 'objectUri', 'objectUris'],
  edit_method: ['objectUri', 'objectUris'],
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

async function executeWriteAction(
  ctx: ToolContext,
  args: Record<string, unknown> & { action: SapWriteAction },
  extra: ToolExtra,
): Promise<TextToolResult> {
  switch (args.action) {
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
      'Write action to execute. This partial facade implements update_source, edit_method, checkin_dry_run, and checkin_apply only.',
    ),
  objectName: z
    .string()
    .optional()
    .describe('ABAP object name for both source-write actions'),
  objectType: z
    .string()
    .optional()
    .describe(
      'Optional object type hint for URI resolution (e.g. PROG, CLAS, INTF)',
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
      'Complete replacement source for update_source, or replacement method body for edit_method',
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
        'EXPERIMENTAL partial write facade: update complete object source, replace one method implementation, or run a two-phase local checkin through explicit write actions. Only update_source, edit_method, checkin_dry_run, and checkin_apply are implemented in this slice. Source writing and checkin apply mutate SAP repository state, use SAP locks/transports/activation, and require explicit write policy enablement.',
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
