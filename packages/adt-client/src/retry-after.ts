/**
 * Pure RFC 7231 `Retry-After` parsing for bounded transient-read retries.
 *
 * The adapter intentionally uses a stricter 5 second ceiling than ARC-1's
 * 60 second ceiling. The safety contract is the same: no unbounded gateway
 * delay and explicit header-vs-fallback provenance.
 */

/** Default upper bound for honored Retry-After and fallback retry delays. */
export const DEFAULT_RETRY_AFTER_MAX_DELAY_MS = 5_000;

/** Whether the resulting delay came from the server header or fallback. */
export type RetryAfterSource = 'header' | 'fallback';

/** Result of parsing one Retry-After header value. */
export interface RetryAfterParseResult {
  delayMs: number;
  source: RetryAfterSource;
}

/** Parser inputs beyond the raw header value. */
export interface RetryAfterParseOptions {
  /** Delay to use when the header is missing or cannot be honored. */
  fallbackMs: number;
  /** Injectable clock for deterministic tests; defaults to Date.now. */
  now?: () => number;
  /** Inclusive upper bound; defaults to the adapter's 5 second cap. */
  maxDelayMs?: number;
}

/** Normalized immutable inputs shared by the parser pipeline. */
interface RetryAfterParseContext {
  trimmed: string;
  nowMs: number;
  fallbackMs: number;
  maxDelayMs: number;
}

type HeaderDelayParse =
  | { kind: 'not-a-match' }
  | { kind: 'invalid' }
  | { kind: 'valid'; delayMs: number };

const NOT_A_HEADER_DELAY_MATCH: HeaderDelayParse = { kind: 'not-a-match' };
const INVALID_HEADER_DELAY: HeaderDelayParse = { kind: 'invalid' };

const IMF_WEEKDAY = '(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)';
const RFC850_WEEKDAY =
  '(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)';
const MONTH = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)';
const HTTP_DATE_PATTERNS = [
  new RegExp(
    `^${IMF_WEEKDAY}, \\d{2} ${MONTH} \\d{4} \\d{2}:\\d{2}:\\d{2} GMT$`,
  ),
  new RegExp(
    `^${RFC850_WEEKDAY}, \\d{2}-${MONTH}-\\d{2} \\d{2}:\\d{2}:\\d{2} GMT$`,
  ),
  new RegExp(
    `^${IMF_WEEKDAY} ${MONTH} {1,2}\\d{1,2} \\d{2}:\\d{2}:\\d{2} \\d{4}$`,
  ),
];

function isRfc7231HttpDate(context: RetryAfterParseContext): boolean {
  return HTTP_DATE_PATTERNS.some((pattern) => pattern.test(context.trimmed));
}

function clampDelay(
  ms: number,
  context: Pick<RetryAfterParseContext, 'maxDelayMs'>,
): number {
  if (!Number.isFinite(ms)) return context.maxDelayMs;
  return Math.max(0, Math.min(context.maxDelayMs, ms));
}

function fallbackResult(
  context: RetryAfterParseContext,
): RetryAfterParseResult {
  return {
    delayMs: clampDelay(context.fallbackMs, context),
    source: 'fallback',
  };
}

function parseDeltaSeconds(context: RetryAfterParseContext): HeaderDelayParse {
  if (!/^\d+$/.test(context.trimmed)) return NOT_A_HEADER_DELAY_MATCH;
  const seconds = Number(context.trimmed);
  if (!Number.isFinite(seconds) || seconds < 0) return INVALID_HEADER_DELAY;
  const delayMs = seconds * 1000;
  if (!Number.isFinite(delayMs)) return INVALID_HEADER_DELAY;
  return { kind: 'valid', delayMs };
}

function parseHttpDateDelay(context: RetryAfterParseContext): HeaderDelayParse {
  if (!isRfc7231HttpDate(context)) return INVALID_HEADER_DELAY;
  const epochMs = Date.parse(context.trimmed);
  if (!Number.isFinite(epochMs)) return INVALID_HEADER_DELAY;
  const deltaMs = epochMs - context.nowMs;
  if (!Number.isFinite(deltaMs) || deltaMs <= 0) return INVALID_HEADER_DELAY;
  return { kind: 'valid', delayMs: deltaMs };
}

function isSignedNumericInput(context: RetryAfterParseContext): boolean {
  return /^[+-]?\d+$/.test(context.trimmed);
}

function resolveMaxDelayMs(configuredMaxDelayMs: number | undefined): number {
  const maxDelayMs = configuredMaxDelayMs ?? DEFAULT_RETRY_AFTER_MAX_DELAY_MS;
  if (!Number.isFinite(maxDelayMs) || maxDelayMs < 0) {
    throw new RangeError('maxDelayMs must be a non-negative finite number.');
  }
  return maxDelayMs;
}

function parseHeaderDelay(context: RetryAfterParseContext): HeaderDelayParse {
  const deltaSeconds = parseDeltaSeconds(context);
  if (deltaSeconds.kind !== 'not-a-match') return deltaSeconds;
  if (isSignedNumericInput(context)) return INVALID_HEADER_DELAY;
  return parseHttpDateDelay(context);
}

function retryAfterResult(
  parsedDelay: HeaderDelayParse,
  context: RetryAfterParseContext,
): RetryAfterParseResult {
  if (parsedDelay.kind === 'valid') {
    return {
      delayMs: clampDelay(parsedDelay.delayMs, context),
      source: 'header',
    };
  }
  return fallbackResult(context);
}

/**
 * Parse an RFC 7231 Retry-After header into milliseconds.
 *
 * Delta-seconds must be unsigned decimal digits. HTTP-date values must be in
 * the future relative to the injected clock. Missing, empty, malformed,
 * negative, non-finite, and past-date inputs deliberately use fallback rather
 * than pretending the server supplied a usable delay.
 */
export function parseRetryAfter(
  header: string | null | undefined,
  options: RetryAfterParseOptions,
): RetryAfterParseResult {
  const maxDelayMs = resolveMaxDelayMs(options.maxDelayMs);
  const fallbackContext = {
    trimmed: '',
    nowMs: 0,
    fallbackMs: options.fallbackMs,
    maxDelayMs,
  };
  if (!header) return fallbackResult(fallbackContext);

  const trimmed = header.trim();
  if (!trimmed) return fallbackResult(fallbackContext);

  const context = {
    ...fallbackContext,
    trimmed,
    nowMs: (options.now ?? Date.now)(),
  };
  return retryAfterResult(parseHeaderDelay(context), context);
}
