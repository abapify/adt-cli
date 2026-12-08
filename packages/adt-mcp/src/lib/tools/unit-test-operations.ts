/**
 * Shared AUnit operation implementation.
 *
 * Fine-grained `run_unit_tests` and the opt-in quality facade are thin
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
import type { InferTypedSchema } from '@abapify/adt-schemas';
import { aunitResult } from '@abapify/adt-schemas';
import {
  buildCoverageQuery,
  buildStatementsBulkRequest,
  extractCoverageMeasurementId,
  extractCoverageResultId,
  extractCoverageStatementUris,
} from '@abapify/adt-contracts';
import {
  toJacocoXml,
  toSonarGenericCoverageXml,
} from '@abapify/adt-aunit/formatters/jacoco';
import {
  normalizeUnitTestOptions,
  type NormalizedUnitTestOptions,
} from './scope-catalogue';
import type { SafeExecutePolicy } from '../http/invocation';

type AunitResultData = InferTypedSchema<typeof aunitResult>;
type AdtClient = ReturnType<ToolContext['getClient']>;
type AunitProgram = NonNullable<
  AunitResultData['runResult']['program']
>[number];

/** Structural view of the raw AUnit XML shapes the tally traversal needs. */
interface AunitAlertLike {
  kind?: string;
  severity?: string;
}
interface AunitTestMethodLike {
  alerts?: { alert?: AunitAlertLike | AunitAlertLike[] };
}
interface AunitTestClassLike {
  testMethods?: { testMethod?: AunitTestMethodLike | AunitTestMethodLike[] };
}
interface AunitProgramLike {
  testClasses?: { testClass?: AunitTestClassLike | AunitTestClassLike[] };
}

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

type AunitTestMethodItem = AunitTestMethodLike;

function toArray<T>(value: T | readonly T[]): T[] {
  return Array.isArray(value) ? [...value] : [value as T];
}

interface TestTally {
  totalTests: number;
  passCount: number;
  failCount: number;
  errorCount: number;
}

function tallyMethod(tm: AunitTestMethodItem, tally: TestTally): void {
  tally.totalTests++;
  const alerts = tm?.alerts?.alert ?? [];
  const alertArr = toArray(alerts);
  if (alertArr.length === 0) {
    tally.passCount++;
    return;
  }
  const hasFail = alertArr.some(
    (a) => a?.kind === 'failedAssertion' || a?.severity === 'critical',
  );
  const hasError = alertArr.some(
    (a) => a?.kind === 'error' || a?.severity === 'fatal',
  );
  if (hasError) tally.errorCount++;
  else if (hasFail) tally.failCount++;
  else tally.passCount++;
}

/** Normalize AUnit response into a simple summary using proper schema types */
function normalizeResult(response: AunitResultData): {
  totalTests: number;
  passCount: number;
  failCount: number;
  errorCount: number;
  programs: AunitProgram[];
} {
  const programs = response.runResult.program ?? [];
  const tally: TestTally = {
    totalTests: 0,
    passCount: 0,
    failCount: 0,
    errorCount: 0,
  };

  for (const prog of programs as AunitProgramLike[]) {
    const testClasses = prog.testClasses?.testClass ?? [];
    for (const tc of toArray(testClasses)) {
      const methods = tc?.testMethods?.testMethod ?? [];
      for (const tm of toArray(methods)) {
        tallyMethod(tm, tally);
      }
    }
  }

  return { ...tally, programs };
}

function alertCount(rawAlerts: unknown): number {
  if (!rawAlerts) return 0;
  return Array.isArray(rawAlerts) ? rawAlerts.length : 1;
}

function resultCounts(programs: AunitProgram[]): {
  programs: number;
  testClasses: number;
  testMethods: number;
  findings: number;
} {
  let testClasses = 0;
  let testMethods = 0;
  let findings = 0;
  for (const program of programs) {
    const rawClasses = program.testClasses?.testClass ?? [];
    const classes = Array.isArray(rawClasses) ? rawClasses : [rawClasses];
    findings += alertCount(program.alerts?.alert);
    testClasses += classes.length;
    for (const testClass of classes) {
      const rawMethods = testClass?.testMethods?.testMethod ?? [];
      const methods = Array.isArray(rawMethods) ? rawMethods : [rawMethods];
      findings += alertCount(testClass.alerts?.alert);
      testMethods += methods.length;
      for (const method of methods) {
        findings += alertCount(method?.alerts?.alert);
      }
    }
  }
  return {
    programs: programs.length,
    testClasses,
    testMethods,
    findings,
  };
}

