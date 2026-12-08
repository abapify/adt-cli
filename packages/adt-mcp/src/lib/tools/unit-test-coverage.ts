/**
 * Coverage retrieval and formatting for the shared AUnit operation.
 */

import type { ToolContext } from '../types';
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
import { safeExecuteLimitResult } from './utils';
import type { NormalizedUnitTestOptions } from './scope-catalogue';
import type { SafeExecutePolicy } from '../http/invocation';

type AunitResultData = InferTypedSchema<typeof aunitResult>;
type AdtClient = ReturnType<ToolContext['getClient']>;
type SafeExecuteLimitResult = ReturnType<typeof safeExecuteLimitResult>;

export type CoveragePayload = { format: string; xml: string; warning?: string };

type CoverageFetchResult =
  | { kind: 'payload'; value: CoveragePayload }
  | { kind: 'limit'; value: SafeExecuteLimitResult };

type CoverageClient = {
  measurements: { post: (id: string, body: string) => Promise<unknown> };
  statements: { post: (id: string, body: string) => Promise<unknown> };
};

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

function emptyCoveragePayload(
  format: string,
  warning: string,
): CoverageFetchResult {
  return { kind: 'payload', value: { format, xml: '', warning } };
}

function coverageRuntime(client: AdtClient):
  | {
      traces: {
        coverage: CoverageClient;
      };
    }
  | undefined {
  return (
    client as unknown as {
      adt: {
        runtime?: {
          traces: {
            coverage: CoverageClient;
          };
        };
      };
    }
  ).adt.runtime;
}

export interface CoveragePayloadRequest {
  client: AdtClient;
  response: AunitResultData;
  targetUris: string[];
  normalizedOptions: NormalizedUnitTestOptions;
  safePolicy?: SafeExecutePolicy;
}

export async function fetchCoveragePayload({
  client,
  response,
  targetUris,
  normalizedOptions,
  safePolicy,
}: CoveragePayloadRequest): Promise<CoverageFetchResult> {
  const measurementId = extractCoverageMeasurementId(response);
  const runtime = coverageRuntime(client);
  const format = normalizedOptions.effectiveCoverageFormat ?? 'jacoco';

  if (!measurementId) {
    return emptyCoveragePayload(
      format,
      'Coverage requested but SAP returned no measurement link.',
    );
  }
  if (!runtime) {
    return emptyCoveragePayload(
      format,
      'runtime/traces contract not available on this client.',
    );
  }

  const coverage = runtime.traces.coverage;
  try {
    const { measurements, statements } = await fetchCoverageData(
      coverage,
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
    return emptyCoveragePayload(
      format,
      `Coverage fetch failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
