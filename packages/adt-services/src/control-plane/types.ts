import type {
  WriteSafetyRiskClass,
  WriteSafetySurface,
} from '../write-safety/types';

export const CONTROL_PLANE_BUNDLE_SCHEMA_VERSION = 'control-plane-bundle/v1';
export const CONTROL_PLANE_SERVER_CEILINGS_SCHEMA_VERSION =
  'control-plane-server-ceilings/v1';
export const CONTROL_PLANE_IDENTITY_ROLES_SCHEMA_VERSION =
  'control-plane-identity/v1';
export const CONTROL_PLANE_QUOTA_SCHEMA_VERSION = 'control-plane-quota/v1';
export const CONTROL_PLANE_PRUNING_SCHEMA_VERSION = 'control-plane-pruning/v1';
export const CONTROL_PLANE_AUDIT_EXPORT_SCHEMA_VERSION =
  'control-plane-audit-export/v1';
export const CONTROL_PLANE_VALIDATION_POLICY_SCHEMA_VERSION =
  'control-plane-validation-policy/v1';
export const CONTROL_PLANE_VALIDATION_REPORT_SCHEMA_VERSION =
  'control-plane-validation/v1';

export const CONTROL_PLANE_PAYLOAD_FAMILIES = [
  'serverCeilings',
  'identityRoleScopes',
  'quotaPolicy',
  'pruningPolicy',
  'auditExport',
  'validationPolicy',
] as const;

export type ControlPlanePayloadFamily =
  (typeof CONTROL_PLANE_PAYLOAD_FAMILIES)[number];

export const CONTROL_PLANE_PAYLOAD_SCHEMA_VERSIONS: Readonly<
  Record<ControlPlanePayloadFamily, string>
> = Object.freeze({
  serverCeilings: CONTROL_PLANE_SERVER_CEILINGS_SCHEMA_VERSION,
  identityRoleScopes: CONTROL_PLANE_IDENTITY_ROLES_SCHEMA_VERSION,
  quotaPolicy: CONTROL_PLANE_QUOTA_SCHEMA_VERSION,
  pruningPolicy: CONTROL_PLANE_PRUNING_SCHEMA_VERSION,
  auditExport: CONTROL_PLANE_AUDIT_EXPORT_SCHEMA_VERSION,
  validationPolicy: CONTROL_PLANE_VALIDATION_POLICY_SCHEMA_VERSION,
});

export const CONTROL_PLANE_RUNTIME_SURFACES = [
  'cli',
  'mcp_stdio',
  'mcp_http',
  'sdk',
  'rest',
  'control_plane_api',
] as const;

export type ControlPlaneRuntimeSurface =
  (typeof CONTROL_PLANE_RUNTIME_SURFACES)[number];

export const CONTROL_PLANE_DEPLOYMENT_CLASSES = [
  'cli_local',
  'mcp_stdio',
  'mcp_http',
  'sdk_embedded',
  'rest_service',
  'validation_rehearsal',
] as const;

export type ControlPlaneDeploymentClass =
  (typeof CONTROL_PLANE_DEPLOYMENT_CLASSES)[number];

export const CONTROL_PLANE_ENVIRONMENT_CLASSES = [
  'development',
  'test',
  'staging',
  'production',
  'rehearsal',
] as const;

export type ControlPlaneEnvironmentClass =
  (typeof CONTROL_PLANE_ENVIRONMENT_CLASSES)[number];

export interface ControlPlaneExactOperationRef {
  readonly surface: WriteSafetySurface;
  readonly operation: string;
  readonly action?: string;
}

export interface ControlPlaneDeploymentSelector {
  readonly deploymentId?: string;
  readonly deploymentClass?: ControlPlaneDeploymentClass;
  readonly environmentClasses?: readonly ControlPlaneEnvironmentClass[];
}

export interface ControlPlaneDigest {
  readonly algorithm: 'sha256';
  readonly value: string;
}

