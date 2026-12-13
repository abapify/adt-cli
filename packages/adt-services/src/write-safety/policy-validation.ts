import { parseWriteSafetyDenyAction } from './policy-deny-actions';
import {
  DEFAULT_WRITE_SAFETY_POLICY,
  WRITE_SAFETY_POLICY_SCHEMA_VERSION,
  WriteSafetyPolicyError,
  type ResolvedWriteSafetyPolicy,
  type WriteSafetyPolicy,
} from './policy-types';

const UNKNOWN_OPERATION_POLICIES = ['deny-unless-read-shaped', 'deny'] as const;

const BOOLEAN_POLICY_KEYS = [
  'readOnly',
  'allowWrites',
  'allowActivation',
  'allowTransportMutation',
  'allowDestructiveDelete',
  'allowExternalSideEffects',
] as const;

const ARRAY_POLICY_KEYS = [
  'allowObjectTypes',
  'denyObjectTypes',
  'allowPackagePatterns',
  'denyPackagePatterns',
  'allowTransports',
  'denyTransports',
] as const;

type BooleanPolicyKey = (typeof BOOLEAN_POLICY_KEYS)[number];
type ArrayPolicyKey = (typeof ARRAY_POLICY_KEYS)[number];

export const normalizeSapIdentifier = (value: string): string =>
  value.trim().toUpperCase();

export const matchesExactNormalizedValue = (
  pattern: string,
  value: string,
): boolean => normalizeSapIdentifier(pattern) === normalizeSapIdentifier(value);

function failPolicy(message: string): never {
  throw new WriteSafetyPolicyError(message);
}

type PackagePatternShape =
  'empty' | 'exact' | 'trailing-prefix-wildcard' | 'unsupported';

const VALID_PACKAGE_PATTERN_SHAPES: readonly PackagePatternShape[] = [
  'exact',
  'trailing-prefix-wildcard',
];

function classifyPackagePattern(normalized: string): PackagePatternShape {
  if (normalized.length === 0) return 'empty';
  if (!normalized.includes('*')) return 'exact';
  if (/^[^*]+\*$/u.test(normalized)) return 'trailing-prefix-wildcard';
  return 'unsupported';
}

function assertValidPackagePattern(pattern: string): void {
  const shape = classifyPackagePattern(normalizeSapIdentifier(pattern));
  if (!VALID_PACKAGE_PATTERN_SHAPES.includes(shape)) {
    failPolicy(
      `Unsupported package pattern "${pattern}". Use an exact package or one trailing prefix wildcard such as Z*.`,
    );
  }
}

function validateSchemaVersion(policy: WriteSafetyPolicy): void {
  if (
    policy.schemaVersion !== undefined &&
    policy.schemaVersion !== WRITE_SAFETY_POLICY_SCHEMA_VERSION
  ) {
    failPolicy(
      `Unsupported write-safety policy schema version "${policy.schemaVersion}".`,
    );
  }
}

function validateBooleanFields(policy: WriteSafetyPolicy): void {
  for (const key of BOOLEAN_POLICY_KEYS) {
    if (policy[key] !== undefined && typeof policy[key] !== 'boolean') {
      failPolicy(`Write-safety policy field ${key} must be a boolean.`);
    }
  }
}

function validateArrayValue(key: ArrayPolicyKey, value: unknown): void {
  if (typeof value !== 'string' || normalizeSapIdentifier(value) === '') {
    failPolicy(
      `Write-safety policy field ${key} must contain non-empty strings.`,
    );
  }
}

function validateArrayField(
  policy: WriteSafetyPolicy,
  key: ArrayPolicyKey,
): void {
  const values = policy[key];
  if (values === undefined) return;
  if (!Array.isArray(values)) {
    failPolicy(`Write-safety policy field ${key} must be an array.`);
  }
  for (const value of values) {
    validateArrayValue(key, value);
  }
}

function validateArrayFields(policy: WriteSafetyPolicy): void {
  for (const key of ARRAY_POLICY_KEYS) {
    validateArrayField(policy, key);
  }
}

function validatePackagePatterns(policy: WriteSafetyPolicy): void {
  const patterns = [
    ...(policy.allowPackagePatterns ?? []),
    ...(policy.denyPackagePatterns ?? []),
  ];
  for (const pattern of patterns) {
    assertValidPackagePattern(pattern);
  }
}

