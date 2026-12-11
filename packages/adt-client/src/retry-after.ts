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

type HttpDateFormat = 'imf-fixdate' | 'rfc850-date' | 'asctime-date';

interface HttpDateMatch {
  format: HttpDateFormat;
  fields: RegExpExecArray;
}

interface HttpDateParts {
  day: number;
  monthIndex: number;
  year: number;
  hour: number;
  minute: number;
  second: number;
}

const UTC_DATE_PART_ACCESSORS: Array<{
  key: keyof HttpDateParts;
  read: (date: Date) => number;
}> = [
  { key: 'year', read: (date) => date.getUTCFullYear() },
  { key: 'monthIndex', read: (date) => date.getUTCMonth() },
  { key: 'day', read: (date) => date.getUTCDate() },
  { key: 'hour', read: (date) => date.getUTCHours() },
  { key: 'minute', read: (date) => date.getUTCMinutes() },
  { key: 'second', read: (date) => date.getUTCSeconds() },
];

const TIME_OF_DAY_LIMITS: Array<{
  key: 'hour' | 'minute' | 'second';
  max: number;
}> = [
  { key: 'hour', max: 23 },
  { key: 'minute', max: 59 },
  { key: 'second', max: 59 },
];

const HTTP_DATE_PATTERNS: Array<{
  format: HttpDateFormat;
  pattern: RegExp;
}> = [
  {
    format: 'imf-fixdate',
    pattern: new RegExp(
      String.raw`^${IMF_WEEKDAY}, (?<day>\d{2}) (?<month>${MONTH}) (?<year>\d{4}) (?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2}) GMT$`,
    ),
  },
  {
    format: 'rfc850-date',
    pattern: new RegExp(
      String.raw`^${RFC850_WEEKDAY}, (?<day>\d{2})-(?<month>${MONTH})-(?<year>\d{2}) (?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2}) GMT$`,
    ),
  },
  {
    format: 'asctime-date',
    pattern: new RegExp(
      String.raw`^${IMF_WEEKDAY} (?<month>${MONTH}) (?<day>\d{2}| \d) (?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2}) (?<year>\d{4})$`,
    ),
  },
];

const MONTH_INDEX = new Map([
  ['Jan', 0],
  ['Feb', 1],
  ['Mar', 2],
  ['Apr', 3],
  ['May', 4],
  ['Jun', 5],
  ['Jul', 6],
  ['Aug', 7],
  ['Sep', 8],
  ['Oct', 9],
  ['Nov', 10],
  ['Dec', 11],
]);

function matchRfc7231HttpDate(
  context: RetryAfterParseContext,
): HttpDateMatch | undefined {
  for (const candidate of HTTP_DATE_PATTERNS) {
    const fields = candidate.pattern.exec(context.trimmed);
    if (fields) return { format: candidate.format, fields };
  }
  return undefined;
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

function utcEpochForParts(parts: HttpDateParts): number {
  return Date.UTC(
    parts.year,
    parts.monthIndex,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
}

function utcEpochPlusYears(epochMs: number, years: number): number {
  const date = new Date(epochMs);
  date.setUTCFullYear(date.getUTCFullYear() + years);
  return date.getTime();
}

function resolveRfc850Year(input: {
  twoDigitYear: number;
  partsWithoutYear: Omit<HttpDateParts, 'year'>;
  nowMs: number;
}): number {
  const nowYear = new Date(input.nowMs).getUTCFullYear();
  const century = Math.floor(nowYear / 100) * 100;
  const initialYear = century + input.twoDigitYear;
  const candidate = utcEpochForParts({
    ...input.partsWithoutYear,
    year: initialYear,
  });
  const fiftyYearsFromNow = utcEpochPlusYears(input.nowMs, 50);
  return candidate > fiftyYearsFromNow ? initialYear - 100 : initialYear;
}

function httpDateParts(
  matched: HttpDateMatch,
  context: RetryAfterParseContext,
): HttpDateParts | undefined {
  const groups = matched.fields.groups;
  const monthIndex = groups?.month ? MONTH_INDEX.get(groups.month) : undefined;
  if (!groups || monthIndex === undefined) return undefined;
  const partsWithoutYear = {
    day: Number(groups.day),
    monthIndex,
    hour: Number(groups.hour),
    minute: Number(groups.minute),
    second: Number(groups.second),
  };
  if (matched.format === 'rfc850-date') {
    return {
      ...partsWithoutYear,
      year: resolveRfc850Year({
        twoDigitYear: Number(groups.year),
        partsWithoutYear,
        nowMs: context.nowMs,
      }),
    };
  }
  return { ...partsWithoutYear, year: Number(groups.year) };
}

function hasValidTimeOfDay(parts: HttpDateParts): boolean {
  return TIME_OF_DAY_LIMITS.every(({ key, max }) => parts[key] <= max);
}

function matchesUtcDateParts(date: Date, parts: HttpDateParts): boolean {
  return UTC_DATE_PART_ACCESSORS.every(
    ({ key, read }) => read(date) === parts[key],
  );
}

function validUtcEpochMs(parts: HttpDateParts): number | undefined {
  if (!hasValidTimeOfDay(parts)) return undefined;
  const date = new Date(utcEpochForParts(parts));
  date.setUTCFullYear(parts.year);
  if (!matchesUtcDateParts(date, parts)) return undefined;
  return date.getTime();
}

function parseHttpDateDelay(context: RetryAfterParseContext): HeaderDelayParse {
  const matched = matchRfc7231HttpDate(context);
  if (!matched) return INVALID_HEADER_DELAY;
  const parts = httpDateParts(matched, context);
  if (!parts) return INVALID_HEADER_DELAY;
  const epochMs = validUtcEpochMs(parts);
  if (epochMs === undefined) return INVALID_HEADER_DELAY;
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
