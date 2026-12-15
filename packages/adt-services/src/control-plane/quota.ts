import { WRITE_SAFETY_MUTATION_ENTRIES } from '../write-safety/inventory';
import {
  CONTROL_PLANE_QUOTA_DIMENSIONS,
  CONTROL_PLANE_QUOTA_MODES,
  CONTROL_PLANE_QUOTA_SCHEMA_VERSION,
  CONTROL_PLANE_RUNTIME_SURFACES,
  type ControlPlaneQuotaDimension,
  type ControlPlaneQuotaDimensionPolicy,
  type ControlPlaneQuotaPayload,
  type ControlPlaneRuntimeSurface,
  type ControlPlaneWeightedOperationCost,
} from './types';
import {
  validateEnumArray,
  validateSurfacesForDimension,
} from './payload-shared';
import {
  assertExactKeys,
  assertNoDuplicateValues,
  assertRecord,
  contractError,
  optionalPositiveIntegerField,
  requireArrayField,
  requireEnumField,
  requireNonEmptyArrayField,
  requirePositiveIntegerField,
  requireStringField,
} from './validate-core';

const QUOTA_DIMENSION_SURFACES: ReadonlyMap<
  ControlPlaneQuotaDimension,
  readonly ControlPlaneRuntimeSurface[]
> = new Map([
  ['invocation_dispatch', ['cli', 'mcp_stdio', 'mcp_http', 'sdk', 'rest']],
  ['sap_network_start', ['cli', 'mcp_stdio', 'mcp_http', 'sdk', 'rest']],
  ['mutation_dispatch', ['cli', 'mcp_stdio', 'mcp_http', 'sdk', 'rest']],
  ['sap_concurrency', ['cli', 'mcp_stdio', 'mcp_http', 'sdk', 'rest']],
  ['session_concurrency', ['mcp_http']],
  ['control_plane_api_operation', ['control_plane_api']],
]);

function quotaDimensionSurfaces(
  dimension: ControlPlaneQuotaDimension,
): readonly ControlPlaneRuntimeSurface[] {
  const surfaces = QUOTA_DIMENSION_SURFACES.get(dimension);
  if (surfaces === undefined) {
    contractError(
      'CP_CONTRACT_UNKNOWN_DIMENSION',
      'Quota dimension has no supported v1 surface applicability mapping.',
    );
  }
  return surfaces;
}

const INSTANTANEOUS_QUOTA_DIMENSIONS: ReadonlySet<ControlPlaneQuotaDimension> =
  new Set(['sap_concurrency', 'session_concurrency']);

interface QuotaDimensionShape {
  readonly dimension: ControlPlaneQuotaDimension;
  readonly mode: ControlPlaneQuotaDimensionPolicy['mode'];
  readonly limit?: number;
  readonly windowSeconds?: number;
  readonly localAllocation?: number;
}

function isInstantaneousQuotaDimension(
  dimension: ControlPlaneQuotaDimension,
): boolean {
  return INSTANTANEOUS_QUOTA_DIMENSIONS.has(dimension);
}

function requiresQuotaWindow(shape: QuotaDimensionShape): boolean {
  if (isInstantaneousQuotaDimension(shape.dimension)) return false;
  return shape.mode !== 'disabled';
}

function validateQuotaWindow(shape: QuotaDimensionShape, path: string): void {
  if (shape.windowSeconds === undefined) {
    validateMissingQuotaWindow(shape, path);
    return;
  }
  if (isInstantaneousQuotaDimension(shape.dimension)) {
    contractError(
      'CP_CONTRACT_UNEXPECTED_WINDOW',
      `${path}.windowSeconds is invalid for instantaneous lease dimensions.`,
    );
  }
}

function validateMissingQuotaWindow(
  shape: QuotaDimensionShape,
  path: string,
): void {
  if (!requiresQuotaWindow(shape)) return;
  contractError(
    'CP_CONTRACT_MISSING_WINDOW',
    `${path}.windowSeconds is required for a windowed quota dimension.`,
  );
}

function localAllocationExceedsLimit(shape: QuotaDimensionShape): boolean {
  if (shape.limit === undefined) return false;
  if (shape.localAllocation === undefined) return false;
  return shape.localAllocation > shape.limit;
}

function validateMissingLocalAllocation(
  shape: QuotaDimensionShape,
  path: string,
): void {
  if (shape.mode !== 'bounded_local_approximation') return;
  contractError(
    'CP_CONTRACT_MISSING_LOCAL_ALLOCATION',
    `${path}.localAllocation is required for bounded local approximation.`,
  );
}

function validatePresentLocalAllocation(
  shape: QuotaDimensionShape,
  path: string,
): void {
  if (shape.mode !== 'bounded_local_approximation') {
    contractError(
      'CP_CONTRACT_UNEXPECTED_LOCAL_ALLOCATION',
      `${path}.localAllocation is valid only for bounded local approximation.`,
    );
  }
  if (localAllocationExceedsLimit(shape)) {
    contractError(
      'CP_CONTRACT_LOCAL_ALLOCATION_EXCEEDS_LIMIT',
      `${path}.localAllocation must not exceed limit.`,
    );
  }
}

function validateQuotaApproximation(
  shape: QuotaDimensionShape,
  path: string,
): void {
  if (shape.localAllocation === undefined) {
    validateMissingLocalAllocation(shape, path);
    return;
  }
  validatePresentLocalAllocation(shape, path);
}

function validateQuotaModeConsistency(
  shape: QuotaDimensionShape,
  path: string,
): void {
  if (shape.limit === undefined) {
    validateMissingQuotaLimit(shape, path);
  }
  validateQuotaWindow(shape, path);
  validateQuotaApproximation(shape, path);
}

