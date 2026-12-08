/**
 * Tool: sap_write – opt-in partial source-write facade.
 *
 * This slice intentionally covers only full-source update and method-scoped
 * source edit backed by the current fine-grained `update_source` tool. Source
 * writing mutates SAP repository state, uses SAP locks/transports, and remains
 * write-gated.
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
import {
  facadeConnectionArgs,
  validateFacadeActionInput,
} from './facade-validation';

export const SAP_WRITE_ACTIONS = ['update_source', 'edit_method'] as const;

export type SapWriteAction = (typeof SAP_WRITE_ACTIONS)[number];

const writeOptionsShape = {
  lintBeforeWrite: z.boolean().optional(),
  lintPreset: z.enum(['btp', 'onpremise']).optional(),
  transport: z.string().optional(),
} as const;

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
} as const;

const WRITE_ACTION_IRRELEVANT_FIELDS: Record<
  SapWriteAction,
  readonly string[]
> = {
  update_source: ['methodName', 'objectUri', 'objectUris'],
  edit_method: ['objectUri', 'objectUris'],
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
    default:
      return errorResult(`Unknown sap_write action: ${String(args.action)}`);
  }
}

export function registerSapWriteTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'sap_write',
    'EXPERIMENTAL partial source-write facade: update complete object source or replace one method implementation through one explicit write action. Only update_source and edit_method are implemented in this slice. Source writing mutates SAP repository state, uses SAP locks/transports, and requires explicit write policy enablement.',
    {
      ...sessionOrConnectionShape,
      action: z
        .enum(SAP_WRITE_ACTIONS)
        .describe(
          'Source-write action to execute. This partial facade implements update_source and edit_method only.',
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
        .describe(
          'Transport request number (required for transportable objects)',
        ),
      objectUri: z.never().optional(),
      objectUris: z.never().optional(),
    },
    async (args, extra) =>
      executeWriteAction(
        ctx,
        args as Record<string, unknown> & { action: SapWriteAction },
        extra ?? {},
      ),
  );
}