export interface ControlPlaneSignature {
  readonly algorithm: 'Ed25519';
  readonly keyId: string;
  /** Base64-encoded Ed25519 signature over the canonical signed payload. */
  readonly value: string;
}

export interface ControlPlaneSafeBaselineOverlay {
  /**
   * Exact inventory-backed operations that remain visible inside safe
   * baseline. This is a narrowing list only; runtime local policy can still
   * deny every one of them.
   */
  readonly allowedOperations: readonly ControlPlaneExactOperationRef[];
}

export interface ControlPlaneRollbackPins {
  readonly targetPayloadGenerations: Readonly<
    Partial<Record<ControlPlanePayloadFamily, number>>
  >;
  readonly targetPayloadDigests: Readonly<
    Partial<Record<ControlPlanePayloadFamily, string>>
  >;
}

export interface ControlPlaneBundle {
  readonly schemaVersion: typeof CONTROL_PLANE_BUNDLE_SCHEMA_VERSION;
  readonly bundleId: string;
  readonly issuer: string;
  readonly generation: number;
  readonly issuedAt: string;
  readonly activationAt: string;
  readonly expiresAt: string;
  readonly maxOfflineUseSeconds: number;
  readonly deploymentSelector: ControlPlaneDeploymentSelector;
  readonly policyGenerations: Readonly<
    Record<ControlPlanePayloadFamily, number>
  >;
  readonly payloads: ControlPlanePayloads;
  readonly safeBaselineOverlay?: ControlPlaneSafeBaselineOverlay;
  readonly rollback?: ControlPlaneRollbackPins;
  readonly canonicalDigest: ControlPlaneDigest;
  readonly signature: ControlPlaneSignature;
}

export type ControlPlaneSignedPayload = Omit<
  ControlPlaneBundle,
  'canonicalDigest' | 'signature'
>;

export interface ControlPlanePayloads {
  readonly serverCeilings: ControlPlaneServerCeilingsPayload;
  readonly identityRoleScopes: ControlPlaneIdentityRolesPayload;
  readonly quotaPolicy: ControlPlaneQuotaPayload;
  readonly pruningPolicy: ControlPlanePruningPayload;
  readonly auditExport: ControlPlaneAuditExportPayload;
  readonly validationPolicy: ControlPlaneValidationPolicyPayload;
}

export const CONTROL_PLANE_CEILING_DIMENSIONS = [
  'edge_admission_rate',
  'invocation_dispatch',
  'sap_concurrency',
  'sap_request_rate',
  'session_concurrency',
  'queue_occupancy',
  'queue_wait',
  'mutation_admission',
] as const;

export type ControlPlaneCeilingDimension =
  (typeof CONTROL_PLANE_CEILING_DIMENSIONS)[number];

export interface ControlPlaneCeilingRule {
  readonly dimension: ControlPlaneCeilingDimension;
  readonly limit: number;
  readonly windowSeconds?: number;
  readonly surfaces: readonly ControlPlaneRuntimeSurface[];
}

export interface ControlPlaneServerCeilingProfile {
  readonly profileId: string;
  readonly ceilings: readonly ControlPlaneCeilingRule[];
}

export interface ControlPlaneServerCeilingsPayload {
  readonly schemaVersion: typeof CONTROL_PLANE_SERVER_CEILINGS_SCHEMA_VERSION;
  readonly profiles: readonly ControlPlaneServerCeilingProfile[];
}

export const CONTROL_PLANE_PRINCIPAL_KINDS = [
  'person',
  'service',
  'workload',
  'group',
  'anonymous_credential_bucket',
] as const;

export type ControlPlanePrincipalKind =
  (typeof CONTROL_PLANE_PRINCIPAL_KINDS)[number];

