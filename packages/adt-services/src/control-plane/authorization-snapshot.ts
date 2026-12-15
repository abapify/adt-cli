import {
  canonicalizeControlPlaneJson,
  compareControlPlaneCanonicalJson,
  digestControlPlaneJson,
} from './canonical';
import { validateControlPlaneCanonicalPrincipal } from './identity-roles';
import { controlPlaneAccountingPrincipalIdentity } from './quota-principal';
import { freezeControlPlaneData } from './runtime-freeze';
import type {
  ControlPlaneActiveBundleAuthority,
  ControlPlaneAuthorizationSnapshot,
  ControlPlaneTrustedPrincipalEvidence,
} from './runtime-types';
import { CONTROL_PLANE_TRUSTED_PRINCIPAL_EVIDENCE_TYPES } from './runtime-types';
import type {
  ControlPlaneCanonicalPrincipal,
  ControlPlaneDeploymentContext,
  ControlPlaneRoleAssignment,
} from './types';
import {
  assertExactKeys,
  assertRecord,
  contractError,
  isRecord,
  parseIsoTimestamp,
} from './validate-core';

const ANONYMOUS_LOCAL_PRINCIPAL: ControlPlaneCanonicalPrincipal = Object.freeze(
  {
    kind: 'anonymous_credential_bucket',
    issuer: 'local-runtime',
    subject: 'unauthenticated',
  },
);

function canonicalPrincipalKey(
  principal: ControlPlaneCanonicalPrincipal,
): string {
  return canonicalizeControlPlaneJson(principal);
}

function sameCanonicalPrincipal(
  left: ControlPlaneCanonicalPrincipal,
  right: ControlPlaneCanonicalPrincipal,
): boolean {
  return canonicalPrincipalKey(left) === canonicalPrincipalKey(right);
}

function sameAccountingPrincipalIdentity(
  left: ControlPlaneCanonicalPrincipal,
  right: ControlPlaneCanonicalPrincipal,
): boolean {
  return (
    canonicalPrincipalKey(controlPlaneAccountingPrincipalIdentity(left)) ===
    canonicalPrincipalKey(controlPlaneAccountingPrincipalIdentity(right))
  );
}

function isSupportedEvidenceType(
  value: unknown,
): value is ControlPlaneTrustedPrincipalEvidence['evidenceType'] {
  if (typeof value !== 'string') return false;
  return CONTROL_PLANE_TRUSTED_PRINCIPAL_EVIDENCE_TYPES.includes(
    value as ControlPlaneTrustedPrincipalEvidence['evidenceType'],
  );
}

function invalidCredentialReference(value: unknown): boolean {
  if (value === undefined) return false;
  if (typeof value !== 'string') return true;
  return value.trim() === '';
}

function validateEvidence(
  evidence: ControlPlaneTrustedPrincipalEvidence,
  now: string,
): ControlPlaneTrustedPrincipalEvidence {
  if (!isRecord(evidence)) {
    contractError(
      'CP_RUNTIME_INVALID_PRINCIPAL_EVIDENCE',
      'Trusted principal evidence must be a non-null object.',
    );
  }
  assertRecord(evidence, 'trustedPrincipalEvidence');
  assertExactKeys(
    evidence,
    ['evidenceType', 'principal', 'authenticatedAt', 'credentialReference'],
    'trustedPrincipalEvidence',
  );
  if (!isSupportedEvidenceType(evidence.evidenceType)) {
    contractError(
      'CP_RUNTIME_UNSUPPORTED_PRINCIPAL_EVIDENCE_TYPE',
      'Trusted principal evidence uses an unsupported evidence type.',
    );
  }
  const principal = validateControlPlaneCanonicalPrincipal(evidence.principal);
  const authenticatedAtMs = parseIsoTimestamp(
    evidence.authenticatedAt,
    'trustedPrincipalEvidence.authenticatedAt',
  );
  const nowMs = parseIsoTimestamp(now, 'runtime.now');
  if (authenticatedAtMs > nowMs) {
    contractError(
      'CP_RUNTIME_PRINCIPAL_EVIDENCE_IN_FUTURE',
      'Trusted principal evidence cannot be authenticated in the future.',
    );
  }
  if (invalidCredentialReference(evidence.credentialReference)) {
    contractError(
      'CP_RUNTIME_EMPTY_CREDENTIAL_REFERENCE',
      'Trusted principal evidence credentialReference must be non-empty when present.',
    );
  }
  return freezeControlPlaneData({
    ...evidence,
    principal,
  });
}

