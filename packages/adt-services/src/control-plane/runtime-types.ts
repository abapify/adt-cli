import type {
  ControlPlaneBundle,
  ControlPlaneBundleValidationInput,
  ControlPlaneCanonicalPrincipal,
  ControlPlaneDeploymentContext,
  ControlPlaneExactOperationRef,
  ControlPlanePayloadFamily,
  ControlPlaneRoleAssignment,
  ControlPlaneSafeBaselineOverlay,
  ControlPlanePruningRule,
  ControlPlaneQuotaPayload,
  ControlPlaneRuntimeSurface,
  ControlPlaneServerCeilingsPayload,
  ControlPlaneValidationGate,
  ControlPlaneValidationReport,
  ControlPlaneEvidenceClass,
} from './types';
import type { WriteSafetyOperationInvocation } from '../write-safety/policy-types';
import type { ControlPlaneAuditCapture } from './audit-producer';
import type { ControlPlaneAuditCaptureEvidence } from './audit-runtime-evidence';

/** Injectable deterministic clock used by runtime activation and authority evaluation. */
export type ControlPlaneClock = () => string;

export interface ControlPlaneRuntimeOptions {
  readonly deployment: ControlPlaneDeploymentContext;
  readonly trustAnchors: ControlPlaneBundleValidationInput['trustAnchors'];
  readonly clock: ControlPlaneClock;
  readonly implementationCeilingMaxima?: NonNullable<
    ControlPlaneBundleValidationInput['implementationCeilingMaxima']
  >;
  readonly unsupportedQuotaDimensions?: NonNullable<
    ControlPlaneBundleValidationInput['unsupportedQuotaDimensions']
  >;
  readonly unsupportedCeilingDimensions?: NonNullable<
    ControlPlaneBundleValidationInput['unsupportedCeilingDimensions']
  >;
  readonly unsupportedRuntimeSurfaces?: NonNullable<
    ControlPlaneBundleValidationInput['unsupportedRuntimeSurfaces']
  >;
  readonly environmentFingerprint?: string;
  /** Optional best-effort centralized-audit capture seam. Capture failure is reported and never changes activation behavior. */
  readonly auditCapture?: ControlPlaneAuditCapture;
}

export interface ControlPlaneRuntimeActivationEvidence {
  /** Explicit distribution/synchronization evidence. This phase has no network sync client. */
  readonly lastSuccessfulSyncAt: string;
  readonly rollbackValidation?: NonNullable<
    ControlPlaneBundleValidationInput['rollbackValidation']
  >;
  readonly rotationContinuity?: NonNullable<
    ControlPlaneBundleValidationInput['rotationContinuity']
  >;
}

export interface ControlPlaneActiveBundleAuthority {
  readonly bundle: ControlPlaneBundle;
  readonly digest: string;
  readonly payloadDigests: Readonly<Record<ControlPlanePayloadFamily, string>>;
  readonly activatedAt: string;
  readonly lastSuccessfulSyncAt: string;
}

/** Non-secret artifact metadata for a successful atomic runtime activation. */
export interface ControlPlaneActivatedArtifact {
  readonly generation: number;
  readonly digest: string;
  readonly activatedAt: string;
  readonly expiresAt: string;
}

export interface ControlPlaneBundleActivationResult {
  readonly activated: boolean;
  readonly report: ControlPlaneValidationReport;
  /** Present only when activation succeeded and runtime state was replaced atomically. */
  readonly activation?: ControlPlaneActivatedArtifact;
  readonly rejectionCode?: string;
  /** Present when audit capture is configured; capture failure is explicit evidence. */
  readonly auditCapture?: readonly ControlPlaneAuditCaptureEvidence[];
}

/** Non-mutating candidate validation outcome with only operator-safe policy metadata. */
export interface ControlPlaneCandidateValidationResult {
  readonly report: ControlPlaneValidationReport;
  readonly validatedCandidate?: {
    readonly generation: number;
    readonly digest: string;
    readonly expiresAt: string;
    readonly maxOfflineUseSeconds: number;
    readonly hasRollbackPins: boolean;
    readonly requiredGates: readonly ControlPlaneValidationGate[];
    readonly allowedEvidenceClasses: readonly ControlPlaneEvidenceClass[];
  };
  readonly rejectionCode?: string;
}

export interface ControlPlaneRuntimeState {
  readonly current?: {
    readonly generation: number;
    readonly canonicalDigest: string;
    readonly bundleId: string;
    readonly expiresAt: string;
  };
  readonly highestObserved?: {
    readonly generation: number;
    readonly canonicalDigest: string;
    readonly bundleId?: string;
    readonly expiresAt?: string;
  };
}

export interface ControlPlaneRollbackRehearsalOptions {
  /** Defaults to true. Workflow composition may suppress inner capture and emit one richer stage payload itself. */
  readonly emitAudit?: boolean;
}

export interface ControlPlaneRollbackRehearsalResult {
  readonly activated: boolean;
  readonly report: ControlPlaneValidationReport;
  readonly evidenceClass: 'mock';
  readonly mutatedRuntime: false;
  /** State of the isolated rehearsal clone after the non-mutating rehearsal attempt. */
  readonly rehearsalState: ControlPlaneRuntimeState;
  readonly supersededGenerationReactivated: boolean;
  readonly expiredLastKnownGoodResurrected: boolean;
  /** Present when audit capture is configured; rehearsal evidence remains mock/non-mutating. */
  readonly auditCapture?: readonly ControlPlaneAuditCaptureEvidence[];
}

