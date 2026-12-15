import { hasCustomArrayProperty } from './array-properties';
import { contractError } from './contract-error';
import { parseIsoTimestamp } from './iso-timestamp';

export { contractError, parseIsoTimestamp };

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

function assertDataPropertiesOnly(value: object, path: string): void {
  for (const descriptor of Object.values(
    Object.getOwnPropertyDescriptors(value),
  )) {
    if (descriptor.get !== undefined || descriptor.set !== undefined) {
      contractError(
        'CP_CONTRACT_ACCESSOR_PROPERTY',
        `${path} must contain deterministic data properties, not accessors.`,
      );
    }
  }
}

function assertArrayDataPropertiesOnly(
  value: readonly unknown[],
  path: string,
): void {
  assertDataPropertiesOnly(value, path);
  if (!hasCustomArrayProperty(value)) return;
  contractError(
    'CP_CONTRACT_ARRAY_CUSTOM_PROPERTY',
    `${path} must not carry custom array properties.`,
  );
}

export function assertRecord(
  value: unknown,
  path: string,
  code = 'CP_CONTRACT_EXPECTED_OBJECT',
): asserts value is Record<string, unknown> {
  if (!isRecord(value)) {
    contractError(code, `${path} must be a plain object.`);
  }
  assertDataPropertiesOnly(value, path);
}

export function assertExactKeys(
  value: Record<string, unknown>,
  allowedKeys: readonly string[],
  path: string,
): void {
  const allowed = new Set(allowedKeys);
  for (const key of Object.getOwnPropertyNames(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor?.enumerable) {
      contractError(
        'CP_CONTRACT_NON_ENUMERABLE_FIELD',
        `${path} must contain enumerable data fields matching its serialized form.`,
      );
    }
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

export function ownFieldValue(
  value: Record<string, unknown>,
  key: string,
): unknown {
  return Object.getOwnPropertyDescriptor(value, key)?.value;
}

function requiredField<T>(validate: FieldValidator<T>) {
  return (value: Record<string, unknown>, key: string, path: string): T =>
    validate(ownFieldValue(value, key), fieldPath(key, path));
}

function optionalField<T>(validate: FieldValidator<T>) {
  return (
    value: Record<string, unknown>,
    key: string,
    path: string,
  ): T | undefined => {
    const field = ownFieldValue(value, key);
    if (field === undefined) return undefined;
    return validate(field, fieldPath(key, path));
  };
}

function recordValue(field: unknown, path: string): Record<string, unknown> {
  assertRecord(field, path);
  return field;
}

export function assertPlainDataArray(
  field: unknown,
  path: string,
): asserts field is unknown[] {
  if (!Array.isArray(field)) {
    contractError('CP_CONTRACT_EXPECTED_ARRAY', `${path} must be an array.`);
  }
  if (Object.getPrototypeOf(field) !== Array.prototype) {
    contractError(
      'CP_CONTRACT_NON_PLAIN_ARRAY',
      `${path} must be a plain data array.`,
    );
  }
  assertArrayDataPropertiesOnly(field, path);
  for (let index = 0; index < field.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(field, index)) {
      contractError(
        'CP_CONTRACT_SPARSE_ARRAY',
        `${path} must not contain missing array indices.`,
      );
    }
  }
}

function arrayValue(field: unknown, path: string): unknown[] {
  assertPlainDataArray(field, path);
  return field;
}

function nonEmptyArrayValue(field: unknown, path: string): unknown[] {
  const items = arrayValue(field, path);
  if (items.length === 0) {
    contractError(
      'CP_CONTRACT_EMPTY_ARRAY',
      `${path} must declare at least one entry.`,
    );
  }
  return items;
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
export const requireNonEmptyArrayField = requiredField(nonEmptyArrayValue);
export const optionalArrayField = optionalField(arrayValue);
export const requireStringField = requiredField(nonEmptyStringValue);
export const optionalStringField = optionalField(nonEmptyStringValue);
export const requirePositiveIntegerField = requiredField(positiveIntegerValue);
export const optionalPositiveIntegerField = optionalField(positiveIntegerValue);

function timestampValue(field: unknown, path: string): string {
  const timestamp = nonEmptyStringValue(field, path);
  parseIsoTimestamp(timestamp, path);
  return timestamp;
}

export const requireTimestampField = requiredField(timestampValue);
export const optionalTimestampField = optionalField(timestampValue);

export function enumValue<T extends string>(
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
  const field = ownFieldValue(value, key);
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