export function controlPlanePrincipalEvidenceDigest(
  evidence: ControlPlaneTrustedPrincipalEvidence,
): string {
  return digestControlPlaneJson({
    evidenceType: evidence.evidenceType,
    principal: evidence.principal,
    authenticatedAt: evidence.authenticatedAt,
    credentialReference: evidence.credentialReference ?? null,
  });
}

function assignmentFingerprintTuple(assignment: ControlPlaneRoleAssignment) {
  return {
    assignmentId: assignment.assignmentId,
    generation: assignment.generation,
    roleId: assignment.roleId,
    provenanceGeneration: assignment.provenance.mappingGeneration,
    scopeDigest: digestControlPlaneJson(assignment.scope),
  };
}

function compareAssignmentTuples(
  left: ReturnType<typeof assignmentFingerprintTuple>,
  right: ReturnType<typeof assignmentFingerprintTuple>,
): number {
  return compareControlPlaneCanonicalJson(
    canonicalizeControlPlaneJson(left),
    canonicalizeControlPlaneJson(right),
  );
}

export function computeControlPlaneEffectiveRoleFingerprint(input: {
  readonly principal: ControlPlaneCanonicalPrincipal;
  readonly assignments: readonly ControlPlaneRoleAssignment[];
  readonly bundleGeneration?: number;
  readonly policyGenerations?: NonNullable<
    ControlPlaneAuthorizationSnapshot['policyGenerations']
  >;
}): string {
  const assignments = input.assignments
    .map(assignmentFingerprintTuple)
    .sort(compareAssignmentTuples);
  return digestControlPlaneJson({
    canonicalPrincipalIdentity: input.principal,
    effectiveAssignments: assignments,
    bundleGeneration: input.bundleGeneration ?? null,
    policyGenerations: input.policyGenerations ?? null,
  });
}

function matchingAssignments(input: {
  readonly activation?: ControlPlaneActiveBundleAuthority;
  readonly evidence?: ControlPlaneTrustedPrincipalEvidence;
  readonly principal: ControlPlaneCanonicalPrincipal;
  readonly matches: (
    assignment: ControlPlaneCanonicalPrincipal,
    principal: ControlPlaneCanonicalPrincipal,
  ) => boolean;
}): readonly ControlPlaneRoleAssignment[] {
  if (input.evidence === undefined) return [];
  const assignments =
    input.activation?.bundle.payloads.identityRoleScopes.assignments ?? [];
  return assignments.filter((assignment) =>
    input.matches(assignment.principal, input.principal),
  );
}

function matchingRoleAssignments(input: {
  readonly activation?: ControlPlaneActiveBundleAuthority;
  readonly evidence?: ControlPlaneTrustedPrincipalEvidence;
  readonly principal: ControlPlaneCanonicalPrincipal;
}): readonly ControlPlaneRoleAssignment[] {
  return matchingAssignments({ ...input, matches: sameCanonicalPrincipal });
}

type EvidenceSnapshotFields =
  | { readonly principalEvidencePresent: false }
  | {
      readonly principalEvidencePresent: true;
      readonly principalEvidenceDigest: string;
      readonly principalEvidenceType: ControlPlaneTrustedPrincipalEvidence['evidenceType'];
      readonly authenticatedAt: string;
    };

function evidenceSnapshotFields(
  evidence: ControlPlaneTrustedPrincipalEvidence | undefined,
): EvidenceSnapshotFields {
  if (evidence === undefined) {
    return { principalEvidencePresent: false };
  }
  return {
    principalEvidencePresent: true,
    principalEvidenceDigest: controlPlanePrincipalEvidenceDigest(evidence),
    principalEvidenceType: evidence.evidenceType,
    authenticatedAt: evidence.authenticatedAt,
  };
}

