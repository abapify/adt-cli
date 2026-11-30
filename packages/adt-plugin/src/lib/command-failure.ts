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
  | 'atc.customizing'
  | 'atc.worklist_create'
  | 'atc.run'
  | 'atc.worklist_get'
  | 'atc.output'
  | 'aunit.testrun'
  | 'aunit.coverage'
  | 'aunit.output';

/** Low-level error categories, safe to render without further detail. */
export type CliCommandFailureCategory =
  'http_error' | 'transport_error' | 'client_error';

const HTTP_ERROR_CODE = 'http_error';
const TRANSPORT_ERROR_CODE = 'transport_error';
const CLIENT_ERROR_CODE = 'client_error';

/** Node.js / undici system codes that identify transport-level failures. */
const TRANSPORT_CODES = new Set([
  'ABORT_ERR',
  'EACCES',
  'EAI_AGAIN',
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'ETIMEDOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_SOCKET',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Read a numeric HTTP status from an error or its cause chain. */
function readHttpStatus(error: unknown): number | undefined {
  const candidates = [error, isRecord(error) ? error.cause : undefined];
  for (const candidate of candidates) {
    if (!isRecord(candidate)) continue;
    const status = candidate.status;
    if (typeof status === 'number' && status >= 100 && status <= 599) {
      return status;
    }
  }
  return undefined;
}

/** Read a transport system code from an error or its cause chain. */
function readTransportCode(error: unknown): string | undefined {
  const candidates = [error, isRecord(error) ? error.cause : undefined];
  for (const candidate of candidates) {
    if (!isRecord(candidate)) continue;
    const code = candidate.code;
    if (typeof code === 'string' && TRANSPORT_CODES.has(code.toUpperCase())) {
      return code.toUpperCase();
    }
  }
  return undefined;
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
  const status = readHttpStatus(error);
  if (status !== undefined) {
    return new CliCommandFailure(HTTP_ERROR_CODE, stage, {
      status,
      cause: error,
    });
  }
  const transportCode = readTransportCode(error);
  if (transportCode !== undefined) {
    return new CliCommandFailure(TRANSPORT_ERROR_CODE, stage, { cause: error });
  }
  return new CliCommandFailure(CLIENT_ERROR_CODE, stage, { cause: error });
}
