import {
  CONTROL_PLANE_PAYLOAD_FAMILIES,
  type ControlPlanePayloadFamily,
  type ControlPlanePayloads,
} from './types';
import {
  validateAuditExportPayload,
  validateIdentityRolesPayload,
  validatePruningPayload,
  validateQuotaPayload,
  validateServerCeilingsPayload,
  validateValidationPolicyPayload,
} from './payload-validators';
import { assertExactKeys, assertRecord, contractError } from './validate-core';

function requiredPayload<T>(
  payload: unknown,
  path: string,
  validate: (value: unknown) => T,
): T {
  if (payload === undefined) {
    contractError(
      'CP_CONTRACT_MISSING_PAYLOAD_FAMILY',
      `${path} is required in a strict v1 control-plane bundle.`,
    );
  }
  return validate(payload);
}

export function validatePayloads(
  value: unknown,
  path: string,
): ControlPlanePayloads {
  assertRecord(value, path);
  assertExactKeys(value, CONTROL_PLANE_PAYLOAD_FAMILIES, path);
  return Object.freeze({
    serverCeilings: requiredPayload(
      value.serverCeilings,
      `${path}.serverCeilings`,
      validateServerCeilingsPayload,
    ),
    identityRoleScopes: requiredPayload(
      value.identityRoleScopes,
      `${path}.identityRoleScopes`,
      validateIdentityRolesPayload,
    ),
    quotaPolicy: requiredPayload(
      value.quotaPolicy,
      `${path}.quotaPolicy`,
      validateQuotaPayload,
    ),
    pruningPolicy: requiredPayload(
      value.pruningPolicy,
      `${path}.pruningPolicy`,
      validatePruningPayload,
    ),
    auditExport: requiredPayload(
      value.auditExport,
      `${path}.auditExport`,
      validateAuditExportPayload,
    ),
    validationPolicy: requiredPayload(
      value.validationPolicy,
      `${path}.validationPolicy`,
      validateValidationPolicyPayload,
    ),
  });
}

function validatePolicyGenerationFamily(
  generation: unknown,
  family: ControlPlanePayloadFamily,
  path: string,
): number {
  if (generation === undefined) {
    contractError(
      'CP_CONTRACT_MISSING_POLICY_GENERATION',
      `${path}.${family} is required for the corresponding strict v1 payload.`,
    );
  }
  if (!Number.isSafeInteger(generation) || (generation as number) <= 0) {
    contractError(
      'CP_CONTRACT_EXPECTED_POSITIVE_INTEGER',
      `${path}.${family} must be a positive safe integer.`,
    );
  }
  return generation as number;
}

export function validatePolicyGenerations(
  value: unknown,
  path: string,
): Readonly<Record<ControlPlanePayloadFamily, number>> {
  assertRecord(value, path);
  assertExactKeys(value, CONTROL_PLANE_PAYLOAD_FAMILIES, path);
  return Object.freeze({
    serverCeilings: validatePolicyGenerationFamily(
      value.serverCeilings,
      'serverCeilings',
      path,
    ),
    identityRoleScopes: validatePolicyGenerationFamily(
      value.identityRoleScopes,
      'identityRoleScopes',
      path,
    ),
    quotaPolicy: validatePolicyGenerationFamily(
      value.quotaPolicy,
      'quotaPolicy',
      path,
    ),
    pruningPolicy: validatePolicyGenerationFamily(
      value.pruningPolicy,
      'pruningPolicy',
      path,
    ),
    auditExport: validatePolicyGenerationFamily(
      value.auditExport,
      'auditExport',
      path,
    ),
    validationPolicy: validatePolicyGenerationFamily(
      value.validationPolicy,
      'validationPolicy',
      path,
    ),
  });
}

interface ProfileReferenceInput {
  readonly refs: readonly string[] | undefined;
  readonly absentMessage: string;
  readonly absentCode: string;
  readonly path: string;
}

function validateProfileDimensionPrecedence(
  dimension: string,
  seenDimensions: Set<string>,
  path: string,
): void {
  if (!seenDimensions.has(dimension)) {
    seenDimensions.add(dimension);
    return;
  }
  contractError(
    'CP_CONTRACT_AMBIGUOUS_PROFILE_PRECEDENCE',
    `${path} composes multiple profiles covering the same dimension without deterministic precedence.`,
  );
}

function validateReferencedProfileDimensions<Profile>(
  input: ProfileReferenceInput,
  profile: Profile,
  dimensions: (profile: Profile) => readonly string[],
  seenDimensions: Set<string>,
): void {
  for (const dimension of dimensions(profile)) {
    validateProfileDimensionPrecedence(dimension, seenDimensions, input.path);
  }
}

function validateReferencedProfiles<
  Profile extends { readonly profileId: string },
>(
  input: ProfileReferenceInput,
  profilesById: ReadonlyMap<string, Profile>,
  dimensions: (profile: Profile) => readonly string[],
): void {
  const seenDimensions = new Set<string>();
  for (const ref of input.refs ?? []) {
    const profile = profilesById.get(ref);
    if (profile === undefined) {
      contractError(input.absentCode, input.absentMessage);
    }
    validateReferencedProfileDimensions(
      input,
      profile,
      dimensions,
      seenDimensions,
    );
  }
}

export function validateCrossPayloadReferences(
  payloads: ControlPlanePayloads,
): void {
  const quotaProfilesById = new Map(
    payloads.quotaPolicy.profiles.map(
      (profile) => [profile.profileId, profile] as const,
    ),
  );
  const ceilingProfilesById = new Map(
    payloads.serverCeilings.profiles.map(
      (profile) => [profile.profileId, profile] as const,
    ),
  );
  payloads.identityRoleScopes.assignments.forEach((assignment, index) => {
    const path = `identityRoleScopes.assignments/${index}.scope`;
    validateReferencedProfiles(
      {
        refs: assignment.scope.quotaProfileRefs,
        absentMessage:
          'identityRoleScopes references a quota profile absent from quotaPolicy.',
        absentCode: 'CP_CONTRACT_UNKNOWN_QUOTA_PROFILE_REF',
        path: `${path}.quotaProfileRefs`,
      },
      quotaProfilesById,
      (profile) => profile.dimensions.map((dimension) => dimension.dimension),
    );
    validateReferencedProfiles(
      {
        refs: assignment.scope.serverCeilingProfileRefs,
        absentMessage:
          'identityRoleScopes references a server ceiling profile absent from serverCeilings.',
        absentCode: 'CP_CONTRACT_UNKNOWN_CEILING_PROFILE_REF',
        path: `${path}.serverCeilingProfileRefs`,
      },
      ceilingProfilesById,
      (profile) => profile.ceilings.map((ceiling) => ceiling.dimension),
    );
  });
}
