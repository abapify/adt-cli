/** Internal bounded scalar/collection validators shared by audit contract modules. */

import {
  CONTROL_PLANE_EVIDENCE_CLASSES,
  type ControlPlaneEvidenceClass,
} from './types';
import {
  assertPlainDataArray,
  contractError,
  requireEnumField,
} from './validate-core';

export const CONTROL_PLANE_AUDIT_STRING_MAX_LENGTH = 512;
export const CONTROL_PLANE_AUDIT_ARRAY_MAX_LENGTH = 64;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
const AUDIT_CODE_PATTERN = /^[A-Z][A-Z0-9_]{2,127}$/;

export function auditError(code: string, message: string): never {
  contractError(code, message);
}

export function requireBoundedString(
  value: unknown,
  path: string,
  maxLength = CONTROL_PLANE_AUDIT_STRING_MAX_LENGTH,
): string {
  if (typeof value !== 'string' || value.trim() === '') {
    contractError(
      'CP_AUDIT_EXPECTED_BOUNDED_STRING',
      `${path} must be a non-empty bounded string.`,
    );
  }
  if (value.length > maxLength) {
    contractError(
      'CP_AUDIT_STRING_TOO_LONG',
      `${path} exceeds the audit payload string bound.`,
    );
  }
  return value;
}

export function omitUndefinedProperties(
  input: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined),
  );
}

function optionalValue<T>(
  record: Record<string, unknown>,
  key: string,
  validate: (value: unknown) => T,
): T | undefined {
  const value = Object.getOwnPropertyDescriptor(record, key)?.value;
  if (value === undefined) return undefined;
  return validate(value);
}

export function optionalBoundedString(
  record: Record<string, unknown>,
  key: string,
  path: string,
  maxLength = CONTROL_PLANE_AUDIT_STRING_MAX_LENGTH,
): string | undefined {
  return optionalValue(record, key, (value) =>
    requireBoundedString(value, `${path}.${key}`, maxLength),
  );
}

export function requireBoundedStringField(
  record: Record<string, unknown>,
  key: string,
  path: string,
): string {
  return requireBoundedString(
    Object.getOwnPropertyDescriptor(record, key)?.value,
    `${path}.${key}`,
  );
}

function requireBooleanValue(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') {
    contractError('CP_AUDIT_EXPECTED_BOOLEAN', `${path} must be a boolean.`);
  }
  return value;
}

export function optionalBoolean(
  record: Record<string, unknown>,
  key: string,
  path: string,
): boolean | undefined {
  return optionalValue(record, key, (value) =>
    requireBooleanValue(value, `${path}.${key}`),
  );
}

function requirePresent<T>(
  value: T | undefined,
  code: string,
  message: string,
): T {
  if (value === undefined) contractError(code, message);
  return value;
}

function requiredField<T>(
  read: (
    record: Record<string, unknown>,
    key: string,
    path: string,
  ) => T | undefined,
  code: string,
  message: (path: string) => string,
): (record: Record<string, unknown>, key: string, path: string) => T {
  return (record, key, path) =>
    requirePresent(read(record, key, path), code, message(`${path}.${key}`));
}

export const requireBooleanField = requiredField(
  optionalBoolean,
  'CP_AUDIT_EXPECTED_BOOLEAN',
  (path) => `${path} must be a boolean.`,
);

export function optionalSafeInteger(
  record: Record<string, unknown>,
  key: string,
  path: string,
  minimum = 0,
): number | undefined {
  return optionalValue(record, key, (value) => {
    if (!Number.isSafeInteger(value) || (value as number) < minimum) {
      contractError(
        'CP_AUDIT_EXPECTED_SAFE_INTEGER',
        `${path}.${key} must be a bounded safe integer.`,
      );
    }
    return value as number;
  });
}

function optionalPatternStringField(
  pattern: RegExp,
  code: string,
  message: string,
  maxLength = CONTROL_PLANE_AUDIT_STRING_MAX_LENGTH,
): (
  record: Record<string, unknown>,
  key: string,
  path: string,
) => string | undefined {
  return (record, key, path) =>
    optionalValue(record, key, (value) => {
      const text = requireBoundedString(value, `${path}.${key}`, maxLength);
      if (!pattern.test(text)) {
        contractError(code, `${path}.${key} ${message}`);
      }
      return text;
    });
}

export const optionalDigest = optionalPatternStringField(
  SHA256_HEX_PATTERN,
  'CP_AUDIT_EXPECTED_SHA256_DIGEST',
  'must be a lowercase SHA-256 hex digest.',
);

export const requireDigestField = requiredField(
  optionalDigest,
  'CP_AUDIT_EXPECTED_SHA256_DIGEST',
  (path) => `${path} must be a lowercase SHA-256 hex digest.`,
);

export const optionalReasonCode = optionalPatternStringField(
  AUDIT_CODE_PATTERN,
  'CP_AUDIT_INVALID_REASON_CODE',
  'must be a bounded uppercase machine code.',
  128,
);

export function requireAction(
  record: Record<string, unknown>,
  path: string,
  allowed: readonly string[],
): string {
  const action = requireBoundedStringField(record, 'action', path);
  if (!allowed.includes(action)) {
    contractError(
      'CP_AUDIT_UNSUPPORTED_ACTION',
      `${path}.action is outside the supported v1 payload action set.`,
    );
  }
  return action;
}

export function requireEvidenceClass(
  record: Record<string, unknown>,
  path: string,
): ControlPlaneEvidenceClass {
  return requireEnumField(
    record,
    'evidenceClass',
    path,
    CONTROL_PLANE_EVIDENCE_CLASSES,
  );
}

export function boundedStringArray(
  value: unknown,
  path: string,
  maxItems = CONTROL_PLANE_AUDIT_ARRAY_MAX_LENGTH,
): readonly string[] {
  if (!Array.isArray(value) || value.length > maxItems) {
    contractError(
      'CP_AUDIT_ARRAY_BOUND_EXCEEDED',
      `${path} must be an array within the audit payload bound.`,
    );
  }
  assertPlainDataArray(value, path);
  return Object.freeze(
    value.map((item, index) => requireBoundedString(item, `${path}/${index}`)),
  );
}

export function optionalStringArrayField(
  record: Record<string, unknown>,
  key: string,
  path: string,
): readonly string[] | undefined {
  return optionalValue(record, key, (value) =>
    boundedStringArray(value, `${path}.${key}`),
  );
}