export interface ControlPlaneCanonicalPrincipal {
  readonly kind: ControlPlanePrincipalKind;
  /** Trusted issuer/authority or deployment-owned proxy namespace authority. */
  readonly issuer: string;
  /** Stable subject inside that issuer namespace; never a display name. */
  readonly subject: string;
  readonly proxyNamespace?: string;
  readonly tenant?: string;
  readonly clientAttestation?: string;
  readonly credentialAssurance?: string;
}

export interface ControlPlaneRoleScope {
  readonly allowOperations?: readonly ControlPlaneExactOperationRef[];
  readonly denyOperations?: readonly ControlPlaneExactOperationRef[];
  readonly allowObjectTypes?: readonly string[];
  readonly denyObjectTypes?: readonly string[];
  readonly allowPackagePatterns?: readonly string[];
  readonly denyPackagePatterns?: readonly string[];
  readonly allowTransports?: readonly string[];
  readonly denyTransports?: readonly string[];
  readonly riskClasses?: readonly WriteSafetyRiskClass[];
  readonly destinationRefs?: readonly string[];
  readonly deploymentClasses?: readonly ControlPlaneDeploymentClass[];
  readonly environmentClasses?: readonly ControlPlaneEnvironmentClass[];
  readonly quotaProfileRefs?: readonly string[];
  readonly serverCeilingProfileRefs?: readonly string[];
}

export interface ControlPlaneRoleAssignment {
  readonly assignmentId: string;
  readonly generation: number;
  readonly principal: ControlPlaneCanonicalPrincipal;
  readonly roleId: string;
  readonly scope: ControlPlaneRoleScope;
  readonly notBefore: string;
  readonly expiresAt: string;
  readonly maxOfflineUseSeconds: number;
  readonly revocationGeneration?: number;
  readonly provenance: {
    readonly source: string;
    readonly sourceGeneration: number;
    readonly mappingGeneration: number;
  };
}

export interface ControlPlaneIdentityRolesPayload {
  readonly schemaVersion: typeof CONTROL_PLANE_IDENTITY_ROLES_SCHEMA_VERSION;
  readonly assignments: readonly ControlPlaneRoleAssignment[];
}

export const CONTROL_PLANE_QUOTA_DIMENSIONS = [
  'invocation_dispatch',
  'sap_network_start',
  'mutation_dispatch',
  'sap_concurrency',
  'session_concurrency',
  'control_plane_api_operation',
] as const;

export type ControlPlaneQuotaDimension =
  (typeof CONTROL_PLANE_QUOTA_DIMENSIONS)[number];

export const CONTROL_PLANE_QUOTA_MODES = [
  'strict_governed',
  'bounded_local_approximation',
  'disabled',
] as const;

export type ControlPlaneQuotaMode = (typeof CONTROL_PLANE_QUOTA_MODES)[number];

export interface ControlPlaneQuotaDimensionPolicy {
  readonly dimension: ControlPlaneQuotaDimension;
  readonly mode: ControlPlaneQuotaMode;
  readonly limit?: number;
  readonly windowSeconds?: number;
  readonly localAllocation?: number;
  readonly surfaces: readonly ControlPlaneRuntimeSurface[];
}

export interface ControlPlaneQuotaProfile {
  readonly profileId: string;
  readonly dimensions: readonly ControlPlaneQuotaDimensionPolicy[];
}

export interface ControlPlaneWeightedOperationCost {
  readonly inventoryEntryId: string;
  readonly dimension: Extract<
    ControlPlaneQuotaDimension,
    'invocation_dispatch' | 'sap_network_start' | 'mutation_dispatch'
  >;
  readonly cost: number;
}

export interface ControlPlaneQuotaPayload {
  readonly schemaVersion: typeof CONTROL_PLANE_QUOTA_SCHEMA_VERSION;
  readonly profiles: readonly ControlPlaneQuotaProfile[];
  readonly weightedCosts: readonly ControlPlaneWeightedOperationCost[];
}

