import { AdtFlowError } from './types';

/**
 * Shared DMEE load-failure classification for flow.
 *
 * One implementation serves both the flow service (raw load-port errors)
 * and the ADT client adapter (errors it wraps for the service), so the
 * bounded omission diagnostics cannot drift between the two layers.
 */

/** HTTP statuses proving the DMEE OData service is absent or unauthorized
 * on this system: older systems keep the bounded unsupported diagnostic
 * instead of failing the whole checkout. */
export const DMEE_SERVICE_UNAVAILABLE_STATUSES = new Set([403, 404, 405, 501]);

/** Node.js / undici system codes identifying transport-level failures. */
export const DMEE_TRANSPORT_CODES = new Set([
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'ETIMEDOUT',
  'EPIPE',
]);

/** DMEE load diagnostics a head snapshot checkout records as omissions. */
export const DMEE_LOAD_OMISSION_DIAGNOSTICS = new Set([
  'DMEE_FORMAT_TREE_UNSUPPORTED',
  'OBJECT_METADATA_NOT_FOUND',
  'OBJECT_METADATA_HTTP_ERROR',
]);

const DMEE_NOT_FOUND_CODES = new Set([
  'DMEE_TREE_NOT_FOUND',
  'OBJECT_METADATA_NOT_FOUND',
]);

const DMEE_UNSUPPORTED_CODES = new Set([
  'DMEE_FORMAT_TREE_UNSUPPORTED',
  'DMEE_OBJECT_NAME_INVALID',
]);

/** Whether an ADT type string names a DMEE object (main type match). */
export function isDmeeObjectType(type: string): boolean {
  return type.trim().toUpperCase().split('/')[0] === 'DMEE';
}

/** Bounded cause-chain records of an unknown thrown value. */
function thrownErrorChain(error: unknown): Record<string, unknown>[] {
  const chain: Record<string, unknown>[] = [];
  const visited = new Set<unknown>();
  let current: unknown = error;
  for (let depth = 0; depth < 4; depth++) {
    if (typeof current !== 'object' || current === null) break;
    if (visited.has(current)) break;
    visited.add(current);
    chain.push(current as Record<string, unknown>);
    current = (current as { cause?: unknown }).cause;
  }
  return chain;
}

function firstNumericStatus(
  chain: readonly Record<string, unknown>[],
): number | undefined {
  return chain
    .map((record) => record['status'])
    .find((value): value is number => typeof value === 'number');
}

function errorCodes(chain: readonly Record<string, unknown>[]): string[] {
  return chain
    .map((record) => record['code'])
    .filter((code): code is string => typeof code === 'string')
    .map((code) => code.toUpperCase());
}

function hasAnyCode(
  codes: readonly string[],
  targets: ReadonlySet<string>,
): boolean {
  return codes.some((code) => targets.has(code));
}

function diagnosticFromCodes(codes: readonly string[]): string | undefined {
  if (hasAnyCode(codes, DMEE_NOT_FOUND_CODES)) {
    return 'OBJECT_METADATA_NOT_FOUND';
  }
  if (hasAnyCode(codes, DMEE_UNSUPPORTED_CODES)) {
    return 'DMEE_FORMAT_TREE_UNSUPPORTED';
  }
  return undefined;
}

function isServerOrTransportFailure(
  status: number | undefined,
  codes: readonly string[],
): boolean {
  if (status !== undefined && status >= 500) return true;
  return codes.some(
    (code) => DMEE_TRANSPORT_CODES.has(code) || code.startsWith('UND_ERR'),
  );
}

/** Adapter-preserved DMEE diagnostic, when the load port classified it. */
function preservedDmeeDiagnostic(error: unknown): string | undefined {
  if (!(error instanceof AdtFlowError)) return undefined;
  const diagnostic = error.details?.['diagnostic'];
  return typeof diagnostic === 'string' &&
    DMEE_LOAD_OMISSION_DIAGNOSTICS.has(diagnostic)
    ? diagnostic
    : undefined;
}

/**
 * Classify a DMEE load failure into its bounded omission diagnostic, or
 * undefined when the failure must stay fail-closed.
 *
 * HTTP 403/404/405/501 prove the OData service itself is unavailable, so
 * the omission is `DMEE_FORMAT_TREE_UNSUPPORTED`. A typed not-found (the
 * OData `MessageType = 'E'` answer) keeps not-found semantics. Server and
 * transport failures are `OBJECT_METADATA_HTTP_ERROR`. Anything else
 * (programming errors, invalid identity evidence) rethrows unchanged.
 */
export function dmeeLoadDiagnostic(error: unknown): string | undefined {
  const preserved = preservedDmeeDiagnostic(error);
  if (preserved) return preserved;
  const chain = thrownErrorChain(error);
  const status = firstNumericStatus(chain);
  if (status !== undefined && DMEE_SERVICE_UNAVAILABLE_STATUSES.has(status)) {
    return 'DMEE_FORMAT_TREE_UNSUPPORTED';
  }
  const codes = errorCodes(chain);
  if (isServerOrTransportFailure(status, codes)) {
    return 'OBJECT_METADATA_HTTP_ERROR';
  }
  return diagnosticFromCodes(codes);
}
