/**
 * Tool: sap_quality – canonical quality facade.
 *
 * This facade intentionally covers SAP syntax check, the local lint,
 * lint-and-fix, and rule-listing operations, the exact shared AUnit
 * unit_tests operation, and the exact shared ATC atc_run operation.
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
import { atcScopeSchema, executeAtcRunOperation } from './atc-operations';
import {
  facadeConnectionArgs,
  validateFacadeActionInput,
} from './facade-validation';

export const SAP_QUALITY_ACTIONS = [
  'syntax_check',
  'lint',
  'unit_tests',
  'atc_run',
  'lint_and_fix',
  'list_rules',
] as const;

export type SapQualityAction = (typeof SAP_QUALITY_ACTIONS)[number];

const lintSourceActionInputSchema = z.looseObject({
  source: z.string(),
  objectName: z.string().optional(),
  lintPreset: z.enum(['btp', 'onpremise']).optional(),
  ruleOverrides: z.record(z.string(), z.unknown()).optional(),
});

const QUALITY_ACTION_INPUT_SCHEMAS = {
  syntax_check: z.looseObject({
    objectName: z.string(),
    objectType: z.string().optional(),
    version: z.enum(['active', 'inactive', 'new']).optional(),
  }),
  lint: lintSourceActionInputSchema,
  lint_and_fix: lintSourceActionInputSchema,
  list_rules: z.looseObject({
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
  atc_run: z.looseObject({
    scope: atcScopeSchema,
    variant: z.string().trim().min(1).max(256).optional(),
  }),
} as const;

const QUALITY_LOCAL_LINT_IRRELEVANT_FIELDS = [
  'objectType',
  'version',
  'withCoverage',
  'coverage',
  'coverageFormat',
  'scope',
  'variant',
  'objectUri',
  'objectUris',
] as const;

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
    'scope',
    'variant',
    'objectUri',
    'objectUris',
  ],
  lint: QUALITY_LOCAL_LINT_IRRELEVANT_FIELDS,
  lint_and_fix: QUALITY_LOCAL_LINT_IRRELEVANT_FIELDS,
  list_rules: ['source', ...QUALITY_LOCAL_LINT_IRRELEVANT_FIELDS],
  unit_tests: [
    'source',
    'version',
    'lintPreset',
    'ruleOverrides',
    'scope',
    'variant',
    'objectUri',
    'objectUris',
  ],
  atc_run: [
    'objectName',
    'objectType',
    'version',
    'source',
    'lintPreset',
    'ruleOverrides',
    'withCoverage',
    'coverage',
    'coverageFormat',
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

function lintOperationOptions(input: {
  objectName?: string;
  lintPreset?: 'btp' | 'onpremise';
  ruleOverrides?: Record<string, unknown>;
}): Omit<Parameters<typeof executeLintOperation>[0], 'action' | 'source'> {
  return {
    ...(input.objectName ? { objectName: input.objectName } : {}),
    ...(input.lintPreset ? { lintPreset: input.lintPreset } : {}),
    ...(input.ruleOverrides ? { ruleOverrides: input.ruleOverrides } : {}),
  };
}

type LocalLintQualityAction = 'lint' | 'lint_and_fix' | 'list_rules';

function localLintInputSchema(action: LocalLintQualityAction) {
  switch (action) {
    case 'lint':
      return QUALITY_ACTION_INPUT_SCHEMAS.lint;
    case 'lint_and_fix':
      return QUALITY_ACTION_INPUT_SCHEMAS.lint_and_fix;
    case 'list_rules':
      return QUALITY_ACTION_INPUT_SCHEMAS.list_rules;
  }
}

function executeQualityLocalLint(
  action: LocalLintQualityAction,
  args: QualityActionArgs,
): TextToolResult {
  const validated = validateQualityActionInput(
    action,
    localLintInputSchema(action),
    args,
  );
  if (!validated.ok) return validated.result;
  const options = lintOperationOptions(validated.input);
  if (action === 'list_rules') {
    return executeLintOperation({ action, ...options });
  }
  const source = validated.input.source;
  if (typeof source !== 'string') {
    return errorResult(`sap_quality/${action} requires source`);
  }
  return executeLintOperation({
    action,
    source,
    ...options,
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

async function executeQualityAtcRun(
  ctx: ToolContext,
  args: QualityActionArgs,
  extra: ToolExtra,
): Promise<TextToolResult> {
  const validated = validateQualityActionInput(
    'atc_run',
    QUALITY_ACTION_INPUT_SCHEMAS.atc_run,
    args,
  );
  if (!validated.ok) return validated.result;
  return executeAtcRunOperation(
    ctx,
    {
      ...facadeConnectionArgs(args),
      scope: validated.input.scope,
      ...(validated.input.variant ? { variant: validated.input.variant } : {}),
    },
    extra,
  );
}

export async function executeQualityAction(
  ctx: ToolContext,
  args: QualityActionArgs,
  extra: ToolExtra,
): Promise<TextToolResult> {
  switch (args.action) {
    case 'syntax_check':
      return executeQualitySyntaxCheck(ctx, args, extra);
    case 'lint':
      return executeQualityLocalLint('lint', args);
    case 'unit_tests':
      return executeQualityUnitTests(ctx, args, extra);
    case 'atc_run':
      return executeQualityAtcRun(ctx, args, extra);
    case 'lint_and_fix':
      return executeQualityLocalLint('lint_and_fix', args);
    case 'list_rules':
      return executeQualityLocalLint('list_rules', args);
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
    'Canonical quality facade: run SAP syntax check, local ABAP lint, lint fixing, rule listing, ABAP Unit tests, or ATC checks through one explicit quality action. Exactly the actions listed in the action enum are implemented; lint, lint_and_fix, and list_rules are local-only and never perform SAP I/O, while unit_tests and atc_run are safe-execute external-execution actions.',
    {
      ...sessionOrConnectionShape,
      action: z
        .enum(SAP_QUALITY_ACTIONS)
        .describe(
          'Quality action to execute. Exactly syntax_check, lint, unit_tests, atc_run, lint_and_fix, and list_rules are implemented.',
        ),
      objectName: z
        .string()
        .optional()
        .describe(
          'ABAP object name for syntax_check/unit_tests; optional filename context for local lint actions',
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
        .describe('ABAP source code for the local lint or lint_and_fix action'),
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
      scope: atcScopeSchema
        .optional()
        .describe('Canonical ATC target scope for atc_run; never an ADT URI'),
      variant: z
        .string()
        .trim()
        .min(1)
        .max(256)
        .optional()
        .describe('Optional ATC check variant for atc_run'),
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