type ActivationSnapshotFields = Pick<
  ControlPlaneAuthorizationSnapshot,
  | 'bundleGeneration'
  | 'bundleDigest'
  | 'policyGenerations'
  | 'lastSuccessfulSyncAt'
  | 'bundleActivationAt'
  | 'bundleExpiresAt'
  | 'bundleMaxOfflineUseSeconds'
  | 'identityRoleScopesGeneration'
  | 'pruningRules'
  | 'pruningSurfaces'
  | 'quotaPolicy'
  | 'serverCeilings'
> &
  Partial<Pick<ControlPlaneAuthorizationSnapshot, 'safeBaselineOverlay'>>;

function activationSnapshotFields(
  activation: ControlPlaneActiveBundleAuthority,
): ActivationSnapshotFields {
  const fields: ActivationSnapshotFields = {
    bundleGeneration: activation.bundle.generation,
    bundleDigest: activation.digest,
    policyGenerations: activation.bundle.policyGenerations,
    lastSuccessfulSyncAt: activation.lastSuccessfulSyncAt,
    bundleActivationAt: activation.bundle.activationAt,
    bundleExpiresAt: activation.bundle.expiresAt,
    bundleMaxOfflineUseSeconds: activation.bundle.maxOfflineUseSeconds,
    identityRoleScopesGeneration:
      activation.bundle.policyGenerations.identityRoleScopes,
    pruningRules: activation.bundle.payloads.pruningPolicy.rules,
    pruningSurfaces: activation.bundle.payloads.pruningPolicy.surfaces,
    quotaPolicy: activation.bundle.payloads.quotaPolicy,
    serverCeilings: activation.bundle.payloads.serverCeilings,
  };
  if (activation.bundle.safeBaselineOverlay !== undefined) {
    return {
      ...fields,
      safeBaselineOverlay: activation.bundle.safeBaselineOverlay,
    };
  }
  return fields;
}

/**
 * Construct an immutable snapshot. The evidence object is transport-owned
 * input to this API; invocation/tool arguments must never be forwarded here.
 */
export function createControlPlaneAuthorizationSnapshot(input: {
  readonly now: string;
  readonly deployment: ControlPlaneDeploymentContext;
  readonly activation?: ControlPlaneActiveBundleAuthority;
  readonly trustedPrincipalEvidence?: ControlPlaneTrustedPrincipalEvidence;
}): ControlPlaneAuthorizationSnapshot {
  parseIsoTimestamp(input.now, 'runtime.now');
  const evidence = input.trustedPrincipalEvidence
    ? validateEvidence(input.trustedPrincipalEvidence, input.now)
    : undefined;
  const principal = evidence?.principal ?? ANONYMOUS_LOCAL_PRINCIPAL;
  const assignments = matchingRoleAssignments({
    activation: input.activation,
    evidence,
    principal,
  });
  const quotaAssignments = matchingAssignments({
    activation: input.activation,
    evidence,
    principal,
    matches: sameAccountingPrincipalIdentity,
  });
  const effectiveRoleFingerprint = computeControlPlaneEffectiveRoleFingerprint({
    principal,
    assignments,
    bundleGeneration: input.activation?.bundle.generation,
    policyGenerations: input.activation?.bundle.policyGenerations,
  });

  const base = {
    principal,
    ...evidenceSnapshotFields(evidence),
    createdAt: input.now,
    deployment: input.deployment,
    roleAssignments: assignments,
    quotaRoleAssignments: quotaAssignments,
    effectiveRoleFingerprint,
  };
  if (input.activation === undefined) {
    return freezeControlPlaneData({
      ...base,
      pruningRules: [],
      pruningSurfaces: [],
    });
  }
  return freezeControlPlaneData({
    ...base,
    ...activationSnapshotFields(input.activation),
  });
}

/** Verify that an existing immutable snapshot still corresponds exactly to supplied trusted evidence. */
export function controlPlaneAuthorizationSnapshotMatchesEvidence(
  snapshot: ControlPlaneAuthorizationSnapshot,
  evidence: ControlPlaneTrustedPrincipalEvidence,
): boolean {
  const validated = validateControlPlaneCanonicalPrincipal(evidence.principal);
  return (
    snapshot.principalEvidencePresent &&
    snapshot.principalEvidenceDigest ===
      controlPlanePrincipalEvidenceDigest({
        ...evidence,
        principal: validated,
      }) &&
    canonicalPrincipalKey(snapshot.principal) ===
      canonicalPrincipalKey(validated)
  );
}
