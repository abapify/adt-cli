import { ControlPlaneContractError } from './types';

export function contractError(code: string, message: string): never {
  throw new ControlPlaneContractError(code, message);
}

function hasPlainObjectPrototype(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  if (prototype === Object.prototype) return true;
  return prototype === null;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object') return false;
  if (value === null) return false;
  if (Array.isArray(value)) return false;
  return hasPlainObjectPrototype(value);
}

export function assertRecord(
  value: unknown,
  path: string,
  code = 'CP_CONTRACT_EXPECTED_OBJECT',
): asserts value is Record<string, unknown> {
  if (!isRecord(value)) {
    contractError(code, `${path} must be a plain object.`);
  }
}

export function assertExactKeys(
  value: Record<string, unknown>,
  allowedKeys: readonly string[],
  path: string,
): void {
  const allowed = new Set(allowedKeys);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      contractError(
        'CP_CONTRACT_UNKNOWN_FIELD',
        `${path} contains a field not recognized by strict v1 validation.`,
      );
    }
  }
}

type FieldValidator<T> = (field: unknown, path: string) => T;

function fieldPath(key: string, path: string): string {
  return `${path}.${key}`;
}

function requiredField<T>(validate: FieldValidator<T>) {
  return (value: Record<string, unknown>, key: string, path: string): T =>
    validate(value[key], fieldPath(key, path));
}

function optionalField<T>(validate: FieldValidator<T>) {
  return (
    value: Record<string, unknown>,
    key: string,
    path: string,
  ): T | undefined => {
    const field = value[key];
    if (field === undefined) return undefined;
    return validate(field, fieldPath(key, path));
  };
}

function recordValue(field: unknown, path: string): Record<string, unknown> {
  assertRecord(field, path);
  return field;
}

function arrayValue(field: unknown, path: string): unknown[] {
  if (!Array.isArray(field)) {
    contractError('CP_CONTRACT_EXPECTED_ARRAY', `${path} must be an array.`);
  }
  return field;
}

function nonEmptyStringValue(field: unknown, path: string): string {
  if (typeof field !== 'string') {
    contractError(
      'CP_CONTRACT_EXPECTED_NON_EMPTY_STRING',
      `${path} must be a non-empty string.`,
    );
  }
  if (field.trim() === '') {
    contractError(
      'CP_CONTRACT_EXPECTED_NON_EMPTY_STRING',
      `${path} must be a non-empty string.`,
    );
  }
  return field;
}

function positiveIntegerValue(field: unknown, path: string): number {
  if (!Number.isSafeInteger(field)) {
    contractError(
      'CP_CONTRACT_EXPECTED_POSITIVE_INTEGER',
      `${path} must be a positive safe integer.`,
    );
  }
  if ((field as number) <= 0) {
    contractError(
      'CP_CONTRACT_EXPECTED_POSITIVE_INTEGER',
      `${path} must be a positive safe integer.`,
    );
  }
  return field as number;
}

export const requireRecordField = requiredField(recordValue);
export const optionalRecordField = optionalField(recordValue);
export const requireArrayField = requiredField(arrayValue);
export const optionalArrayField = optionalField(arrayValue);
export const requireStringField = requiredField(nonEmptyStringValue);
export const optionalStringField = optionalField(nonEmptyStringValue);
export const requirePositiveIntegerField = requiredField(positiveIntegerValue);
export const optionalPositiveIntegerField = optionalField(positiveIntegerValue);

const ISO_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/u;

export function parseIsoTimestamp(value: string, path: string): number {
  if (!ISO_TIMESTAMP_PATTERN.test(value)) {
    contractError(
      'CP_CONTRACT_INVALID_TIMESTAMP',
      `${path} must be an ISO-8601 timestamp with an explicit offset.`,
    );
  }
  const time = Date.parse(value);
  if (!Number.isFinite(time)) {
    contractError(
      'CP_CONTRACT_INVALID_TIMESTAMP',
      `${path} must be a valid ISO-8601 timestamp.`,
    );
  }
  return time;
}

function timestampValue(field: unknown, path: string): string {
  const timestamp = nonEmptyStringValue(field, path);
  parseIsoTimestamp(timestamp, path);
  return timestamp;
}

export const requireTimestampField = requiredField(timestampValue);
export const optionalTimestampField = optionalField(timestampValue);

function enumValue<T extends string>(
  field: unknown,
  path: string,
  allowed: readonly T[],
): T {
  const value = nonEmptyStringValue(field, path);
  if (!allowed.includes(value as T)) {
    contractError(
      'CP_CONTRACT_UNSUPPORTED_ENUM_VALUE',
      `${path} is outside the supported v1 value set.`,
    );
  }
  return value as T;
}

export function requireEnumField<T extends string>(
  value: Record<string, unknown>,
  key: string,
  path: string,
  allowed: readonly T[],
): T {
  return requiredField((field, fieldPathValue) =>
    enumValue(field, fieldPathValue, allowed),
  )(value, key, path);
}

export function optionalEnumField<T extends string>(
  value: Record<string, unknown>,
  key: string,
  path: string,
  allowed: readonly T[],
): T | undefined {
  const field = value[key];
  if (field === undefined) return undefined;
  return enumValue(field, fieldPath(key, path), allowed);
}

export function requireStringArray(
  value: unknown,
  path: string,
): readonly string[] {
  if (!Array.isArray(value)) {
    contractError(
      'CP_CONTRACT_EXPECTED_ARRAY',
      `${path} must be an array of non-empty strings.`,
    );
  }
  return Object.freeze(
    value.map((item, index) => {
      if (typeof item !== 'string' || item.trim() === '') {
        contractError(
          'CP_CONTRACT_EXPECTED_NON_EMPTY_STRING',
          `${path}/${index} must be a non-empty string.`,
        );
      }
      return item;
    }),
  );
}

export function assertNoDuplicateValues(
  values: readonly string[],
  path: string,
): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      contractError(
        'CP_CONTRACT_DUPLICATE_VALUE',
        `${path} contains a duplicate value.`,
      );
    }
    seen.add(value);
  }
}