export const CONTROL_PLANE_TRUSTED_PRINCIPAL_EVIDENCE_TYPES = Object.freeze([
  'oidc-jwt',
  'trusted-proxy',
  'deployment-workload-credential',
] as const);

export type ControlPlaneTrustedPrincipalEvidenceType =
  (typeof CONTROL_PLANE_TRUSTED_PRINCIPAL_EVIDENCE_TYPES)[number];

/**
 * Secret-free trusted transport evidence. This object must come from the
 * transport/authentication boundary; invocation/tool arguments are never a
 * source for any of these fields.
 */
export interface ControlPlaneTrustedPrincipalEvidence {
  readonly evidenceType: ControlPlaneTrustedPrincipalEvidenceType;
  readonly principal: ControlPlaneCanonicalPrincipal;
  readonly authenticatedAt: string;
  /** Optional operator/transport-owned credential assurance reference, never a secret. */
  readonly credentialReference?: string;
}

export interface ControlPlaneAuthorizationSnapshot {
  readonly principal: ControlPlaneCanonicalPrincipal;
  readonly principalEvidencePresent: boolean;
  readonly principalEvidenceDigest?: string;
  readonly principalEvidenceType?: ControlPlaneTrustedPrincipalEvidenceType;
  readonly authenticatedAt?: string;
  readonly createdAt: string;
  readonly bundleGeneration?: number;
  readonly bundleDigest?: string;
  readonly policyGenerations?: Readonly<
    Record<ControlPlanePayloadFamily, number>
  >;
  readonly deployment: ControlPlaneDeploymentContext;
  readonly lastSuccessfulSyncAt?: string;
  readonly bundleActivationAt?: string;
  readonly bundleExpiresAt?: string;
  readonly bundleMaxOfflineUseSeconds?: number;
  readonly roleAssignments: readonly ControlPlaneRoleAssignment[];
  /**
   * Signed assignments matching the stable quota-accounting principal identity.
   * They select restrictive quota profiles only; write authority still uses
   * `roleAssignments` matched against the full authenticated principal.
   */
  readonly quotaRoleAssignments: readonly ControlPlaneRoleAssignment[];
  readonly identityRoleScopesGeneration?: number;
  readonly safeBaselineOverlay?: ControlPlaneSafeBaselineOverlay;
  readonly pruningRules: readonly ControlPlanePruningRule[];
  readonly pruningSurfaces: readonly ControlPlaneRuntimeSurface[];
  /** Validated typed policy payloads used by narrowing runtime admission layers. */
  readonly quotaPolicy?: ControlPlaneQuotaPayload;
  readonly serverCeilings?: ControlPlaneServerCeilingsPayload;
  readonly effectiveRoleFingerprint: string;
}

export interface ControlPlaneOperationEvaluationContext {
  readonly invocation: WriteSafetyOperationInvocation;
  readonly destinationRef?: string;
}

export interface ControlPlaneAuthorityDecision {
  readonly decision: 'allow' | 'deny';
  readonly reasonCode:
    | 'CONTROL_PLANE_AUTHORITY_ALLOWED'
    | 'CONTROL_PLANE_LOCAL_POLICY_DENIED'
    | 'CONTROL_PLANE_SAFE_BASELINE_ALLOWED'
    | 'CONTROL_PLANE_SAFE_BASELINE_DENIED'
    | 'CONTROL_PLANE_POSITIVE_ROLE_REQUIRED'
    | 'CONTROL_PLANE_SCOPE_CONTEXT_MISSING'
    | 'CONTROL_PLANE_ROLE_EXPLICITLY_DENIED'
    | 'CONTROL_PLANE_UNKNOWN_OPERATION_LOCAL_GOVERNANCE';
  readonly reason: string;
  readonly bundleGeneration?: number;
  readonly effectiveRoleFingerprint: string;
}

/**
 * Stable non-secret destination/scope projection state. Arrays are canonicalized
 * by deterministic UTF-16 ordering before fingerprinting; the closed shape makes
 * transient quota or implementation-specific keys impossible to smuggle in.
 */
export interface ControlPlaneDiscoveryDestinationScopeState {
  readonly classes: readonly string[];
  readonly destinationKeys: readonly string[];
  readonly scopedOperationClass: string | null;
  readonly scopedToolNames: readonly string[];
  readonly safeExecuteOperationId: string | null;
}

export interface ControlPlaneDiscoveryCanonicalInputs {
  readonly runtimeSurface: 'mcp_stdio' | 'mcp_http';
  readonly staticPolicyDigest: string;
  readonly destinationScopeState?: ControlPlaneDiscoveryDestinationScopeState;
  readonly environmentClass?: NonNullable<
    ControlPlaneDeploymentContext['environmentClass']
  >;
}

export interface ControlPlaneDiscoveryProjection {
  readonly fingerprint: string;
  readonly isVisible: (operation: ControlPlaneExactOperationRef) => boolean;
  /** Present when optional dynamic-pruning audit capture is configured. */
  readonly auditCapture?: readonly ControlPlaneAuditCaptureEvidence[];
}