function coverageMeasurementCount(value: unknown): number {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 0;
  const record = value as Record<string, unknown>;
  const nodes = record.nodes;
  if (!nodes || typeof nodes !== 'object' || Array.isArray(nodes)) return 0;
  const rawChildren = (nodes as Record<string, unknown>).node;
  const singleChild = rawChildren ? [rawChildren] : [];
  const children = Array.isArray(rawChildren) ? rawChildren : singleChild;
  return children.reduce(
    (total, child) => total + 1 + coverageMeasurementCount(child),
    0,
  );
}

type SafeExecuteLimitResult = ReturnType<typeof safeExecuteLimitResult>;
type CoveragePayload = { format: string; xml: string; warning?: string };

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

type CoverageFetchResult =
  | { kind: 'payload'; value: CoveragePayload }
  | { kind: 'limit'; value: SafeExecuteLimitResult };

type CoverageClient = {
  measurements: { post: (id: string, body: string) => Promise<unknown> };
  statements: { post: (id: string, body: string) => Promise<unknown> };
};

async function fetchCoverageData(
  coverage: CoverageClient,
  measurementId: string,
  targetUris: string[],
): Promise<{
  measurements: Parameters<typeof toJacocoXml>[0]['measurements'];
  statements: Parameters<typeof toJacocoXml>[0]['statements'];
}> {
  const measurements = (await coverage.measurements.post(
    measurementId,
    buildCoverageQuery(targetUris),
  )) as Parameters<typeof toJacocoXml>[0]['measurements'];
  const statementUris = extractCoverageStatementUris(measurements);
  if (statementUris.length === 0)
    return { measurements, statements: undefined };
  const resultId = extractCoverageResultId(measurements);
  if (!resultId) {
    throw new Error(
      'ADT returned no unambiguous bulk statement coverage result link',
    );
  }
  const statements = (await coverage.statements.post(
    resultId,
    buildStatementsBulkRequest(statementUris),
  )) as Parameters<typeof toJacocoXml>[0]['statements'];
  return { measurements, statements };
}

async function fetchCoveragePayload(
  client: AdtClient,
  response: AunitResultData,
  targetUris: string[],
  normalizedOptions: NormalizedUnitTestOptions,
  safePolicy: SafeExecutePolicy | undefined,
): Promise<CoverageFetchResult> {
  const measurementId = extractCoverageMeasurementId(response);
  const runtime = (
    client as unknown as {
      adt: {
        runtime?: {
          traces: {
            coverage: {
              measurements: {
                post: (id: string, body: string) => Promise<unknown>;
              };
              statements: {
                post: (id: string, body: string) => Promise<unknown>;
              };
            };
          };
        };
      };
    }
  ).adt.runtime;

  const format = normalizedOptions.effectiveCoverageFormat ?? 'jacoco';

  if (!measurementId) {
    return {
      kind: 'payload',
      value: {
        format,
        xml: '',
        warning: 'Coverage requested but SAP returned no measurement link.',
      },
    };
  }
  if (!runtime) {
    return {
      kind: 'payload',
      value: {
        format,
        xml: '',
        warning: 'runtime/traces contract not available on this client.',
      },
    };
  }

  const cov = runtime.traces.coverage;
  try {
    const { measurements, statements } = await fetchCoverageData(
      cov,
      measurementId,
      targetUris,
    );
    if (
      safePolicy?.check === 'coverage' &&
      coverageMeasurementCount(measurements.result) > safePolicy.maxMeasurements
    ) {
      return {
        kind: 'limit',
        value: safeExecuteLimitResult('safe_execute_limit_exceeded'),
      };
    }
    const xml =
      format === 'sonar-generic'
        ? toSonarGenericCoverageXml({ measurements, statements })
        : toJacocoXml({ measurements, statements });
    return { kind: 'payload', value: { format, xml } };
  } catch (err) {
    if (safePolicy) throw err;
    return {
      kind: 'payload',
      value: {
        format,
        xml: '',
        warning: `Coverage fetch failed: ${err instanceof Error ? err.message : String(err)}`,
      },
    };
  }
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
      const coverageResult = await fetchCoveragePayload(
        client,
        response as AunitResultData,
        [objectUri],
        normalizedOptions,
        safePolicy,
      );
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
