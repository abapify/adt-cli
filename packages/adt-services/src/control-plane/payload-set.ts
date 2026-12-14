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

const PAYLOAD_VALIDATORS: {
  readonly [K in ControlPlanePayloadFamily]: (
    value: unknown,
  ) => NonNullable<ControlPlanePayloads[K]>;
} = Object.freeze({
  serverCeilings: validateServerCeilingsPayload,
  identityRoleScopes: validateIdentityRolesPayload,
  quotaPolicy: validateQuotaPayload,
  pruningPolicy: validatePruningPayload,
  auditExport: validateAuditExportPayload,
  validationPolicy: validateValidationPolicyPayload,
});

export function validatePayloads(
  value: unknown,
  path: string,
): ControlPlanePayloads {
  assertRecord(value, path);
  assertExactKeys(value, CONTROL_PLANE_PAYLOAD_FAMILIES, path);
  const payloads: Partial<Record<ControlPlanePayloadFamily, unknown>> = {};
  for (const family of CONTROL_PLANE_PAYLOAD_FAMILIES) {
    const payload = value[family];
    if (payload === undefined) {
      contractError(
        'CP_CONTRACT_MISSING_PAYLOAD_FAMILY',
        `${path}.${family} is required in a strict v1 control-plane bundle.`,
      );
    }
    payloads[family] = PAYLOAD_VALIDATORS[family](payload);
  }
  return Object.freeze(payloads as ControlPlanePayloads);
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
  const result: Partial<Record<ControlPlanePayloadFamily, number>> = {};
  for (const family of CONTROL_PLANE_PAYLOAD_FAMILIES) {
    result[family] = validatePolicyGenerationFamily(
      value[family],
      family,
      path,
    );
  }
  return Object.freeze(result) as Readonly<
    Record<ControlPlanePayloadFamily, number>
  >;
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
  profiles: readonly Profile[],
  dimensions: (profile: Profile) => readonly string[],
): void {
  const profilesById = new Map(
    profiles.map((profile) => [profile.profileId, profile] as const),
  );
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
      payloads.quotaPolicy.profiles,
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
      payloads.serverCeilings.profiles,
      (profile) => profile.ceilings.map((ceiling) => ceiling.dimension),
    );
  });
}
