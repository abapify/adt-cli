/**
 * Tool: sap_quality – opt-in partial quality facade.
 *
 * This slice intentionally covers SAP syntax check, local lint, and the exact
 * shared AUnit unit_tests operation. ATC, fixing, and rule-listing remain
 * outside the facade because they are either projection-only safe-execute work
 * for a later slice or behavior deliberately not compressed into this slice.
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
import { executeUnitTestsOperation } from './unit-test-operations';
import {
  facadeConnectionArgs,
  validateFacadeActionInput,
} from './facade-validation';

export const SAP_QUALITY_ACTIONS = [
  'syntax_check',
  'lint',
  'unit_tests',
] as const;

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
  unit_tests: z.looseObject({
    objectName: z.string().min(1),
    objectType: z.string().optional(),
    withCoverage: z.boolean().optional(),
    coverage: z.boolean().optional(),
    coverageFormat: z.enum(['jacoco', 'sonar-generic']).default('jacoco'),
  }),
} as const;

const QUALITY_ACTION_IRRELEVANT_FIELDS: Record<
  SapQualityAction,
  readonly string[]
> = {
  syntax_check: [
    'source',
    'lintPreset',
    'ruleOverrides',
    'withCoverage',
    'coverage',
    'coverageFormat',
    'objectUri',
    'objectUris',
  ],
  lint: [
    'objectType',
    'version',
    'withCoverage',
    'coverage',
    'coverageFormat',
    'objectUri',
    'objectUris',
  ],
  unit_tests: [
    'source',
    'version',
    'lintPreset',
    'ruleOverrides',
    'objectUri',
    'objectUris',
  ],
};

function validateQualityActionInput<Schema extends z.ZodType>(
  action: SapQualityAction,
  schema: Schema,
  args: unknown,
) {
  return validateFacadeActionInput({
    toolName: 'sap_quality',
    action,
    schema,
    args,
    irrelevantFields: QUALITY_ACTION_IRRELEVANT_FIELDS[action],
  });
}

type QualityActionArgs = Record<string, unknown> & {
  action: SapQualityAction;
};

type QualityActionHandler = (
  ctx: ToolContext,
  args: QualityActionArgs,
  extra: ToolExtra,
) => Promise<TextToolResult> | TextToolResult;

async function executeQualitySyntaxCheck(
  ctx: ToolContext,
  args: QualityActionArgs,
  extra: ToolExtra,
): Promise<TextToolResult> {
  const validated = validateQualityActionInput(
    'syntax_check',
    QUALITY_ACTION_INPUT_SCHEMAS.syntax_check,
    args,
  );
  if (!validated.ok) return validated.result;
  return executeSyntaxCheck(
    ctx,
    {
      ...facadeConnectionArgs(args),
      objectName: validated.input.objectName,
      ...(validated.input.objectType
        ? { objectType: validated.input.objectType }
        : {}),
      ...(validated.input.version ? { version: validated.input.version } : {}),
    },
    extra,
  );
}

function executeQualityLint(args: QualityActionArgs): TextToolResult {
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

async function executeQualityUnitTests(
  ctx: ToolContext,
  args: QualityActionArgs,
  extra: ToolExtra,
): Promise<TextToolResult> {
  const validated = validateQualityActionInput(
    'unit_tests',
    QUALITY_ACTION_INPUT_SCHEMAS.unit_tests,
    args,
  );
  if (!validated.ok) return validated.result;
  return executeUnitTestsOperation(
    ctx,
    {
      ...facadeConnectionArgs(args),
      objectName: validated.input.objectName,
      ...(validated.input.objectType
        ? { objectType: validated.input.objectType }
        : {}),
      ...(validated.input.withCoverage !== undefined
        ? { withCoverage: validated.input.withCoverage }
        : {}),
      ...(validated.input.coverage !== undefined
        ? { coverage: validated.input.coverage }
        : {}),
      ...(validated.input.coverageFormat
        ? { coverageFormat: validated.input.coverageFormat }
        : {}),
    },
    extra,
  );
}

const QUALITY_ACTION_HANDLERS: Partial<
  Record<SapQualityAction, QualityActionHandler>
> = {
  syntax_check: executeQualitySyntaxCheck,
  lint: (_ctx, args) => executeQualityLint(args),
  unit_tests: executeQualityUnitTests,
};

async function executeQualityAction(
  ctx: ToolContext,
  args: QualityActionArgs,
  extra: ToolExtra,
): Promise<TextToolResult> {
  const handler = QUALITY_ACTION_HANDLERS[args.action];
  if (!handler) {
    return errorResult(`Unknown sap_quality action: ${String(args.action)}`);
  }
  return handler(ctx, args, extra);
}

export function registerSapQualityTool(
  server: McpServer,
  ctx: ToolContext,
): void {
  server.tool(
    'sap_quality',
    'EXPERIMENTAL partial quality facade: run SAP syntax check, local ABAP lint, or ABAP Unit tests through one explicit quality action. Only syntax_check, lint, and unit_tests are implemented in this slice; ATC, fixing, and rule listing are not facade actions.',
    {
      ...sessionOrConnectionShape,
      action: z
        .enum(SAP_QUALITY_ACTIONS)
        .describe(
          'Quality action to execute. This partial facade implements syntax_check, lint, and unit_tests only.',
        ),
      objectName: z
        .string()
        .optional()
        .describe(
          'ABAP object name for syntax_check/unit_tests; optional filename context for lint',
        ),
      objectType: z
        .string()
        .optional()
        .describe(
          'Optional object type hint for syntax_check/unit_tests URI resolution acceleration (e.g. CLAS, PROG)',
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
      withCoverage: z
        .boolean()
        .optional()
        .describe('Whether unit_tests collects code coverage data'),
      coverage: z
        .boolean()
        .optional()
        .describe(
          'Alias for withCoverage. If true, unit_tests requests coverage report XML; when SAP returns no measurement link, coverage.xml is empty and the result includes a warning instead of report XML.',
        ),
      coverageFormat: z
        .enum(['jacoco', 'sonar-generic'])
        .optional()
        .describe('Coverage report format when unit_tests coverage is enabled'),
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
