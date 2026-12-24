/**
 * Foundation contracts for the hosted operator control-plane reference service.
 *
 * These contracts are local/reference evidence only. They do not claim live
 * SAP/BTP/XSUAA validation, validated multi-tenant SaaS isolation,
 * cross-process persistence safety, production HA/DR, compliance, or
 * certification.
 */

import type { ControlPlaneBundle, ControlPlaneEvidenceClass } from './types';

export const HOSTED_CONTROL_PLANE_SCHEMA_VERSION = 'hosted-control-plane/v1';
export const HOSTED_CONTROL_PLANE_BACKUP_SCHEMA_VERSION =
  'hosted-control-plane-backup/v1';
export const HOSTED_CONTROL_PLANE_STORE_SCHEMA_VERSION =
  'hosted-control-plane-store/v1';

export const HOSTED_CONTROL_PLANE_OPERATOR_ROLES = [
  'operator_admin',
  'bundle_publisher',
  'activation_manager',
  'enrollment_admin',
  'backup_operator',
  'recovery_observer',
  'support_reader',
] as const;

export type HostedControlPlaneOperatorRole =
  (typeof HOSTED_CONTROL_PLANE_OPERATOR_ROLES)[number];

export const HOSTED_CONTROL_PLANE_ERROR_REASONS = [
  'HOSTED_OPERATOR_SELF_ASSERTED_CLAIM',
  'HOSTED_OPERATOR_AUTHORIZER_MISSING',
  'HOSTED_OPERATOR_IDENTITY_MISSING',
  'HOSTED_OPERATOR_TENANT_BINDING_MISSING',
  'HOSTED_OPERATOR_ROLE_MISSING',
  'HOSTED_OPERATOR_CREDENTIAL_INVALID',
  'HOSTED_CONTRACT_INPUT_INVALID',
  'HOSTED_CONTRACT_INPUT_TOO_LARGE',
  'HOSTED_STORE_PATH_INVALID',
  'HOSTED_STORE_CORRUPT',
  'HOSTED_STORE_INCOMPATIBLE',
  'HOSTED_STORE_TOO_LARGE',
  'HOSTED_STORE_TENANT_MISMATCH',
  'HOSTED_BUNDLE_VALIDATION_FAILED',
  'HOSTED_BUNDLE_ARTIFACT_NOT_FOUND',
  'HOSTED_ACTIVATION_TARGET_MISMATCH',
  'HOSTED_ACTIVATION_NOT_ACTIVE',
  'HOSTED_INSTANCE_EVIDENCE_INVALID',
  'HOSTED_BACKUP_SCHEMA_INCOMPATIBLE',
  'HOSTED_BACKUP_TENANT_MISMATCH',
  'HOSTED_BACKUP_DIGEST_MISMATCH',
  'HOSTED_BACKUP_STATE_INVALID',
  'HOSTED_BACKUP_VALIDATION_FAILED',
  'HOSTED_BACKUP_AUTHORITY_RESURRECTION',
] as const;

export type HostedControlPlaneErrorReason =
  (typeof HOSTED_CONTROL_PLANE_ERROR_REASONS)[number];

/** Stable bounded service error. Messages must not echo credentials or secrets. */
export class HostedControlPlaneServiceError extends Error {
  override readonly name = 'HostedControlPlaneServiceError';
  readonly code: string;
  readonly reasonCode: HostedControlPlaneErrorReason;

  constructor(reasonCode: HostedControlPlaneErrorReason, message: string) {
    super(message);
    this.code = `CP_${reasonCode}`;
    this.reasonCode = reasonCode;
  }
}

export function hostedControlPlaneError(
  reasonCode: HostedControlPlaneErrorReason,
  message: string,
): never {
  throw new HostedControlPlaneServiceError(reasonCode, message);
}

