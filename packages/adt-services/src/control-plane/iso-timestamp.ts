import { contractError } from './contract-error';

interface IsoTimestampComponents {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  readonly offsetHour: number;
  readonly offsetMinute: number;
}

interface OffsetParseResult {
  readonly nextIndex: number;
  readonly offsetHour: number;
  readonly offsetMinute: number;
}

const DATE_TIME_DIGIT_GROUPS = Object.freeze([
  [0, 4],
  [5, 2],
  [8, 2],
  [11, 2],
  [14, 2],
  [17, 2],
] as const);

const DATE_TIME_SEPARATORS = Object.freeze([
  [4, '-'],
  [7, '-'],
  [10, 'T'],
  [13, ':'],
  [16, ':'],
] as const);

const COMPONENT_RANGES: readonly {
  readonly read: (components: IsoTimestampComponents) => number;
  readonly min: number;
  readonly max: number;
}[] = Object.freeze([
  { read: (components) => components.month, min: 1, max: 12 },
  { read: (components) => components.hour, min: 0, max: 23 },
  { read: (components) => components.minute, min: 0, max: 59 },
  { read: (components) => components.second, min: 0, max: 59 },
  { read: (components) => components.offsetHour, min: 0, max: 23 },
  { read: (components) => components.offsetMinute, min: 0, max: 59 },
]);

function isDigit(character: string | undefined): boolean {
  return (
    character !== undefined &&
    character.length === 1 &&
    character >= '0' &&
    character <= '9'
  );
}

function hasDigitsAt(value: string, start: number, count: number): boolean {
  if (start + count > value.length) return false;
  for (let offset = 0; offset < count; offset += 1) {
    if (!isDigit(value.charAt(start + offset))) return false;
  }
  return true;
}

function hasDateTimeShape(value: string): boolean {
  return (
    value.length >= 20 &&
    DATE_TIME_DIGIT_GROUPS.every(([start, count]) =>
      hasDigitsAt(value, start, count),
    ) &&
    DATE_TIME_SEPARATORS.every(
      ([index, character]) => value.charAt(index) === character,
    )
  );
}

function consumeFractionalSeconds(
  value: string,
  startIndex: number,
): number | undefined {
  if (value.charAt(startIndex) !== '.') return startIndex;
  const firstDigitIndex = startIndex + 1;
  let endIndex = firstDigitIndex;
  while (endIndex < value.length && isDigit(value.charAt(endIndex))) {
    endIndex += 1;
  }
  const digitCount = endIndex - firstDigitIndex;
  if (digitCount < 1 || digitCount > 3) return undefined;
  return endIndex;
}

function hasNumericOffsetShape(value: string, startIndex: number): boolean {
  return (
    hasDigitsAt(value, startIndex + 1, 2) &&
    value.charAt(startIndex + 3) === ':' &&
    hasDigitsAt(value, startIndex + 4, 2)
  );
}

function consumeOffset(
  value: string,
  startIndex: number,
): OffsetParseResult | undefined {
  if (value.charAt(startIndex) === 'Z') {
    return { nextIndex: startIndex + 1, offsetHour: 0, offsetMinute: 0 };
  }
  if (value.charAt(startIndex) !== '+' && value.charAt(startIndex) !== '-') {
    return undefined;
  }
  if (!hasNumericOffsetShape(value, startIndex)) return undefined;
  return {
    nextIndex: startIndex + 6,
    offsetHour: Number(value.slice(startIndex + 1, startIndex + 3)),
    offsetMinute: Number(value.slice(startIndex + 4, startIndex + 6)),
  };
}

function buildTimestampComponents(
  value: string,
  offset: OffsetParseResult,
): IsoTimestampComponents {
  return {
    year: Number(value.slice(0, 4)),
    month: Number(value.slice(5, 7)),
    day: Number(value.slice(8, 10)),
    hour: Number(value.slice(11, 13)),
    minute: Number(value.slice(14, 16)),
    second: Number(value.slice(17, 19)),
    offsetHour: offset.offsetHour,
    offsetMinute: offset.offsetMinute,
  };
}

function parseIsoTimestampComponents(
  value: string,
): IsoTimestampComponents | undefined {
  if (!hasDateTimeShape(value)) return undefined;
  const fractionEnd = consumeFractionalSeconds(value, 19);
  if (fractionEnd === undefined) return undefined;
  const offset = consumeOffset(value, fractionEnd);
  if (offset === undefined || offset.nextIndex !== value.length) {
    return undefined;
  }
  return buildTimestampComponents(value, offset);
}

function invalidTimestamp(path: string): never {
  contractError(
    'CP_CONTRACT_INVALID_TIMESTAMP',
    `${path} must be a valid ISO-8601 timestamp with an explicit offset.`,
  );
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

function hasInvalidComponentRange(components: IsoTimestampComponents): boolean {
  return COMPONENT_RANGES.some(({ read, min, max }) => {
    const value = read(components);
    return value < min || value > max;
  });
}

function assertTimestampComponents(
  components: IsoTimestampComponents,
  path: string,
): void {
  const invalidDay =
    components.day < 1 ||
    components.day > daysInMonth(components.year, components.month);
  if (invalidDay || hasInvalidComponentRange(components)) {
    invalidTimestamp(path);
  }
}

export function parseIsoTimestamp(value: string, path: string): number {
  const components = parseIsoTimestampComponents(value);
  if (components === undefined) invalidTimestamp(path);
  assertTimestampComponents(components, path);
  const time = Date.parse(value);
  if (!Number.isFinite(time)) invalidTimestamp(path);
  return time;
}

const MIN_REPRESENTABLE_TIMESTAMP_MS = Date.parse('0000-01-01T00:00:00.000Z');
const MAX_REPRESENTABLE_TIMESTAMP_MS = Date.parse('9999-12-31T23:59:59.999Z');

/** Canonical timestamp bounded to the strict four-digit-year grammar accepted by parseIsoTimestamp. */
export function isoTimestampAtMs(ms: number): string {
  const clamped = Math.min(
    Math.max(ms, MIN_REPRESENTABLE_TIMESTAMP_MS),
    MAX_REPRESENTABLE_TIMESTAMP_MS,
  );
  return new Date(clamped).toISOString();
}