function validateMissingQuotaLimit(
  shape: QuotaDimensionShape,
  path: string,
): void {
  if (shape.mode === 'disabled') return;
  contractError(
    'CP_CONTRACT_MISSING_QUOTA_LIMIT',
    `${path}.limit is required unless the dimension is intentionally disabled.`,
  );
}

function validateQuotaDimensionPolicy(
  value: unknown,
  path: string,
): ControlPlaneQuotaDimensionPolicy {
  assertRecord(value, path);
  assertExactKeys(
    value,
    [
      'dimension',
      'mode',
      'limit',
      'windowSeconds',
      'localAllocation',
      'surfaces',
    ],
    path,
  );
  const dimension = requireEnumField(
    value,
    'dimension',
    path,
    CONTROL_PLANE_QUOTA_DIMENSIONS,
  );
  const mode = requireEnumField(value, 'mode', path, CONTROL_PLANE_QUOTA_MODES);
  const limit = optionalPositiveIntegerField(value, 'limit', path);
  const windowSeconds = optionalPositiveIntegerField(
    value,
    'windowSeconds',
    path,
  );
  const localAllocation = optionalPositiveIntegerField(
    value,
    'localAllocation',
    path,
  );
  const surfaces = validateEnumArray(
    requireArrayField(value, 'surfaces', path),
    `${path}.surfaces`,
    CONTROL_PLANE_RUNTIME_SURFACES,
  );
  validateSurfacesForDimension(
    surfaces,
    dimension,
    quotaDimensionSurfaces(dimension),
    path,
  );
  validateQuotaModeConsistency(
    { dimension, mode, limit, windowSeconds, localAllocation },
    path,
  );
  return Object.freeze({
    dimension,
    mode,
    ...(limit === undefined ? {} : { limit }),
    ...(windowSeconds === undefined ? {} : { windowSeconds }),
    ...(localAllocation === undefined ? {} : { localAllocation }),
    surfaces,
  });
}

function validateWeightedCost(
  value: unknown,
  path: string,
): ControlPlaneWeightedOperationCost {
  assertRecord(value, path);
  assertExactKeys(value, ['inventoryEntryId', 'dimension', 'cost'], path);
  const inventoryEntryId = requireStringField(value, 'inventoryEntryId', path);
  const inventoryEntry = WRITE_SAFETY_MUTATION_ENTRIES.find(
    (entry) => entry.id === inventoryEntryId,
  );
  if (!inventoryEntry) {
    contractError(
      'CP_CONTRACT_UNKNOWN_INVENTORY_ENTRY',
      `${path}.inventoryEntryId must be an exact write-safety inventory entry.`,
    );
  }
  const dimension = requireEnumField(value, 'dimension', path, [
    'invocation_dispatch',
    'sap_network_start',
    'mutation_dispatch',
  ] as const);
  if (
    dimension === 'mutation_dispatch' &&
    inventoryEntry.riskClass === 'read'
  ) {
    contractError(
      'CP_CONTRACT_MUTATION_COST_ON_READ_OPERATION',
      `${path} cannot assign mutation-dispatch cost to an inventory entry classified as read.`,
    );
  }
  return Object.freeze({
    inventoryEntryId,
    dimension,
    cost: requirePositiveIntegerField(value, 'cost', path),
  });
}

export function validateQuotaPayload(input: unknown): ControlPlaneQuotaPayload {
  assertRecord(input, 'quotaPolicy');
  assertExactKeys(
    input,
    ['schemaVersion', 'profiles', 'weightedCosts'],
    'quotaPolicy',
  );
  const schemaVersion = requireStringField(
    input,
    'schemaVersion',
    'quotaPolicy',
  );
  if (schemaVersion !== CONTROL_PLANE_QUOTA_SCHEMA_VERSION) {
    contractError(
      'CP_CONTRACT_UNSUPPORTED_MAJOR_VERSION',
      'quotaPolicy schemaVersion is not a supported v1 contract.',
    );
  }
  const profiles = requireNonEmptyArrayField(
    input,
    'profiles',
    'quotaPolicy',
  ).map((profileValue, profileIndex) => {
    const path = `quotaPolicy.profiles/${profileIndex}`;
    assertRecord(profileValue, path);
    assertExactKeys(profileValue, ['profileId', 'dimensions'], path);
    const dimensions = requireNonEmptyArrayField(
      profileValue,
      'dimensions',
      path,
    ).map((dimension, dimensionIndex) =>
      validateQuotaDimensionPolicy(
        dimension,
        `${path}.dimensions/${dimensionIndex}`,
      ),
    );
    assertNoDuplicateValues(
      dimensions.map((dimension) => dimension.dimension),
      `${path}.dimensions`,
    );
    return Object.freeze({
      profileId: requireStringField(profileValue, 'profileId', path),
      dimensions: Object.freeze(dimensions),
    });
  });
  assertNoDuplicateValues(
    profiles.map((profile) => profile.profileId),
    'quotaPolicy.profiles',
  );
  const weightedCosts = requireArrayField(
    input,
    'weightedCosts',
    'quotaPolicy',
  ).map((cost, index) =>
    validateWeightedCost(cost, `quotaPolicy.weightedCosts/${index}`),
  );
  assertNoDuplicateValues(
    weightedCosts.map((cost) =>
      JSON.stringify([cost.inventoryEntryId, cost.dimension]),
    ),
    'quotaPolicy.weightedCosts',
  );
  return Object.freeze({
    schemaVersion: CONTROL_PLANE_QUOTA_SCHEMA_VERSION,
    profiles: Object.freeze(profiles),
    weightedCosts: Object.freeze(weightedCosts),
  });
}
