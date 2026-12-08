/**
 * Tool: sap_quality – opt-in partial quality facade.
 *
 * This slice intentionally covers only SAP syntax check and local lint. ATC,
 * AUnit, fixing, and rule-listing remain outside the facade because they are
 * either safe-execute operations needing dedicated grant design or behavior
 * deliberately not compressed into this slice.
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
import { executeLintOperation, executeSyntaxCheck } from './quality-operations';
import type { LegacyConnectionArgs } from './session-helpers';

export const SAP_QUALITY_ACTIONS = ['syntax_check', 'lint'] as const;

export type SapQualityAction = (typeof SAP_QUALITY_ACTIONS)[number];

const QUALITY_ACTION_INPUT_SCHEMAS = {
  syntax_check: z.looseObject({
    objectName: z.string(),
    objectType: z.string().optional(),
    version: z.enum(['active', 'inactive', 'new']).optional(),
  }),
  lint: z.looseObject({
    source: z.string(),
    objectName: z.string().optional(),
    lintPreset: z.enum(['btp', 'onpremise']).optional(),
    ruleOverrides: z.record(z.string(), z.unknown()).optional(),
  }),
} as const;

function connectionArgs(args: Record<string, unknown>): LegacyConnectionArgs {
  return {
    ...(typeof args.destination === 'string'
      ? { destination: args.destination }
      : {}),
    ...(typeof args.baseUrl === 'string' ? { baseUrl: args.baseUrl } : {}),
    ...(typeof args.client === 'string' ? { client: args.client } : {}),
    ...(typeof args.username === 'string' ? { username: args.username } : {}),
    ...(typeof args.password === 'string' ? { password: args.password } : {}),
    ...(typeof args.systemId === 'string' ? { systemId: args.systemId } : {}),
  };
}

function validationErrorResult(
  action: string,
  issues: readonly z.core.$ZodIssue[],
): TextToolResult {
  const details = issues
    .map((issue) => {
      const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
      return `${path}${issue.message}`;
    })
    .join('; ');
  return errorResult(
    `Invalid sap_quality input for action '${action}': ${details || 'input validation failed'}`,
  );
}

function validateQualityActionInput<Schema extends z.ZodType>(
  action: SapQualityAction,
  schema: Schema,
  args: unknown,
):
  | { ok: true; input: z.output<Schema> }
  | { ok: false; result: TextToolResult } {
  const parsed = schema.safeParse(args);
  if (!parsed.success) {
    return {
      ok: false,
      result: validationErrorResult(action, parsed.error.issues),
    };
  }
  return { ok: true, input: parsed.data };
}

async function executeQualityAction(
  ctx: ToolContext,
  args: Record<string, unknown> & { action: SapQualityAction },
  extra: ToolExtra,
): Promise<TextToolResult> {
  switch (args.action) {
    case 'syntax_check': {
      const validated = validateQualityActionInput(
        'syntax_check',
        QUALITY_ACTION_INPUT_SCHEMAS.syntax_check,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeSyntaxCheck(
        ctx,
        {
          ...connectionArgs(args),
          objectName: validated.input.objectName,
          ...(validated.input.objectType
            ? { objectType: validated.input.objectType }
            : {}),
          ...(validated.input.version
            ? { version: validated.input.version }
            : {}),
        },
        extra,
      );
    }
    case 'lint': {
      const validated = validateQualityActionInput(
        'lint',
        QUALITY_ACTION_INPUT_SCHEMAS.lint,
        args,
      );
      if (!validated.ok) return validated.result;
      return executeLintOperation({
        action: 'lint',
        source: validated.input.source,
        ...(validated.input.objectName
          ? { objectName: validated.input.objectName }
          : {}),
        ...(validated.input.lintPreset
          ? { lintPreset: validated.input.lintPreset }
          : {}),
        ...(validated.input.ruleOverrides
          ? { ruleOverrides: validated.input.ruleOverrides }
          : {}),
      });
    }
    default:
      return errorResult(`Unknown sap_quality action: ${String(args.action)}`);
  }
}

export function registerSapQualityTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'sap_quality',
    'EXPERIMENTAL partial quality facade: run SAP syntax check or local ABAP lint through one explicit quality action. Only syntax_check and lint are implemented in this slice; ATC, AUnit, fixing, and rule listing are not facade actions.',
    {
      ...sessionOrConnectionShape,
      action: z
        .enum(SAP_QUALITY_ACTIONS)
        .describe(
          'Quality action to execute. This partial facade implements syntax_check and lint only.',
        ),
      objectName: z
        .string()
        .optional()
        .describe(
          'ABAP object name for syntax_check; optional filename context for lint',
        ),
      objectType: z
        .string()
        .optional()
        .describe(
          'Optional object type hint for syntax_check URI resolution acceleration (e.g. CLAS, PROG)',
        ),
      version: z
        .enum(['active', 'inactive', 'new'])
        .optional()
        .describe('Syntax-check version (default: active)'),
      source: z
        .string()
        .optional()
        .describe('ABAP source code for the local lint action'),
      lintPreset: z
        .enum(['btp', 'onpremise'])
        .optional()
        .describe('Local lint preset to apply (defaults to onpremise)'),
      ruleOverrides: z
        .record(z.string(), z.unknown())
        .optional()
        .describe('Optional per-rule override config passed to abaplint'),
      objectUri: z.never().optional(),
      objectUris: z.never().optional(),
    },
    async (args, extra) =>
      executeQualityAction(
        ctx,
        args as Record<string, unknown> & { action: SapQualityAction },
        extra ?? {},
      ),
  );
}
