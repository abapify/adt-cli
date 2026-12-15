/** Bounded payload-family contract types for centralized control-plane audit events. */

import {
  CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS,
  controlPlaneAuditPayloadSchemaVersion,
} from './audit-contracts';
import {
  type ControlPlanePayloadFamily,
  type ControlPlaneRuntimeSurface,
} from './types';
import type { ControlPlaneEvidenceClass } from './types';
import { requireBoundedString } from './audit-validation-core';

export type ControlPlaneAuditEventEvidenceClass =
  ControlPlaneEvidenceClass | 'local_runtime';

export const CONTROL_PLANE_AUDIT_BUNDLE_ACTIONS = Object.freeze([
  'publication',
  'signature_verification',
  'activation',
  'rejection',
  'expiry',
  'rollback',
  'rollback_rehearsal',
  'recovery_gap',
] as const);

export interface ControlPlaneAuditBundleLifecyclePayload {
  readonly schemaVersion: (typeof CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS)['bundle-lifecycle'];
  readonly payloadFamily: 'bundle-lifecycle';
  readonly action: (typeof CONTROL_PLANE_AUDIT_BUNDLE_ACTIONS)[number];
  readonly evidenceClass: ControlPlaneAuditEventEvidenceClass;
  readonly status: 'success' | 'failure' | 'mock';
  readonly bundleId?: string;
  readonly generation?: number;
  readonly bundleDigest?: string;
  readonly reportDigest?: string;
  readonly rejectionCode?: string;
  readonly mutatedRuntime?: boolean;
}

export const CONTROL_PLANE_AUDIT_ROLE_ACTIONS = Object.freeze([
  'creation',
  'use_decision',
  'revocation',
  'deletion',
  'offline_window_expiry',
  'unwired',
] as const);

export interface ControlPlaneAuditRoleAssignmentPayload {
  readonly schemaVersion: (typeof CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS)['role-assignment'];
  readonly payloadFamily: 'role-assignment';
  readonly action: (typeof CONTROL_PLANE_AUDIT_ROLE_ACTIONS)[number];
  readonly evidenceClass: ControlPlaneAuditEventEvidenceClass;
  readonly wired: boolean;
  readonly outcome?: 'success' | 'failure' | 'unwired';
  readonly assignmentId?: string;
  readonly operationId?: string;
  readonly generation?: number;
  readonly roleId?: string;
  readonly principalDigest?: string;
  readonly decision?: 'allow' | 'deny';
  readonly reasonCode?: string;
}

export const CONTROL_PLANE_AUDIT_QUOTA_ACTIONS = Object.freeze([
  'invocation_admission',
  'mutation_reservation',
  'reservation_commit',
  'reservation_void',
  'reservation_reconciliation',
  'network_start_admission',
  'strict_failure',
  'approximate_mode_usage',
  'overage',
] as const);

export interface ControlPlaneAuditQuotaAccountingPayload {
  readonly schemaVersion: (typeof CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS)['quota-accounting'];
  readonly payloadFamily: 'quota-accounting';
  readonly action: (typeof CONTROL_PLANE_AUDIT_QUOTA_ACTIONS)[number];
  readonly evidenceClass: ControlPlaneAuditEventEvidenceClass;
  readonly admissionKind?:
    'invocation_dispatch' | 'sap_network_start' | 'mutation_dispatch';
  readonly decision?: 'allow' | 'deny';
  readonly reasonCode?: string;
  readonly reservationId?: string;
  readonly reservationOutcome?:
    | 'committed'
    | 'voided'
    | 'not_voided'
    | 'unavailable'
    | 'expired_unreconciled';
  readonly dimension?: string;
  readonly profileId?: string;
  readonly cost?: number;
  readonly limit?: number;
  readonly usageBefore?: number;
  readonly bucketKeyDigest?: string;
  readonly storeEvidenceKind?:
    'process-local-exact' | 'mock-distributed-reference';
  readonly storeEvidenceClass?: 'local_runtime' | 'mock';
  readonly accountingModes?: readonly (
    'strict_governed' | 'bounded_local_approximation' | 'disabled'
  )[];
  readonly enforcementEvidence?: readonly (
    | 'process_local_exact'
    | 'bounded_local_approximation'
    | 'mock_distributed_reference'
  )[];
  readonly applicabilityDigest?: string;
  readonly reconciliationCount?: number;
  readonly reconciliationDigest?: string;
}

