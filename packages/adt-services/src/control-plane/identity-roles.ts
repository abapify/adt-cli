import { WRITE_SAFETY_RISK_CLASSES } from '../write-safety/types';
import {
  CONTROL_PLANE_DEPLOYMENT_CLASSES,
  CONTROL_PLANE_ENVIRONMENT_CLASSES,
  CONTROL_PLANE_IDENTITY_ROLES_SCHEMA_VERSION,
  CONTROL_PLANE_PRINCIPAL_KINDS,
  type ControlPlaneIdentityRolesPayload,
  type ControlPlaneRoleAssignment,
  type ControlPlaneRoleScope,
} from './types';
import {
  optionalEnumArray,
  optionalOperationRefs,
  optionalSapIdentifierField,
  optionalStringArrayField,
} from './payload-shared';
import {
  assertExactKeys,
  assertNoDuplicateValues,
  assertRecord,
  contractError,
  optionalPositiveIntegerField,
  optionalStringField,
  parseIsoTimestamp,
  requireArrayField,
  requireEnumField,
  requirePositiveIntegerField,
  requireStringField,
  requireTimestampField,
} from './validate-core';

export function validateControlPlaneCanonicalPrincipal(
  value: unknown,
  path = 'principal',
): ControlPlaneRoleAssignment['principal'] {
  return validateCanonicalPrincipal(value, path);
}

function validateCanonicalPrincipal(
  value: unknown,
  path: string,
): ControlPlaneRoleAssignment['principal'] {
  assertRecord(value, path);
  assertExactKeys(
    value,
    [
      'kind',
      'issuer',
      'subject',
      'proxyNamespace',
      'tenant',
      'clientAttestation',
      'credentialAssurance',
    ],
    path,
  );
  const proxyNamespace = optionalStringField(value, 'proxyNamespace', path);
  const tenant = optionalStringField(value, 'tenant', path);
  const clientAttestation = optionalStringField(
    value,
    'clientAttestation',
    path,
  );
  const credentialAssurance = optionalStringField(
    value,
    'credentialAssurance',
    path,
  );
  return Object.freeze({
    kind: requireEnumField(value, 'kind', path, CONTROL_PLANE_PRINCIPAL_KINDS),
    issuer: requireStringField(value, 'issuer', path),
    subject: requireStringField(value, 'subject', path),
    ...(proxyNamespace === undefined ? {} : { proxyNamespace }),
    ...(tenant === undefined ? {} : { tenant }),
    ...(clientAttestation === undefined ? {} : { clientAttestation }),
    ...(credentialAssurance === undefined ? {} : { credentialAssurance }),
  });
}

type ScopeFieldKey = keyof Required<ControlPlaneRoleScope>;

interface ScopeFieldDescriptor {
  readonly key: ScopeFieldKey;
  readonly parse: (value: Record<string, unknown>, path: string) => unknown;
}

const SCOPE_FIELD_DESCRIPTORS: readonly ScopeFieldDescriptor[] = [
  {
    key: 'allowOperations',
    parse: (value, path) =>
      optionalOperationRefs(value, 'allowOperations', path),
  },
  {
    key: 'denyOperations',
    parse: (value, path) =>
      optionalOperationRefs(value, 'denyOperations', path),
  },
  {
    key: 'allowObjectTypes',
    parse: (value, path) =>
      optionalSapIdentifierField(value, 'allowObjectTypes', path),
  },
  {
    key: 'denyObjectTypes',
    parse: (value, path) =>
      optionalSapIdentifierField(value, 'denyObjectTypes', path),
  },
  {
    key: 'allowPackagePatterns',
    parse: (value, path) =>
      optionalSapIdentifierField(value, 'allowPackagePatterns', path, true),
  },
  {
    key: 'denyPackagePatterns',
    parse: (value, path) =>
      optionalSapIdentifierField(value, 'denyPackagePatterns', path, true),
  },
  {
    key: 'allowTransports',
    parse: (value, path) =>
      optionalSapIdentifierField(value, 'allowTransports', path),
  },
  {
    key: 'denyTransports',
    parse: (value, path) =>
      optionalSapIdentifierField(value, 'denyTransports', path),
  },
  {
    key: 'riskClasses',
    parse: (value, path) =>
      optionalEnumArray(value, 'riskClasses', path, WRITE_SAFETY_RISK_CLASSES),
  },
  {
    key: 'destinationRefs',
    parse: (value, path) =>
      optionalStringArrayField(value, 'destinationRefs', path),
  },
  {
    key: 'deploymentClasses',
    parse: (value, path) =>
      optionalEnumArray(
        value,
        'deploymentClasses',
        path,
        CONTROL_PLANE_DEPLOYMENT_CLASSES,
      ),
  },
  {
    key: 'environmentClasses',
    parse: (value, path) =>
      optionalEnumArray(
        value,
        'environmentClasses',
        path,
        CONTROL_PLANE_ENVIRONMENT_CLASSES,
      ),
  },
  {
    key: 'quotaProfileRefs',
    parse: (value, path) =>
      optionalStringArrayField(value, 'quotaProfileRefs', path),
  },
  {
    key: 'serverCeilingProfileRefs',
    parse: (value, path) =>
      optionalStringArrayField(value, 'serverCeilingProfileRefs', path),
  },
];

const SCOPE_FIELD_KEYS = SCOPE_FIELD_DESCRIPTORS.map(
  (descriptor) => descriptor.key,
);

function parseRoleScopeFields(
  value: Record<string, unknown>,
  path: string,
): ControlPlaneRoleScope {
  const parsed: Partial<Record<ScopeFieldKey, unknown>> = {};
  for (const descriptor of SCOPE_FIELD_DESCRIPTORS) {
    const field = descriptor.parse(value, path);
    if (field !== undefined) parsed[descriptor.key] = field;
  }
  return parsed as ControlPlaneRoleScope;
}

