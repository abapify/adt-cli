/**
 * Shared AUnit operation implementation.
 *
 * Fine-grained `run_unit_tests` and the canonical quality facade are thin
 * adapters over this module so both surfaces preserve one behavior
 * implementation. The signed safe-execute operation identity remains
 * `run_unit_tests` even when invoked through the facade.
 */

import type { ToolContext } from '../types';
import { resolveClient, type LegacyConnectionArgs } from './session-helpers';
import {
  errorResult,
  successResult,
  type TextToolResult,
  type ToolExtra,
} from './read-operations';
import {
  extractSafeExecutePolicy,
  handleSafeExecuteError,
  resolveObjectUri,
  safeExecuteLimitResult,
} from './utils';
import { normalizeUnitTestOptions } from './scope-catalogue';
import {
  normalizeResult,
  resultCounts,
  type AunitResultData,
} from './unit-test-results';
import {
  fetchCoveragePayload,
  type CoveragePayload,
} from './unit-test-coverage';
import type { SafeExecutePolicy } from '../http/invocation';

/**
 * Full run-configuration body type including objectReferences.
 *
 * The auto-generated AunitRunSchema omits `objectReferences` inside `objectSet`
 * because the XSD references it from a separate adtcoreObjectSets schema.  The
 * schema's build() method handles it correctly at runtime.  This interface
 * mirrors the same workaround used in packages/adt-aunit/src/commands/aunit.ts.
 */
interface RunConfigurationBody {
  runConfiguration: {
    external?: { coverage?: { active?: string } };
    options?: {
      uriType?: { value?: string };
      testDeterminationStrategy?: {
        sameProgram?: string;
        assignedTests?: string;
        appendAssignedTestsPreview?: string;
      };
      testRiskLevels?: {
        harmless?: string;
        dangerous?: string;
        critical?: string;
      };
      testDurations?: { short?: string; medium?: string; long?: string };
      withNavigationUri?: { enabled?: string };
    };
    objectSets: {
      objectSet: Array<{
        kind: string;
        objectReferences?: {
          objectReference: Array<{ uri: string }>;
        };
      }>;
    };
  };
}

function buildRunConfiguration(
  targetUris: string[],
  withCoverage = false,
): RunConfigurationBody {
  return {
    runConfiguration: {
      external: { coverage: { active: withCoverage ? 'true' : 'false' } },
      options: {
        uriType: { value: 'semantic' },
        testDeterminationStrategy: {
          sameProgram: 'true',
          assignedTests: 'false',
          appendAssignedTestsPreview: 'true',
        },
        testRiskLevels: {
          harmless: 'true',
          dangerous: 'true',
          critical: 'true',
        },
        testDurations: { short: 'true', medium: 'true', long: 'true' },
        withNavigationUri: { enabled: 'false' },
      },
      objectSets: {
        objectSet: [
          {
            kind: 'inclusive',
            objectReferences: {
              objectReference: targetUris.map((uri) => ({ uri })),
            },
          },
        ],
      },
    },
  };
}

type SafeExecuteLimitResult = ReturnType<typeof safeExecuteLimitResult>;
function checkSafeExecuteLimits(
  counts: ReturnType<typeof resultCounts>,
  safePolicy: SafeExecutePolicy | undefined,
): SafeExecuteLimitResult | undefined {
  if (!safePolicy) return undefined;
  if (counts.findings > safePolicy.maxFindings)
    return safeExecuteLimitResult('safe_execute_limit_exceeded');
  if (
    safePolicy.check === 'aunit' &&
    (counts.testClasses > safePolicy.maxTestClasses ||
      counts.testMethods > safePolicy.maxTestMethods)
  ) {
    return safeExecuteLimitResult('safe_execute_limit_exceeded');
  }
  if (
    safePolicy.check === 'coverage' &&
    counts.programs > safePolicy.maxPrograms
  ) {
    return safeExecuteLimitResult('safe_execute_limit_exceeded');
  }
  return undefined;
}

export interface UnitTestOperationInput extends LegacyConnectionArgs {
  objectName: string;
  objectType?: string;
  withCoverage?: boolean;
  coverage?: boolean;
  coverageFormat?: 'jacoco' | 'sonar-generic';
}

/**
 * Execute the exact shared AUnit behavior. `operationId` is intentionally
 * fixed to `run_unit_tests`: that is the signed operation identity for both
 * the fine-grained surface and the quality-facade surface, distinct from ATC.
 */
export async function executeUnitTestsOperation(
  ctx: ToolContext,
  args: UnitTestOperationInput,
  extra: ToolExtra,
): Promise<TextToolResult> {
  const safePolicy = extractSafeExecutePolicy(
    ctx.requestAccess?.(extra ?? {}),
    'run_unit_tests',
  );
  try {
    const normalizedOptions = normalizeUnitTestOptions({ ...args });
    if (!normalizedOptions) {
      return errorResult('Run unit tests failed: coverage options disagree');
    }
    const { client } = await resolveClient(ctx, args, extra);

    const objectUri = await resolveObjectUri(
      client,
      args.objectName,
      args.objectType,
    );
    if (!objectUri) {
      return errorResult(`Object '${args.objectName}' not found`);
    }

    const wantsCoverage = normalizedOptions.effectiveWithCoverage;
    const body = buildRunConfiguration([objectUri], wantsCoverage);

    // Use the typed AUnit contract – adapter calls aunitRun.build(body) for the request
    // and aunitResult.parse(responseXml) for the response automatically.
    // Body is typed via RunConfigurationBody (see comment above buildRunConfiguration).
    const response = await client.adt.aunit.testruns.post(
      body as Parameters<typeof client.adt.aunit.testruns.post>[0],
    );
    const result = normalizeResult(response as AunitResultData);
    const counts = resultCounts(result.programs);
    const limitResult = checkSafeExecuteLimits(counts, safePolicy);
    if (limitResult) return limitResult;

    let coveragePayload: CoveragePayload | undefined;
    if (wantsCoverage) {
      const coverageResult = await fetchCoveragePayload({
        client,
        response: response as AunitResultData,
        targetUris: [objectUri],
        normalizedOptions,
        safePolicy,
      });
      if (coverageResult.kind === 'limit') return coverageResult.value;
      coveragePayload = coverageResult.value;
    }

    const payload = coveragePayload
      ? { testResults: result, coverage: coveragePayload }
      : result;
    return successResult(payload);
  } catch (error) {
    return handleSafeExecuteError(error, safePolicy, 'Run unit tests');
  }
}