export const CONTROL_PLANE_AUDIT_PRUNING_ACTIONS = Object.freeze([
  'projection_generated',
  'projection_activation',
  'projection_cache_hit',
] as const);

export interface ControlPlaneAuditDynamicPruningPayload {
  readonly schemaVersion: (typeof CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS)['dynamic-pruning'];
  readonly payloadFamily: 'dynamic-pruning';
  readonly action: (typeof CONTROL_PLANE_AUDIT_PRUNING_ACTIONS)[number];
  readonly evidenceClass: ControlPlaneAuditEventEvidenceClass;
  readonly fingerprint: string;
  readonly runtimeSurface: ControlPlaneRuntimeSurface;
  readonly authorityStatus: 'current' | 'expired_or_missing' | 'safe_baseline';
  readonly projectionInputDigest: string;
  readonly staticPolicyDigest?: string;
  readonly effectiveRoleFingerprint?: string;
}

export const CONTROL_PLANE_AUDIT_VALIDATION_ACTIONS = Object.freeze([
  'preflight',
  'activation_validation',
  'rollback_rehearsal',
  'postflight',
  'canary',
] as const);

export interface ControlPlaneAuditValidationArtifactEvidence {
  readonly artifactType: 'bundle' | ControlPlanePayloadFamily;
  readonly generation: number;
  readonly digest: string;
  readonly schemaVersion: string;
}

export interface ControlPlaneAuditDeploymentValidationPayload {
  readonly schemaVersion: (typeof CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS)['deployment-validation'];
  readonly payloadFamily: 'deployment-validation';
  readonly action: (typeof CONTROL_PLANE_AUDIT_VALIDATION_ACTIONS)[number];
  readonly evidenceClass: ControlPlaneAuditEventEvidenceClass;
  readonly status: 'pass' | 'fail' | 'unenforced';
  readonly reportDigest: string;
  readonly artifactEvidence: readonly ControlPlaneAuditValidationArtifactEvidence[];
  readonly failedCheckCodes: readonly string[];
  readonly checkStatusCounts: Readonly<{
    readonly pass: number;
    readonly fail: number;
    readonly unenforced: number;
  }>;
  readonly nonClaimsDigest: string;
  readonly environmentFingerprint?: string;
}

export const CONTROL_PLANE_AUDIT_OPERATOR_ACTIONS = Object.freeze([
  'operator_authentication',
  'configuration_change',
  'key_rotation',
  'export_configuration',
  'unwired',
] as const);

export interface ControlPlaneAuditOperatorAdministrationPayload {
  readonly schemaVersion: (typeof CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS)['operator-administration'];
  readonly payloadFamily: 'operator-administration';
  readonly action: (typeof CONTROL_PLANE_AUDIT_OPERATOR_ACTIONS)[number];
  readonly evidenceClass: ControlPlaneAuditEventEvidenceClass;
  readonly wired: boolean;
  readonly outcome: 'success' | 'failure' | 'unwired';
  readonly actorDigest?: string;
  readonly operationId?: string;
  readonly reasonCode?: string;
}

export type ControlPlaneAuditPayload =
  | ControlPlaneAuditBundleLifecyclePayload
  | ControlPlaneAuditRoleAssignmentPayload
  | ControlPlaneAuditQuotaAccountingPayload
  | ControlPlaneAuditDynamicPruningPayload
  | ControlPlaneAuditDeploymentValidationPayload
  | ControlPlaneAuditOperatorAdministrationPayload;

/** Explicit unwired evidence for contract-only administration families. */
export function unwiredControlPlaneAuditPayload(
  family: 'role-assignment' | 'operator-administration',
  operationId: string,
):
  | ControlPlaneAuditRoleAssignmentPayload
  | ControlPlaneAuditOperatorAdministrationPayload {
  requireBoundedString(operationId, 'unwired.operationId');
  if (family === 'role-assignment') {
    return Object.freeze({
      schemaVersion: controlPlaneAuditPayloadSchemaVersion(family),
      payloadFamily: family,
      action: 'unwired',
      evidenceClass: 'static',
      wired: false,
      outcome: 'unwired',
      operationId,
    });
  }
  return Object.freeze({
    schemaVersion: controlPlaneAuditPayloadSchemaVersion(family),
    payloadFamily: family,
    action: 'unwired',
    evidenceClass: 'static',
    wired: false,
    outcome: 'unwired',
    operationId,
  });
}
