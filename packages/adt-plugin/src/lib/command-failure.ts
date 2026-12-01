/**
 * Bounded failure classification for CLI command plugins.
 *
 * ADT client failures must reach CI logs as stable, allowlisted diagnostics:
 * a stage, a low-level error category, and the HTTP status when available.
 * Server-provided exception text, request URLs, headers, bodies, cookies,
 * credentials, ABAP identifiers and stacks never reach the rendered line —
 * the CLI host renders only what `CliCommandFailure` carries.
 */

/** Allowlisted stages a command may attribute an ADT failure to. */
export type CliCommandStage =
  | 'atc.setup'
  | 'atc.customizing'
  | 'atc.worklist_create'
  | 'atc.run'
  | 'atc.worklist_get'
  | 'atc.output'
  | 'aunit.setup'
  | 'aunit.testrun'
  | 'aunit.coverage'
  | 'aunit.output';

/** Low-level error categories, safe to render without further detail. */
export type CliCommandFailureCategory =
  'http_error' | 'transport_error' | 'client_error';

const HTTP_ERROR_CODE = 'http_error';
const TRANSPORT_ERROR_CODE = 'transport_error';
const CLIENT_ERROR_CODE = 'client_error';

/** Node.js / undici system codes that identify transport-level failures.
 * Filesystem permission codes (e.g. EACCES on an unreadable --from-file)
 * are deliberately absent: no network operation failed for those. */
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
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_SOCKET',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Walk an error and its cause chain (bounded depth). */
function errorChain(error: unknown): Record<string, unknown>[] {
  const chain: Record<string, unknown>[] = [];
  let current: unknown = error;
  while (isRecord(current) && chain.length < 3) {
    chain.push(current);
    current = current.cause;
  }
  return chain;
}

/** Validate an HTTP status value. */
function asHttpStatus(value: unknown): number | undefined {
  if (typeof value !== 'number') return undefined;
  if (!isHttpStatusCode(value)) return undefined;
  return value;
}

/** HTTP status codes are integers in the fixed 100–599 range. */
function isHttpStatusCode(value: number): boolean {
  return Number.isInteger(value) && isInHttpCodeRange(value);
}

/** HTTP status codes occupy the numeric 100–599 range. */
function isInHttpCodeRange(value: number): boolean {
  return value >= 100 && value <= 599;
}

/** Validate a transport system code against the known failure codes. */
function asTransportCode(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.toUpperCase();
  return TRANSPORT_CODES.has(normalized) ? normalized : undefined;
}

interface FailureSignals {
  /** Numeric HTTP status found on the error or its cause chain. */
  status?: number;
  /** Transport system code found on the error or its cause chain. */
  transportCode?: string;
}

/** Read the HTTP status and transport code from an error's cause chain. */
function readFailureSignals(error: unknown): FailureSignals {
  const signals: FailureSignals = {};
  for (const candidate of errorChain(error)) {
    const status = asHttpStatus(candidate.status);
    if (status !== undefined && signals.status === undefined) {
      signals.status = status;
    }
    const transportCode = asTransportCode(candidate.code);
    if (transportCode !== undefined && signals.transportCode === undefined) {
      signals.transportCode = transportCode;
    }
  }
  return signals;
}

/**
 * Typed, bounded failure raised by a CLI command plugin when an ADT client
 * call fails. The `code` is the allowlisted low-level error category; the
 * message names only the stage and (when known) the HTTP status.
 */
export class CliCommandFailure extends Error {
  /** Allowlisted low-level error category (rendered as the error code). */
  readonly code: CliCommandFailureCategory;
  /** Allowlisted stage the failure was attributed to. */
  readonly stage: CliCommandStage;
  /** HTTP status when the failure came from an HTTP response. */
  readonly status?: number;

  constructor(
    category: CliCommandFailureCategory,
    stage: CliCommandStage,
    options: { status?: number; cause?: unknown } = {},
  ) {
    const { status, cause } = options;
    super(
      status === undefined
        ? `${stage} failed`
        : `${stage} failed (HTTP ${status})`,
      cause === undefined ? undefined : { cause },
    );
    this.name = 'CliCommandFailure';
    this.code = category;
    this.stage = stage;
    if (status !== undefined) this.status = status;
  }

  /** String details the CLI host may render (allowlisted keys only). */
  get details(): Record<string, string> {
    const details: Record<string, string> = { stage: this.stage };
    if (this.status !== undefined) details.status = String(this.status);
    return details;
  }
}

/**
 * Classify an unknown ADT client failure into a bounded `CliCommandFailure`
 * for the given stage. The original error becomes the `cause` (preserved for
 * programmatic consumers) but its message, stack, URLs and bodies are never
 * rendered by the CLI host.
 */
export function classifyCommandFailure(
  stage: CliCommandStage,
  error: unknown,
): CliCommandFailure {
  const { status, transportCode } = readFailureSignals(error);
  if (status !== undefined) {
    return new CliCommandFailure(HTTP_ERROR_CODE, stage, {
      status,
      cause: error,
    });
  }
  if (transportCode !== undefined) {
    return new CliCommandFailure(TRANSPORT_ERROR_CODE, stage, { cause: error });
  }
  return new CliCommandFailure(CLIENT_ERROR_CODE, stage, { cause: error });
}
