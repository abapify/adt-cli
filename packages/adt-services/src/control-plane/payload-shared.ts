import { WRITE_SAFETY_MUTATION_ENTRIES } from '../write-safety/inventory';
import type {
  ControlPlaneCeilingDimension,
  ControlPlaneExactOperationRef,
  ControlPlaneQuotaDimension,
  ControlPlaneRuntimeSurface,
} from './types';
import {
  assertExactKeys,
  assertNoDuplicateValues,
  assertRecord,
  contractError,
  optionalArrayField,
  optionalStringField,
  requireEnumField,
  requireStringArray,
  requireStringField,
} from './validate-core';

const WRITE_SURFACES = ['cli', 'mcp', 'sdk', 'rest'] as const;

function findExactWriteSafetyBindings(
  surface: 'cli' | 'mcp' | 'sdk' | 'rest',
  operation: string,
  action?: string,
) {
  return WRITE_SAFETY_MUTATION_ENTRIES.filter((entry) =>
    entry.surfaceBindings.some(
      (binding) =>
        binding.surface === surface &&
        binding.operation === operation &&
        binding.action === action,
    ),
  );
}

export function findExactWriteSafetyBinding(
  surface: 'cli' | 'mcp' | 'sdk' | 'rest',
  operation: string,
  action?: string,
) {
  const matches = findExactWriteSafetyBindings(surface, operation, action);
  return matches.length === 1 ? matches[0] : undefined;
}

export function validateExactOperationRef(
  value: unknown,
  path: string,
): ControlPlaneExactOperationRef {
  assertRecord(value, path);
  assertExactKeys(value, ['surface', 'operation', 'action'], path);
  const surface = requireEnumField(value, 'surface', path, WRITE_SURFACES);
  const operation = requireStringField(value, 'operation', path);
  const action = optionalStringField(value, 'action', path);
  const matches = findExactWriteSafetyBindings(surface, operation, action);
  if (matches.length > 1) {
    contractError(
      'CP_CONTRACT_AMBIGUOUS_EXACT_OPERATION',
      `${path} must use an unambiguous exact write-safety inventory operation/action identity.`,
    );
  }
  if (matches.length === 0) {
    contractError(
      'CP_CONTRACT_UNKNOWN_EXACT_OPERATION',
      `${path} must use an exact write-safety inventory operation/action identity.`,
    );
  }
  return Object.freeze({ surface, operation, ...(action ? { action } : {}) });
}

export function optionalOperationRefs(
  value: Record<string, unknown>,
  key: string,
  path: string,
): readonly ControlPlaneExactOperationRef[] | undefined {
  const items = optionalArrayField(value, key, path);
  if (items === undefined) return undefined;
  return Object.freeze(
    items.map((item, index) =>
      validateExactOperationRef(item, `${path}.${key}/${index}`),
    ),
  );
}

export function validateExactSapIdentifiers(
  value: unknown,
  path: string,
): readonly string[] {
  const items = requireStringArray(value, path);
  for (const item of items) {
    if (item !== normalizeSapIdentifier(item)) {
      contractError(
        'CP_CONTRACT_NON_CANONICAL_IDENTIFIER',
        `${path} entries must already use normalized uppercase exact SAP identifier form.`,
      );
    }
  }
  return Object.freeze(items);
}

const REGEX_LIKE_PACKAGE_CHARACTERS = new Set([
  '[',
  ']',
  '.',
  '+',
  '?',
  '(',
  ')',
  '{',
  '}',
  '^',
  '|',
  '\\',
]);

function containsRegexLikePackageSyntax(value: string): boolean {
  return [...value].some((character) =>
    REGEX_LIKE_PACKAGE_CHARACTERS.has(character),
  );
}

export function validatePackagePatterns(
  value: unknown,
  path: string,
): readonly string[] {
  const patterns = validateExactSapIdentifiers(value, path);
  for (const pattern of patterns) {
    const wildcardCount = [...pattern].filter(
      (character) => character === '*',
    ).length;
    const literalPart = pattern.endsWith('*') ? pattern.slice(0, -1) : pattern;
    const validShape =
      wildcardCount === 0 ||
      (wildcardCount === 1 && pattern.endsWith('*') && literalPart.length > 0);
    if (!validShape || containsRegexLikePackageSyntax(literalPart)) {
      contractError(
        'CP_CONTRACT_INVALID_PACKAGE_PATTERN',
        `${path} entries must be exact package names or one trailing literal prefix wildcard.`,
      );
    }
  }
  return patterns;
}

function optionalMappedArrayField<T>(
  value: Record<string, unknown>,
  key: string,
  path: string,
  map: (items: unknown[], path: string) => T,
): T | undefined {
  const items = optionalArrayField(value, key, path);
  if (items === undefined) return undefined;
  return map(items, `${path}.${key}`);
}

export function optionalSapIdentifierField(
  value: Record<string, unknown>,
  key: string,
  path: string,
  packagePatterns = false,
): readonly string[] | undefined {
  return optionalMappedArrayField(value, key, path, (items, itemPath) =>
    packagePatterns
      ? validatePackagePatterns(items, itemPath)
      : validateExactSapIdentifiers(items, itemPath),
  );
}

export function validateEnumArray<T extends string>(
  value: unknown,
  path: string,
  allowed: readonly T[],
): readonly T[] {
  const strings = requireStringArray(value, path);
  for (const item of strings) {
    if (!allowed.includes(item as T)) {
      contractError(
        'CP_CONTRACT_UNSUPPORTED_ENUM_VALUE',
        `${path} contains a value outside the supported v1 set.`,
      );
    }
  }
  assertNoDuplicateValues(strings, path);
  return Object.freeze(strings as T[]);
}

export function optionalEnumArray<T extends string>(
  value: Record<string, unknown>,
  key: string,
  path: string,
  allowed: readonly T[],
): readonly T[] | undefined {
  return optionalMappedArrayField(value, key, path, (items, itemPath) =>
    validateEnumArray(items, itemPath, allowed),
  );
}

export function validateSurfacesForDimension(
  surfaces: readonly ControlPlaneRuntimeSurface[],
  dimension: ControlPlaneCeilingDimension | ControlPlaneQuotaDimension,
  supported: readonly ControlPlaneRuntimeSurface[],
  path: string,
): void {
  if (surfaces.length === 0) {
    contractError(
      'CP_CONTRACT_EMPTY_SURFACE_APPLICABILITY',
      `${path}.surfaces must declare at least one applicable surface.`,
    );
  }
  for (const surface of surfaces) {
    if (!supported.includes(surface)) {
      contractError(
        'CP_CONTRACT_INAPPLICABLE_SURFACE_DIMENSION',
        `${path}.surfaces contains a surface that dimension ${dimension} does not support.`,
      );
    }
  }
}

export function optionalStringArrayField(
  value: Record<string, unknown>,
  key: string,
  path: string,
): readonly string[] | undefined {
  return optionalMappedArrayField(value, key, path, requireStringArray);
}

export function normalizeSapIdentifier(value: string): string {
  return value.trim().toUpperCase();
}
