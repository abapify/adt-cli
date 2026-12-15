/** Node.js / undici system codes that identify transport-level failures.
 * Filesystem permission codes are deliberately absent: metadata loads are
 * network operations, and a local permission failure is not transient. */
export type ObjectSourceHistoryErrorCode =
  | 'OBJECT_METADATA_HTTP_ERROR'
  | 'OBJECT_METADATA_INVALID'
  | 'OBJECT_METADATA_LOAD_FAILED'
  | 'OBJECT_METADATA_NOT_FOUND'
  | 'OBJECT_METADATA_TRANSPORT_ERROR'
  | 'OBJECT_METADATA_UNAVAILABLE'
  | 'OBJECT_TYPE_UNSUPPORTED'
  | 'TRANSACTION_OBJECT_UNSUPPORTED'
  | 'AUTH_DEFAULT_OBJECT_UNSUPPORTED'
  | 'ENHO_SUBTYPE_UNSUPPORTED'
  | 'SOURCE_COMPONENT_NOT_FOUND'
  | 'SOURCE_COMPONENTS_UNAVAILABLE';

const TRANSPORT_CODES = new Set([
  'ABORT_ERR',
  'EAI_AGAIN',
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'ETIMEDOUT',
  'EPIPE',
  'UND_ERR_ABORTED',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_SOCKET',
]);

/** Walk an error and its cause chain (bounded depth). */
export function errorChain(error: unknown): Record<string, unknown>[] {
  const chain: Record<string, unknown>[] = [];
  let current: unknown = error;
  while (typeof current === 'object' && current !== null && chain.length < 3) {
    chain.push(current as Record<string, unknown>);
    current = (current as { cause?: unknown }).cause;
  }
  return chain;
}

/** Transaction (TRAN) discovery and identity failures resolve to a bounded
 * transaction-specific unsupported code instead of the generic bucket. */
const TRANSACTION_UNSUPPORTED_CODES = new Set([
  'TRAN_DISCOVERY_COLLECTION_MISSING',
  'TRAN_DISCOVERY_COLLECTION_AMBIGUOUS',
  'TRAN_DISCOVERY_HREF_UNSAFE',
  'TRAN_OBJECT_NAME_INVALID',
  'TRANSACTION_TYPE_UNSUPPORTED',
]);

/** SUSH discovery and identity failures resolve to a bounded authorization
 * default-object code instead of the generic bucket. */
const AUTH_DEFAULT_UNSUPPORTED_CODES = new Set([
  'SUSH_DISCOVERY_COLLECTION_MISSING',
  'SUSH_DISCOVERY_COLLECTION_AMBIGUOUS',
  'SUSH_DISCOVERY_HREF_UNSAFE',
  'SUSH_OBJECT_NAME_INVALID',
]);

/** ENHO discovery, identity, and subtype failures resolve to a bounded
 * enhancement-implementation code instead of the generic bucket. */
const ENHO_SUBTYPE_UNSUPPORTED_CODES = new Set([
  'ENHO_DISCOVERY_COLLECTION_MISSING',
  'ENHO_DISCOVERY_COLLECTION_AMBIGUOUS',
  'ENHO_DISCOVERY_HREF_UNSAFE',
  'ENHO_OBJECT_NAME_INVALID',
  'ENHO_SUBTYPE_UNSUPPORTED',
]);

const DISCOVERY_OBJECT_UNSUPPORTED_CODES = new Set([
  'SETGETPARAMETERS_DISCOVERY_COLLECTION_MISSING',
  'SETGETPARAMETERS_DISCOVERY_COLLECTION_AMBIGUOUS',
  'SETGETPARAMETERS_DISCOVERY_HREF_UNSAFE',
  'SICF_DISCOVERY_COLLECTION_MISSING',
  'SICF_DISCOVERY_COLLECTION_AMBIGUOUS',
  'SICF_DISCOVERY_HREF_UNSAFE',
  'SICF_OBJECT_NAME_INVALID',
  'SKTD_DISCOVERY_COLLECTION_MISSING',
  'SKTD_DISCOVERY_COLLECTION_AMBIGUOUS',
  'SKTD_DISCOVERY_HREF_UNSAFE',
  'SKTD_OBJECT_NAME_INVALID',
]);

interface MetadataFailureClassification {
  code: ObjectSourceHistoryErrorCode;
  detail: string;
}

function classifyStatus(status: number): MetadataFailureClassification {
  if (status === 404) {
    return { code: 'OBJECT_METADATA_NOT_FOUND', detail: 'HTTP 404' };
  }
  return { code: 'OBJECT_METADATA_HTTP_ERROR', detail: `HTTP ${status}` };
}

function classifyErrorCode(
  code: string,
): MetadataFailureClassification | undefined {
  const transportCode = code.toUpperCase();
  if (TRANSPORT_CODES.has(transportCode)) {
    return {
      code: 'OBJECT_METADATA_TRANSPORT_ERROR',
      detail: transportCode,
    };
  }
  if (transportCode === 'TRAN_AFF_INVALID') {
    return { code: 'OBJECT_METADATA_INVALID', detail: transportCode };
  }
  if (transportCode === 'MSAG_METADATA_MISMATCH') {
    // A message-class response that fails the loader's own identity or
    // completeness validation: the response was received (no HTTP or
    // transport failure) but cannot be trusted as the requested class.
    return { code: 'OBJECT_METADATA_INVALID', detail: transportCode };
  }
  if (TRANSACTION_UNSUPPORTED_CODES.has(transportCode)) {
    return { code: 'TRANSACTION_OBJECT_UNSUPPORTED', detail: transportCode };
  }
  if (AUTH_DEFAULT_UNSUPPORTED_CODES.has(transportCode)) {
    return {
      code: 'AUTH_DEFAULT_OBJECT_UNSUPPORTED',
      detail: transportCode,
    };
  }
  if (ENHO_SUBTYPE_UNSUPPORTED_CODES.has(transportCode)) {
    return { code: 'ENHO_SUBTYPE_UNSUPPORTED', detail: transportCode };
  }
  if (DISCOVERY_OBJECT_UNSUPPORTED_CODES.has(transportCode)) {
    return { code: 'OBJECT_TYPE_UNSUPPORTED', detail: transportCode };
  }
  return undefined;
}

function classifyErrorLevel(
  level: Record<string, unknown>,
): MetadataFailureClassification | undefined {
  const status = (level as { status?: unknown }).status;
  if (typeof status === 'number') return classifyStatus(status);
  const code = (level as { code?: unknown }).code;
  return typeof code === 'string' ? classifyErrorCode(code) : undefined;
}

/**
 * Classify an unknown ADT metadata load failure into a bounded, causal
 * diagnostic code. The rendered detail is only `HTTP <status>` or a known
 * transport system code — server text, URLs, bodies and arbitrary codes
 * never reach manifest diagnostics. Node's fetch reports network failures
 * as a `TypeError` with the system code on `cause`, so the chain is walked.
 */
export function classifyMetadataLoadFailure(
  error: unknown,
): MetadataFailureClassification {
  for (const level of errorChain(error)) {
    const classification = classifyErrorLevel(level);
    if (classification) return classification;
  }
  return { code: 'OBJECT_METADATA_LOAD_FAILED', detail: 'untyped failure' };
}
