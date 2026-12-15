import {
  CONTROL_PLANE_CEILING_DIMENSIONS,
  CONTROL_PLANE_RUNTIME_SURFACES,
  CONTROL_PLANE_SERVER_CEILINGS_SCHEMA_VERSION,
  type ControlPlaneCeilingDimension,
  type ControlPlaneCeilingRule,
  type ControlPlaneRuntimeSurface,
  type ControlPlaneServerCeilingsPayload,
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

const WINDOWED_CEILING_DIMENSIONS: ReadonlySet<ControlPlaneCeilingDimension> =
  new Set([
    'edge_admission_rate',
    'invocation_dispatch',
    'sap_request_rate',
    'mutation_admission',
  ]);

const CEILING_DIMENSION_SURFACES: ReadonlyMap<
  ControlPlaneCeilingDimension,
  readonly ControlPlaneRuntimeSurface[]
> = new Map([
  ['edge_admission_rate', ['mcp_http', 'rest', 'control_plane_api']],
  ['invocation_dispatch', ['cli', 'mcp_stdio', 'mcp_http', 'sdk', 'rest']],
  ['sap_concurrency', ['cli', 'mcp_stdio', 'mcp_http', 'sdk', 'rest']],
  ['sap_request_rate', ['cli', 'mcp_stdio', 'mcp_http', 'sdk', 'rest']],
  ['session_concurrency', ['mcp_http']],
  ['queue_occupancy', ['cli', 'mcp_stdio', 'mcp_http', 'sdk', 'rest']],
  ['queue_wait', ['cli', 'mcp_stdio', 'mcp_http', 'sdk', 'rest']],
  ['mutation_admission', ['cli', 'mcp_stdio', 'mcp_http', 'sdk', 'rest']],
]);

function ceilingDimensionSurfaces(
  dimension: ControlPlaneCeilingDimension,
): readonly ControlPlaneRuntimeSurface[] {
  const surfaces = CEILING_DIMENSION_SURFACES.get(dimension);
  if (surfaces === undefined) {
    contractError(
      'CP_CONTRACT_UNKNOWN_DIMENSION',
      'Ceiling dimension has no supported v1 surface applicability mapping.',
    );
  }
  return surfaces;
}

function validateCeilingRule(
  value: unknown,
  path: string,
): ControlPlaneCeilingRule {
  assertRecord(value, path);
  assertExactKeys(
    value,
    ['dimension', 'limit', 'windowSeconds', 'surfaces'],
    path,
  );
  const dimension = requireEnumField(
    value,
    'dimension',
    path,
    CONTROL_PLANE_CEILING_DIMENSIONS,
  );
  const limit = requirePositiveIntegerField(value, 'limit', path);
  const windowSeconds = optionalPositiveIntegerField(
    value,
    'windowSeconds',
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
    ceilingDimensionSurfaces(dimension),
    path,
  );
  const windowed = WINDOWED_CEILING_DIMENSIONS.has(dimension);
  if (windowed && windowSeconds === undefined) {
    contractError(
      'CP_CONTRACT_MISSING_WINDOW',
      `${path}.windowSeconds is required for a windowed ceiling dimension.`,
    );
  }
  if (!windowed && windowSeconds !== undefined) {
    contractError(
      'CP_CONTRACT_UNEXPECTED_WINDOW',
      `${path}.windowSeconds is not valid for an instantaneous ceiling dimension.`,
    );
  }
  return Object.freeze({
    dimension,
    limit,
    ...(windowSeconds === undefined ? {} : { windowSeconds }),
    surfaces,
  });
}

export function validateServerCeilingsPayload(
  input: unknown,
): ControlPlaneServerCeilingsPayload {
  assertRecord(input, 'serverCeilings');
  assertExactKeys(input, ['schemaVersion', 'profiles'], 'serverCeilings');
  const schemaVersion = requireStringField(
    input,
    'schemaVersion',
    'serverCeilings',
  );
  if (schemaVersion !== CONTROL_PLANE_SERVER_CEILINGS_SCHEMA_VERSION) {
    contractError(
      'CP_CONTRACT_UNSUPPORTED_MAJOR_VERSION',
      'serverCeilings schemaVersion is not a supported v1 contract.',
    );
  }
  const profiles = requireNonEmptyArrayField(
    input,
    'profiles',
    'serverCeilings',
  ).map((profileValue, profileIndex) => {
    const path = `serverCeilings.profiles/${profileIndex}`;
    assertRecord(profileValue, path);
    assertExactKeys(profileValue, ['profileId', 'ceilings'], path);
    const ceilings = requireNonEmptyArrayField(
      profileValue,
      'ceilings',
      path,
    ).map((ceiling, ceilingIndex) =>
      validateCeilingRule(ceiling, `${path}.ceilings/${ceilingIndex}`),
    );
    assertNoDuplicateValues(
      ceilings.map((ceiling) => ceiling.dimension),
      `${path}.ceilings`,
    );
    return Object.freeze({
      profileId: requireStringField(profileValue, 'profileId', path),
      ceilings: Object.freeze(ceilings),
    });
  });
  assertNoDuplicateValues(
    profiles.map((profile) => profile.profileId),
    'serverCeilings.profiles',
  );
  return Object.freeze({
    schemaVersion: CONTROL_PLANE_SERVER_CEILINGS_SCHEMA_VERSION,
    profiles: Object.freeze(profiles),
  });
}