export const CONTROL_PLANE_PRUNING_FINGERPRINT_INPUTS = [
  'runtimeSurface',
  'staticPolicyDigest',
  'validatedBundleGeneration',
  'canonicalPrincipalIdentity',
  'effectiveRoleFingerprint',
  'roleAssignmentGeneration',
  'destinationScopeState',
  'environmentClass',
  'pruningContractVersion',
] as const;

export type ControlPlanePruningFingerprintInput =
  (typeof CONTROL_PLANE_PRUNING_FINGERPRINT_INPUTS)[number];

export interface ControlPlanePruningRule {
  readonly ruleId: string;
  readonly operations: readonly ControlPlaneExactOperationRef[];
  readonly visibility:
    | 'hide_when_scope_evidence_missing'
    | 'hide_when_role_denied'
    | 'show_when_statically_served';
}

export interface ControlPlanePruningPayload {
  readonly schemaVersion: typeof CONTROL_PLANE_PRUNING_SCHEMA_VERSION;
  readonly fingerprintInputs: readonly ControlPlanePruningFingerprintInput[];
  readonly identityBinding: 'effective-role-fingerprint';
  readonly surfaces: readonly ControlPlaneRuntimeSurface[];
  readonly rules: readonly ControlPlanePruningRule[];
}

export const CONTROL_PLANE_AUDIT_PAYLOAD_FAMILIES = [
  'bundle-lifecycle',
  'role-assignment',
  'quota-accounting',
  'dynamic-pruning',
  'deployment-validation',
  'operator-administration',
] as const;

export type ControlPlaneAuditPayloadFamily =
  (typeof CONTROL_PLANE_AUDIT_PAYLOAD_FAMILIES)[number];

export const CONTROL_PLANE_PROHIBITED_AUDIT_FIELDS = [
  'credentials',
  'signingPrivateKeys',
  'sourceCode',
  'arbitraryToolInput',
  'sapPasswords',
  'bearerTokens',
  'rawUrls',
  'unverifiedPrincipalClaims',
] as const;

export type ControlPlaneProhibitedAuditField =
  (typeof CONTROL_PLANE_PROHIBITED_AUDIT_FIELDS)[number];

export interface ControlPlaneAuditExportPayload {
  readonly schemaVersion: typeof CONTROL_PLANE_AUDIT_EXPORT_SCHEMA_VERSION;
  readonly envelopeLineage: 'centralized-audit-envelope/v1';
  readonly payloadFamilies: readonly ControlPlaneAuditPayloadFamily[];
  readonly exportMode: 'disabled' | 'local_spool' | 'operator_configured';
  readonly endpointRef?: string;
  readonly sequenceGapMode: 'marker_required';
  readonly prohibitedFields: readonly ControlPlaneProhibitedAuditField[];
}

export const CONTROL_PLANE_EVIDENCE_CLASSES = [
  'static',
  'unit',
  'mock',
  'emulator',
  'integration',
  'deployment_rehearsal',
  'live_service',
] as const;

export type ControlPlaneEvidenceClass =
  (typeof CONTROL_PLANE_EVIDENCE_CLASSES)[number];

export const CONTROL_PLANE_VALIDATION_GATES = [
  'preflight',
  'canary',
  'activation',
  'postflight',
  'rollback',
] as const;

export type ControlPlaneValidationGate =
  (typeof CONTROL_PLANE_VALIDATION_GATES)[number];

export interface ControlPlaneValidationPolicyPayload {
  readonly schemaVersion: typeof CONTROL_PLANE_VALIDATION_POLICY_SCHEMA_VERSION;
  readonly requiredGates: readonly ControlPlaneValidationGate[];
  readonly allowedEvidenceClasses: readonly ControlPlaneEvidenceClass[];
}

export interface ControlPlaneTrustAnchor {
  readonly keyId: string;
  /** Base64-encoded SubjectPublicKeyInfo DER for an Ed25519 public key. */
  readonly publicKeySpkiBase64: string;
  readonly validFrom?: string;
  readonly validUntil?: string;
}

