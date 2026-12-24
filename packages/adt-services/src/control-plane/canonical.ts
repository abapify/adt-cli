import { createHash } from 'node:crypto';
import { hasCustomArrayProperty } from './array-properties';
import { ControlPlaneContractError } from './types';

type JsonObject = Record<string, unknown>;

function failCanonical(code: string, message: string): never {
  throw new ControlPlaneContractError(code, message);
}

function hasPlainPrototype(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  if (prototype === Object.prototype) return true;
  return prototype === null;
}

function isPlainObject(value: unknown): value is JsonObject {
  if (typeof value !== 'object') return false;
  if (value === null) return false;
  if (Array.isArray(value)) return false;
  return hasPlainPrototype(value);
}

const JSON_SCALAR_TYPES = new Set(['string', 'boolean']);

function isJsonScalarType(type: string): boolean {
  return JSON_SCALAR_TYPES.has(type);
}

function assertScalarJsonValue(value: unknown, path: string): boolean {
  if (value === null) return true;
  if (isJsonScalarType(typeof value)) return true;
  if (typeof value !== 'number') return false;
  if (!Number.isFinite(value)) {
    failCanonical(
      'CP_CANONICAL_NON_FINITE_NUMBER',
      `Non-finite number at ${path} is not JSON-compatible.`,
    );
  }
  return true;
}

function unsupportedTypeCode(type: string): string {
  if (type === 'undefined') return 'CP_CANONICAL_UNDEFINED_VALUE';
  return 'CP_CANONICAL_UNSUPPORTED_TYPE';
}

function assertSupportedJsonType(value: unknown, path: string): void {
  const type = typeof value;
  if (type === 'object') return;
  failCanonical(
    unsupportedTypeCode(type),
    `${type} value at ${path} is not JSON-compatible.`,
  );
}

interface CanonicalizationContext {
  readonly path: string;
  readonly seen: Set<object>;
}

function childContext(
  context: CanonicalizationContext,
  segment: string | number,
): CanonicalizationContext {
  return { path: `${context.path}/${segment}`, seen: context.seen };
}

function assertDataPropertiesOnly(value: object, path: string): void {
  for (const descriptor of Object.values(
    Object.getOwnPropertyDescriptors(value),
  )) {
    if (descriptor.get !== undefined || descriptor.set !== undefined) {
      failCanonical(
        'CP_CANONICAL_ACCESSOR_PROPERTY',
        `Accessor property at ${path} is not deterministic JSON-compatible data.`,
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
  failCanonical(
    'CP_CANONICAL_ARRAY_CUSTOM_PROPERTY',
    `Custom array property at ${path} is not deterministic JSON-compatible data.`,
  );
}

function assertArrayJsonValue(
  value: readonly unknown[],
  context: CanonicalizationContext,
): void {
  if (Object.getPrototypeOf(value) !== Array.prototype) {
    failCanonical(
      'CP_CANONICAL_NON_PLAIN_ARRAY',
      `Non-plain array at ${context.path} is not deterministic JSON-compatible data.`,
    );
  }
  assertArrayDataPropertiesOnly(value, context.path);
  context.seen.add(value);
  for (let index = 0; index < value.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(value, index)) {
      failCanonical(
        'CP_CANONICAL_UNDEFINED_VALUE',
        `Sparse array slot at ${context.path}/${index} is not JSON-compatible.`,
      );
    }
    assertJsonValue(value.at(index), childContext(context, index));
  }
  context.seen.delete(value);
}

function assertObjectJsonValue(
  value: JsonObject,
  context: CanonicalizationContext,
): void {
  assertDataPropertiesOnly(value, context.path);
  context.seen.add(value);
  for (const [key, item] of Object.entries(value)) {
    assertJsonValue(item, childContext(context, key));
  }
  context.seen.delete(value);
}

function assertJsonValue(
  value: unknown,
  context: CanonicalizationContext,
): void {
  if (assertScalarJsonValue(value, context.path)) return;
  assertSupportedJsonType(value, context.path);

  const objectValue = value as object;
  if (context.seen.has(objectValue)) {
    failCanonical(
      'CP_CANONICAL_CYCLE',
      `Cyclic object graph at ${context.path} cannot be canonicalized.`,
    );
  }
  if (Array.isArray(value)) {
    assertArrayJsonValue(value, context);
    return;
  }
  if (!isPlainObject(value)) {
    failCanonical(
      'CP_CANONICAL_NON_PLAIN_OBJECT',
      `Non-plain object at ${context.path} is not JSON-compatible contract data.`,
    );
  }
  assertObjectJsonValue(value, context);
}

function ownDataPropertyValue(objectValue: JsonObject, key: string): unknown {
  return Object.getOwnPropertyDescriptor(objectValue, key)?.value;
}

function canonicalizeScalar(value: unknown): string | undefined {
  if (value === null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') return JSON.stringify(value);
  return undefined;
}

function canonicalizeArray(value: readonly unknown[]): string {
  const serialized: string[] = [];
  for (let index = 0; index < value.length; index += 1) {
    serialized.push(canonicalizeValue(value.at(index)));
  }
  return `[${serialized.join(',')}]`;
}

function canonicalizeObject(objectValue: JsonObject): string {
  const entries = Object.keys(objectValue)
    .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))
    .map((key) => {
      const propertyValue = ownDataPropertyValue(objectValue, key);
      return `${JSON.stringify(key)}:${canonicalizeValue(propertyValue)}`;
    });
  return `{${entries.join(',')}}`;
}

function canonicalizeValue(value: unknown): string {
  const scalar = canonicalizeScalar(value);
  if (scalar !== undefined) return scalar;
  if (Array.isArray(value)) return canonicalizeArray(value);
  return canonicalizeObject(value as JsonObject);
}

/** Validate JSON-compatible contract data and return deterministic canonical JSON. */
export function canonicalizeControlPlaneJson(value: unknown): string {
  assertJsonValue(value, { path: '$', seen: new Set<object>() });
  return canonicalizeValue(value);
}

/** Deterministic UTF-16 code-unit ordering for canonical JSON strings. */
export function compareControlPlaneCanonicalJson(
  left: string,
  right: string,
): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

/** SHA-256 hex digest over canonical UTF-8 JSON bytes. */
export function digestControlPlaneJson(value: unknown): string {
  const canonicalJson = canonicalizeControlPlaneJson(value);
  // codeql[js/insufficient-password-hash] canonical JSON integrity digest, never password hashing
  return createHash('sha256').update(canonicalJson, 'utf8').digest('hex');
}