function validateDenyActions(policy: WriteSafetyPolicy): void {
  const values = policy.denyActions;
  if (values === undefined) return;
  if (!Array.isArray(values)) {
    failPolicy('Write-safety policy field denyActions must be an array.');
  }
  for (const value of values) {
    if (typeof value !== 'string') {
      failPolicy(
        'Write-safety policy field denyActions must contain non-empty strings.',
      );
    }
    parseWriteSafetyDenyAction(value);
  }
}

function validateUnknownOperations(policy: WriteSafetyPolicy): void {
  const unknownOperations =
    policy.unknownOperations ?? DEFAULT_WRITE_SAFETY_POLICY.unknownOperations;
  if (
    !UNKNOWN_OPERATION_POLICIES.some((option) => option === unknownOperations)
  ) {
    failPolicy(`Unsupported unknownOperations policy "${unknownOperations}".`);
  }
}

function validatePolicyDocument(
  policy: unknown,
): asserts policy is WriteSafetyPolicy {
  if (policy === null || typeof policy !== 'object' || Array.isArray(policy)) {
    failPolicy('Write-safety policy must be a non-null object.');
  }
}

function validatePolicy(policy: WriteSafetyPolicy): void {
  validateSchemaVersion(policy);
  validateBooleanFields(policy);
  validateArrayFields(policy);
  validatePackagePatterns(policy);
  validateDenyActions(policy);
  validateUnknownOperations(policy);
}

const normalizeValues = (values: readonly string[]): readonly string[] =>
  Object.freeze(values.map(normalizeSapIdentifier));

const resolveBooleanField = (
  policy: WriteSafetyPolicy,
  key: BooleanPolicyKey,
): boolean => policy[key] ?? DEFAULT_WRITE_SAFETY_POLICY[key];

const resolveArrayField = (
  policy: WriteSafetyPolicy,
  key: ArrayPolicyKey,
): readonly string[] =>
  normalizeValues(policy[key] ?? DEFAULT_WRITE_SAFETY_POLICY[key]);

/** Validate and merge a partial policy over the safe default posture. */
export function resolveWriteSafetyPolicy(
  policy: WriteSafetyPolicy = {},
): ResolvedWriteSafetyPolicy {
  validatePolicyDocument(policy);
  validatePolicy(policy);
  return Object.freeze({
    schemaVersion: WRITE_SAFETY_POLICY_SCHEMA_VERSION,
    readOnly: resolveBooleanField(policy, 'readOnly'),
    allowWrites: resolveBooleanField(policy, 'allowWrites'),
    allowActivation: resolveBooleanField(policy, 'allowActivation'),
    allowTransportMutation: resolveBooleanField(
      policy,
      'allowTransportMutation',
    ),
    allowDestructiveDelete: resolveBooleanField(
      policy,
      'allowDestructiveDelete',
    ),
    allowExternalSideEffects: resolveBooleanField(
      policy,
      'allowExternalSideEffects',
    ),
    allowObjectTypes: resolveArrayField(policy, 'allowObjectTypes'),
    denyObjectTypes: resolveArrayField(policy, 'denyObjectTypes'),
    allowPackagePatterns: resolveArrayField(policy, 'allowPackagePatterns'),
    denyPackagePatterns: resolveArrayField(policy, 'denyPackagePatterns'),
    allowTransports: resolveArrayField(policy, 'allowTransports'),
    denyTransports: resolveArrayField(policy, 'denyTransports'),
    denyActions: Object.freeze(
      (policy.denyActions ?? DEFAULT_WRITE_SAFETY_POLICY.denyActions).map(
        (rule) => rule.trim(),
      ),
    ),
    unknownOperations:
      policy.unknownOperations ?? DEFAULT_WRITE_SAFETY_POLICY.unknownOperations,
  });
}

/**
 * Deterministic package matcher: exact match or a single trailing prefix
 * wildcard such as `Z*`, after case normalization. This is not regex matching.
 */
export function matchesWriteSafetyPackagePattern(
  pattern: string,
  packageName: string,
): boolean {
  assertValidPackagePattern(pattern);
  const normalizedPattern = normalizeSapIdentifier(pattern);
  const normalizedPackage = normalizeSapIdentifier(packageName);
  if (normalizedPattern.endsWith('*')) {
    return normalizedPackage.startsWith(normalizedPattern.slice(0, -1));
  }
  return normalizedPackage === normalizedPattern;
}