export interface ControlPlaneRotationContinuityEvidence {
  readonly evidenceType:
    | 'trusted-key-signature'
    | 'preauthorized-next-key-digest'
    | 'operator-re-enrollment';
  readonly fromKeyId: string;
  readonly toKeyId: string;
  readonly evidenceDigest?: string;
  readonly generation?: number;
}

export interface ControlPlaneDeploymentContext {
  readonly deploymentId?: string;
  readonly deploymentClass?: ControlPlaneDeploymentClass;
  readonly environmentClass?: ControlPlaneEnvironmentClass;
}

export interface ControlPlaneObservedBundleState {
  readonly generation: number;
  readonly canonicalDigest: string;
  readonly bundleId?: string;
  readonly expiresAt?: string;
}

export interface ControlPlaneRollbackValidationInput {
  readonly pins: ControlPlaneRollbackPins;
  readonly lastKnownGoodBundleExpiresAt: string;
}

export interface ControlPlaneBundleValidationInput {
  readonly now: string;
  readonly trustAnchors: readonly ControlPlaneTrustAnchor[];
  readonly deployment: ControlPlaneDeploymentContext;
  readonly highestObserved?: ControlPlaneObservedBundleState;
  readonly current?: ControlPlaneObservedBundleState;
  readonly rollbackValidation?: ControlPlaneRollbackValidationInput;
  readonly rotationContinuity?: readonly ControlPlaneRotationContinuityEvidence[];
  readonly implementationCeilingMaxima?: Readonly<
    Partial<Record<ControlPlaneCeilingDimension, number>>
  >;
  readonly unsupportedQuotaDimensions?: readonly ControlPlaneQuotaDimension[];
  readonly unsupportedCeilingDimensions?: readonly ControlPlaneCeilingDimension[];
  readonly unsupportedRuntimeSurfaces?: readonly ControlPlaneRuntimeSurface[];
  /** Last successful control-plane synchronization used to evaluate offline-window exhaustion. */
  readonly lastSuccessfulSyncAt?: string;
  readonly environmentFingerprint?: string;
}

export const CONTROL_PLANE_VALIDATION_STATUSES = [
  'pass',
  'fail',
  'unenforced',
] as const;

export type ControlPlaneValidationStatus =
  (typeof CONTROL_PLANE_VALIDATION_STATUSES)[number];

export interface ControlPlaneValidationCheck {
  readonly code: string;
  readonly status: ControlPlaneValidationStatus;
  readonly message: string;
  readonly evidenceClass: ControlPlaneEvidenceClass;
}

export interface ControlPlaneValidationArtifact {
  readonly artifactType: 'bundle' | ControlPlanePayloadFamily;
  readonly generation: number;
  readonly digest: string;
  readonly schemaVersion: string;
}

export interface ControlPlaneValidationReport {
  readonly schemaVersion: typeof CONTROL_PLANE_VALIDATION_REPORT_SCHEMA_VERSION;
  readonly status: 'pass' | 'fail';
  readonly subject: {
    readonly artifactType: 'control-plane-bundle';
    readonly bundleId?: string;
    readonly generation?: number;
    readonly digest?: string;
  };
  readonly checks: readonly ControlPlaneValidationCheck[];
  readonly artifacts: readonly ControlPlaneValidationArtifact[];
  readonly evidenceClass: ControlPlaneEvidenceClass;
  readonly environmentFingerprint?: string;
  readonly nonClaims: readonly string[];
}

/** Shared deterministic-rejection contract for local audit validation and collector adapters. */
export class ControlPlaneDeterministicRejectionError extends Error {}

export class ControlPlaneContractError extends ControlPlaneDeterministicRejectionError {
  override readonly name = 'ControlPlaneContractError';
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}