function validateRoleScope(
  value: unknown,
  path: string,
): ControlPlaneRoleScope {
  assertRecord(value, path);
  assertExactKeys(value, SCOPE_FIELD_KEYS, path);
  return Object.freeze(parseRoleScopeFields(value, path));
}

function validateAssignmentValidity(
  value: Record<string, unknown>,
  path: string,
): {
  readonly notBefore: string;
  readonly expiresAt: string;
  readonly maxOfflineUseSeconds: number;
} {
  const notBefore = requireTimestampField(value, 'notBefore', path);
  const expiresAt = requireTimestampField(value, 'expiresAt', path);
  const notBeforeMs = parseIsoTimestamp(notBefore, `${path}.notBefore`);
  const expiresAtMs = parseIsoTimestamp(expiresAt, `${path}.expiresAt`);
  if (notBeforeMs >= expiresAtMs) {
    contractError(
      'CP_CONTRACT_INVALID_VALIDITY_WINDOW',
      `${path} requires notBefore before expiresAt.`,
    );
  }
  const maxOfflineUseSeconds = requirePositiveIntegerField(
    value,
    'maxOfflineUseSeconds',
    path,
  );
  if (maxOfflineUseSeconds > (expiresAtMs - notBeforeMs) / 1000) {
    contractError(
      'CP_CONTRACT_OFFLINE_WINDOW_EXCEEDS_VALIDITY',
      `${path}.maxOfflineUseSeconds must not exceed assignment validity.`,
    );
  }
  return Object.freeze({ notBefore, expiresAt, maxOfflineUseSeconds });
}

function validateAssignmentProvenance(
  value: unknown,
  path: string,
): ControlPlaneRoleAssignment['provenance'] {
  assertRecord(value, path);
  assertExactKeys(
    value,
    ['source', 'sourceGeneration', 'mappingGeneration'],
    path,
  );
  return Object.freeze({
    source: requireStringField(value, 'source', path),
    sourceGeneration: requirePositiveIntegerField(
      value,
      'sourceGeneration',
      path,
    ),
    mappingGeneration: requirePositiveIntegerField(
      value,
      'mappingGeneration',
      path,
    ),
  });
}

function optionalRevocationGeneration(
  value: Record<string, unknown>,
  path: string,
):
  | Pick<ControlPlaneRoleAssignment, 'revocationGeneration'>
  | Record<string, never> {
  const generation = optionalPositiveIntegerField(
    value,
    'revocationGeneration',
    path,
  );
  return generation === undefined ? {} : { revocationGeneration: generation };
}

function revocationPrecedesAssignment(
  revocationGeneration: number | undefined,
  generation: number,
): boolean {
  if (revocationGeneration === undefined) return false;
  return revocationGeneration < generation;
}

function validateRevocationGenerationOrder(
  revocation: Pick<ControlPlaneRoleAssignment, 'revocationGeneration'>,
  generation: number,
  path: string,
): void {
  if (
    !revocationPrecedesAssignment(revocation.revocationGeneration, generation)
  ) {
    return;
  }
  contractError(
    'CP_CONTRACT_REVOCATION_BEFORE_ASSIGNMENT',
    `${path}.revocationGeneration must not be lower than the assignment generation.`,
  );
}

function validateRoleAssignment(
  value: unknown,
  path: string,
): ControlPlaneRoleAssignment {
  assertRecord(value, path);
  assertExactKeys(
    value,
    [
      'assignmentId',
      'generation',
      'principal',
      'roleId',
      'scope',
      'notBefore',
      'expiresAt',
      'maxOfflineUseSeconds',
      'revocationGeneration',
      'provenance',
    ],
    path,
  );
  const validity = validateAssignmentValidity(value, path);
  const generation = requirePositiveIntegerField(value, 'generation', path);
  const revocation = optionalRevocationGeneration(value, path);
  validateRevocationGenerationOrder(revocation, generation, path);
  return Object.freeze({
    assignmentId: requireStringField(value, 'assignmentId', path),
    generation,
    principal: validateCanonicalPrincipal(value.principal, `${path}.principal`),
    roleId: requireStringField(value, 'roleId', path),
    scope: validateRoleScope(value.scope, `${path}.scope`),
    ...validity,
    ...revocation,
    provenance: validateAssignmentProvenance(
      value.provenance,
      `${path}.provenance`,
    ),
  });
}

export function validateIdentityRolesPayload(
  input: unknown,
): ControlPlaneIdentityRolesPayload {
  assertRecord(input, 'identityRoleScopes');
  assertExactKeys(
    input,
    ['schemaVersion', 'assignments'],
    'identityRoleScopes',
  );
  const schemaVersion = requireStringField(
    input,
    'schemaVersion',
    'identityRoleScopes',
  );
  if (schemaVersion !== CONTROL_PLANE_IDENTITY_ROLES_SCHEMA_VERSION) {
    contractError(
      'CP_CONTRACT_UNSUPPORTED_MAJOR_VERSION',
      'identityRoleScopes schemaVersion is not a supported v1 contract.',
    );
  }
  const assignments = requireArrayField(
    input,
    'assignments',
    'identityRoleScopes',
  ).map((assignment, index) =>
    validateRoleAssignment(
      assignment,
      `identityRoleScopes.assignments/${index}`,
    ),
  );
  assertNoDuplicateValues(
    assignments.map((assignment) => assignment.assignmentId),
    'identityRoleScopes.assignments',
  );
  return Object.freeze({
    schemaVersion: CONTROL_PLANE_IDENTITY_ROLES_SCHEMA_VERSION,
    assignments: Object.freeze(assignments),
  });
}
