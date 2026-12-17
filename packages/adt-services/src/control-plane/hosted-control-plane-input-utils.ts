import { hostedControlPlaneError } from './hosted-control-plane-types';
import { assertBoundedHostedControlPlaneInput } from './hosted-control-plane-validation';
import { assertExactKeys, assertRecord } from './validate-core';

const HEX_64 = /^[0-9a-f]{64}$/u;

export function assertHostedDigest(value: unknown, path: string): string {
  if (typeof value !== 'string' || !HEX_64.test(value)) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_INVALID',
      `${path} must be a sha256 hex digest`,
    );
  }
  return value;
}

function assertHostedBoundedString(input: {
  readonly value: unknown;
  readonly path: string;
  readonly label: string;
  readonly maxBytes: number;
}): string {
  if (typeof input.value !== 'string' || input.value.trim() === '') {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_INVALID',
      `${input.path} must be a non-empty ${input.label}`,
    );
  }
  if (Buffer.byteLength(input.value, 'utf8') > input.maxBytes) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_TOO_LARGE',
      `${input.path} exceeds the bounded ${input.label} length`,
    );
  }
  return input.value;
}

export function assertHostedBoundedId(value: unknown, path: string): string {
  return assertHostedBoundedString({
    value,
    path,
    label: 'identifier',
    maxBytes: 128,
  });
}

export function assertHostedCredential(value: unknown, path: string): string {
  return assertHostedBoundedString({
    value,
    path,
    label: 'credential',
    maxBytes: 256,
  });
}

function invalidHostedInput(path: string, message: string): never {
  hostedControlPlaneError(
    'HOSTED_CONTRACT_INPUT_INVALID',
    `${path}: ${message}`,
  );
}

function assertHostedShape(
  input: unknown,
  path: string,
): Record<string, unknown> {
  try {
    assertRecord(input, path);
  } catch {
    invalidHostedInput(path, 'must be a plain object');
  }
  return input;
}

function assertRequiredKeys(
  input: Record<string, unknown>,
  keys: readonly string[],
  optionalKeys: readonly string[],
  path: string,
): void {
  const optional = new Set(optionalKeys);
  for (const key of keys) {
    if (optional.has(key)) continue;
    if (!Object.prototype.hasOwnProperty.call(input, key)) {
      invalidHostedInput(path, `missing required field ${key}`);
    }
  }
}

export function assertHostedExactShape(
  input: unknown,
  keys: readonly string[],
  path: string,
  optionalKeys: readonly string[] = [],
): Record<string, unknown> {
  const record = assertHostedShape(input, path);
  try {
    assertExactKeys(record, keys, path);
  } catch {
    invalidHostedInput(
      path,
      'contains a field outside its strict operation shape',
    );
  }
  assertRequiredKeys(record, keys, optionalKeys, path);
  return record;
}

export function assertHostedOperationInput(
  input: unknown,
  keys: readonly string[],
  path: string,
  optionalKeys: readonly string[] = [],
): Record<string, unknown> {
  assertBoundedHostedControlPlaneInput(input, path);
  return assertHostedExactShape(input, keys, path, optionalKeys);
}
