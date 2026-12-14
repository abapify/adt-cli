import { createHash } from 'node:crypto';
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

function assertArrayJsonValue(
  value: readonly unknown[],
  context: CanonicalizationContext,
): void {
  context.seen.add(value);
  for (let index = 0; index < value.length; index += 1) {
    if (!(index in value)) {
      failCanonical(
        'CP_CANONICAL_UNDEFINED_VALUE',
        `Sparse array slot at ${context.path}/${index} is not JSON-compatible.`,
      );
    }
    assertJsonValue(value[index], childContext(context, index));
  }
  context.seen.delete(value);
}

function assertObjectJsonValue(
  value: JsonObject,
  context: CanonicalizationContext,
): void {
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

function canonicalizeValue(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeValue(item)).join(',')}]`;
  }
  const objectValue = value as JsonObject;
  const entries = Object.keys(objectValue)
    .sort()
    .map(
      (key) => `${JSON.stringify(key)}:${canonicalizeValue(objectValue[key])}`,
    );
  return `{${entries.join(',')}}`;
}

/** Validate JSON-compatible contract data and return deterministic canonical JSON. */
export function canonicalizeControlPlaneJson(value: unknown): string {
  assertJsonValue(value, { path: '$', seen: new Set<object>() });
  return canonicalizeValue(value);
}

/** SHA-256 hex digest over canonical UTF-8 JSON bytes. */
export function digestControlPlaneJson(value: unknown): string {
  return createHash('sha256')
    .update(canonicalizeControlPlaneJson(value), 'utf8')
    .digest('hex');
}