export const HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS = Object.freeze([
  'no-validated-multi-tenant-saas-isolation',
  'no-cross-process-persistence-safety',
  'no-production-ha-dr',
  'no-compliance-or-certification',
  'no-live-sap-btp-xsuaa-validation',
  'no-signing-key-custody',
  'no-production-backup-execution',
  'no-distributed-exact-control-plane-authority',
] as const);

export interface HostedControlPlaneTenantBinding {
  readonly tenantId: string;
  readonly roles: readonly HostedControlPlaneOperatorRole[];
  readonly bindingDigest: string;
}

/** Typed identity returned only by injected operator authorizers. */
export interface HostedControlPlaneOperatorIdentity {
  /** SHA-256 hex digest of stable operator identity; never a raw credential. */
  readonly operatorIdDigest: string;
  readonly tenantBindings: readonly HostedControlPlaneTenantBinding[];
}

export interface HostedControlPlaneOperatorContext {
  readonly operation: string;
  readonly tenantId: string;
  readonly requiredRoles: readonly HostedControlPlaneOperatorRole[];
  readonly requestedAt: string;
}

export interface HostedControlPlaneAuthorizer {
  authorize(
    context: HostedControlPlaneOperatorContext,
  ):
    | Promise<HostedControlPlaneOperatorIdentity | undefined>
    | HostedControlPlaneOperatorIdentity
    | undefined;
}

export interface HostedControlPlaneTenantMetadata {
  readonly tenantId: string;
  readonly deploymentId: string;
  readonly displayName?: string;
}

export interface HostedControlPlaneDeploymentMetadata {
  readonly tenantId: string;
  readonly deploymentId: string;
  readonly serviceInstanceId?: string;
}

export interface HostedControlPlaneInstanceMetadata {
  readonly instanceId: string;
  readonly instanceDigest: string;
  readonly enrolledAt: string;
  readonly leaseExpiresAt: string;
}

export interface HostedControlPlaneValidatedBundleArtifact {
  readonly tenantId: string;
  readonly artifactDigest: string;
  readonly bundleId: string;
  readonly generation: number;
  readonly issuedAt: string;
  readonly activationAt: string;
  readonly expiresAt: string;
  readonly validationReportDigest: string;
  /** Immutable validated signed bundle artifact retained for operator backup/restore revalidation. */
  readonly signedBundle: ControlPlaneBundle;
  readonly evidenceClass: ControlPlaneEvidenceClass;
}

export interface HostedControlPlaneActivationAssignment {
  readonly tenantId: string;
  readonly activationId: string;
  readonly artifactDigest: string;
  readonly generation: number;
  readonly assignedAt: string;
  readonly assignedByOperatorDigest: string;
}

export interface HostedControlPlaneEnrollment {
  readonly tenantId: string;
  readonly instanceId: string;
  readonly enrolledAt: string;
  readonly enrollmentExpiresAt: string;
  readonly leaseExpiresAt: string;
  /** Digest of enrollment verification metadata; never credential material. */
  readonly enrollmentDigest: string;
  /** SHA-256 digest of the enrolled instance credential; never the raw credential. */
  readonly instanceCredentialDigest: string;
}

export const HOSTED_CONTROL_PLANE_HEARTBEAT_STATUSES = [
  'accepted',
  'expired',
  'rejected',
] as const;

export type HostedControlPlaneHeartbeatStatus =
  (typeof HOSTED_CONTROL_PLANE_HEARTBEAT_STATUSES)[number];

export interface HostedControlPlaneHeartbeat {
  readonly tenantId: string;
  readonly instanceId: string;
  readonly observedAt: string;
  readonly leaseExpiresAt: string;
  /** Digest of tenant/instance/heartbeat id replay evidence; never a secret. */
  readonly heartbeatDigest: string;
  readonly status: HostedControlPlaneHeartbeatStatus;
  readonly generation?: number;
  readonly digest?: string;
}

export const HOSTED_CONTROL_PLANE_RECOVERY_CLASSIFICATIONS = [
  'matches-authority',
  'not-current-authority',
  'unknown-higher-generation',
  'digest-conflict',
  'generation-gap',
  'expired-lease',
] as const;

export type HostedControlPlaneRecoveryClassification =
  (typeof HOSTED_CONTROL_PLANE_RECOVERY_CLASSIFICATIONS)[number];

export interface HostedControlPlaneRecoveryObservation {
  readonly tenantId: string;
  readonly instanceId: string;
  readonly observedAt: string;
  readonly generation: number;
  readonly digest: string;
  readonly classification: HostedControlPlaneRecoveryClassification;
}

export interface HostedControlPlaneAuditSupportMetadata {
  /**
   * Best-effort capture integration state. `capture_failed` is sticky within
   * the persisted reference state once any capture failure is observed, so a
   * later success does not erase failure evidence.
   */
  readonly auditCapture: 'not_configured' | 'captured' | 'capture_failed';
  readonly supportEvidenceClass: 'mock' | 'unit' | 'deployment_rehearsal';
  readonly nonClaims: readonly string[];
}

export interface HostedControlPlaneState {
  readonly schemaVersion: typeof HOSTED_CONTROL_PLANE_SCHEMA_VERSION;
  readonly tenantId: string;
  readonly deploymentId: string;
  readonly bundleArtifacts: readonly HostedControlPlaneValidatedBundleArtifact[];
  readonly activationAssignments: readonly HostedControlPlaneActivationAssignment[];
  readonly enrollments: readonly HostedControlPlaneEnrollment[];
  readonly heartbeats: readonly HostedControlPlaneHeartbeat[];
  readonly recoveryObservations: readonly HostedControlPlaneRecoveryObservation[];
  readonly auditSupport: HostedControlPlaneAuditSupportMetadata;
}

export interface HostedControlPlaneBackupArtifactMetadata {
  readonly artifactDigest: string;
  readonly bundleId: string;
  readonly generation: number;
  readonly activationAt: string;
  readonly expiresAt: string;
  readonly evidenceClass: ControlPlaneEvidenceClass;
}

export interface HostedControlPlaneBackupCounts {
  readonly bundleArtifacts: number;
  readonly activationAssignments: number;
  readonly enrollments: number;
  readonly heartbeats: number;
  readonly recoveryObservations: number;
}

/**
 * Operator-owned confidential backup document.
 *
 * Backups intentionally retain immutable validated signed bundle artifacts so
 * operators can revalidate trust on restore. They never carry operator
 * credentials, raw instance credentials, signing secrets, bearer tokens, or
 * private keys; only verifier digests are present. Backup confidentiality and
 * custody are operator-owned: this reference service does not encrypt,
 * custody, or distribute backup material.
 */
export interface HostedControlPlaneBackup {
  readonly schemaVersion: typeof HOSTED_CONTROL_PLANE_BACKUP_SCHEMA_VERSION;
  readonly tenantId: string;
  readonly deploymentId: string;
  readonly generatedAt: string;
  /** Canonical digest of the embedded tenant state. */
  readonly stateDigest: string;
  readonly artifactMetadata: readonly HostedControlPlaneBackupArtifactMetadata[];
  readonly counts: HostedControlPlaneBackupCounts;
  readonly state: HostedControlPlaneState;
  readonly nonClaims: readonly string[];
  /** Canonical digest of this document excluding the backupDigest field. */
  readonly backupDigest: string;
}

export function emptyHostedControlPlaneState(
  tenantId: string,
  deploymentId: string,
): HostedControlPlaneState {
  return Object.freeze({
    schemaVersion: HOSTED_CONTROL_PLANE_SCHEMA_VERSION,
    tenantId,
    deploymentId,
    bundleArtifacts: Object.freeze([]),
    activationAssignments: Object.freeze([]),
    enrollments: Object.freeze([]),
    heartbeats: Object.freeze([]),
    recoveryObservations: Object.freeze([]),
    auditSupport: Object.freeze({
      auditCapture: 'not_configured',
      supportEvidenceClass: 'unit',
      nonClaims: HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
    }),
  });
}
