import type { ControlPlaneBundleRuntime } from './bundle-runtime';
import type {
  ControlPlaneRuntimeActivationEvidence,
  ControlPlaneRuntimeState,
} from './runtime-types';
import type {
  ControlPlaneValidationArtifact,
  ControlPlaneValidationCheck,
} from './types';

export const CONTROL_PLANE_DEPLOYMENT_VALIDATION_WORKFLOW_SCHEMA_VERSION =
  'control-plane-deployment-validation-workflow/v1';

export const CONTROL_PLANE_DEPLOYMENT_VALIDATION_OPERATIONS = Object.freeze([
  'deployment_activation',
  'rollback_activation',
] as const);

export type ControlPlaneDeploymentValidationOperation =
  (typeof CONTROL_PLANE_DEPLOYMENT_VALIDATION_OPERATIONS)[number];

export const CONTROL_PLANE_DEPLOYMENT_VALIDATION_STAGES = Object.freeze([
  'preflight',
  'canary',
  'rollback_rehearsal',
  'activation_gate',
  'activation',
  'postflight',
] as const);

export type ControlPlaneDeploymentValidationStage =
  (typeof CONTROL_PLANE_DEPLOYMENT_VALIDATION_STAGES)[number];

export const CONTROL_PLANE_DEPLOYMENT_VALIDATION_STAGE_STATUSES = Object.freeze(
  ['pass', 'fail', 'unenforced', 'not_run'] as const,
);

export type ControlPlaneDeploymentValidationStageStatus =
  (typeof CONTROL_PLANE_DEPLOYMENT_VALIDATION_STAGE_STATUSES)[number];

export const CONTROL_PLANE_DEPLOYMENT_VALIDATION_EVIDENCE_CLASSES =
  Object.freeze([
    'static',
    'unit',
    'mock',
    'deployment_rehearsal',
    'local_runtime',
  ] as const);

export type ControlPlaneDeploymentValidationEvidenceClass =
  (typeof CONTROL_PLANE_DEPLOYMENT_VALIDATION_EVIDENCE_CLASSES)[number];

export interface ControlPlaneDeploymentValidationSubject {
  readonly artifactType: 'control-plane-bundle';
  readonly schemaVersion: 'control-plane-bundle/v1';
  readonly generation?: number;
  readonly digest?: string;
}

export interface ControlPlaneDeploymentValidationContractVersions {
  readonly workflowReport: typeof CONTROL_PLANE_DEPLOYMENT_VALIDATION_WORKFLOW_SCHEMA_VERSION;
  readonly bundle: 'control-plane-bundle/v1';
  readonly validationReport: 'control-plane-validation/v1';
  readonly deploymentValidationAuditPayload: 'control-plane-audit-deployment-validation/v1';
}

/** Capture health intentionally excludes runtime-controlled event identifiers and producer sequence details. */
export interface ControlPlaneDeploymentValidationAuditCaptureEvidence {
  readonly status: 'captured' | 'capture-failed';
  readonly errorCode?:
    'CP_AUDIT_LOCAL_CAPTURE_FAILED' | 'CP_AUDIT_CAPTURE_EXCEPTION';
}

export interface ControlPlaneDeploymentValidationStageEvidence {
  readonly stage: ControlPlaneDeploymentValidationStage;
  readonly status: ControlPlaneDeploymentValidationStageStatus;
  readonly evidenceClass: ControlPlaneDeploymentValidationEvidenceClass;
  readonly validationReportDigest?: string;
  readonly validationReportStatus?: 'pass' | 'fail';
  readonly artifacts: readonly ControlPlaneValidationArtifact[];
  readonly checks: readonly ControlPlaneValidationCheck[];
  readonly failureCodes: readonly string[];
  /** Present only for stage audit payload(s) offered to the configured capture seam. */
  readonly auditCapture?: readonly ControlPlaneDeploymentValidationAuditCaptureEvidence[];
}

export interface ControlPlaneDeploymentValidationActivationReceipt {
  readonly attempted: boolean;
  readonly admittedByGate: boolean;
  readonly activated: boolean;
  readonly mutatedRuntime: boolean;
  readonly atomicity: 'existing_control_plane_bundle_runtime_atomic_activation';
  readonly rejectionCode?: string;
  readonly artifact?: {
    readonly generation: number;
    readonly digest: string;
    readonly activatedAt: string;
    readonly expiresAt: string;
  };
}

export interface ControlPlaneDeploymentValidationPostflightReceipt {
  readonly activationTime: string;
  readonly bundleGeneration: number;
  readonly bundleDigest: string;
  readonly activationValidationReportDigest: string;
  readonly authorityState:
    'current_bundle_authority' | 'safe_baseline' | 'unavailable';
  readonly authorityEvidenceStatus: 'pass' | 'fail' | 'unenforced';
  /** Process-local time at which authority evidence was observed; absent when the authority read itself failed before sampling. */
  readonly authorityObservedAt?: string;
  readonly auditCaptureState: 'not_configured' | 'captured' | 'capture_failed';
  readonly rollbackAvailability:
    'pinned_target_validated' | 'unenforced' | 'unavailable';
  readonly failureBoundary?: 'activation_already_mutated_no_undo_fabricated';
}

export interface ControlPlaneDeploymentValidationRollbackEvidence {
  readonly rehearsalRequired: true;
  readonly rehearsalAttempted: boolean;
  readonly rehearsalPassed: boolean;
  readonly activatedAfterRehearsal: boolean;
  readonly externalPinsSupplied: boolean;
  readonly supersededGenerationReactivated: boolean;
  readonly expiredLastKnownGoodResurrected: boolean;
}

export interface ControlPlaneDeploymentValidationExpiryEvidence {
  readonly evaluatedAt: string;
  readonly candidateExpiresAt?: string;
  readonly maxOfflineUseSeconds?: number;
  readonly repeatability: 'process_local_time_and_chain_state_dependent';
}

export interface ControlPlaneDeploymentValidationWorkflowReport {
  readonly schemaVersion: typeof CONTROL_PLANE_DEPLOYMENT_VALIDATION_WORKFLOW_SCHEMA_VERSION;
  readonly operation: ControlPlaneDeploymentValidationOperation;
  readonly status: 'pass' | 'fail';
  readonly subject: ControlPlaneDeploymentValidationSubject;
  readonly contractVersions: ControlPlaneDeploymentValidationContractVersions;
  readonly evaluatedAt: string;
  readonly environmentFingerprint?: string;
  readonly stages: readonly ControlPlaneDeploymentValidationStageEvidence[];
  readonly activation: ControlPlaneDeploymentValidationActivationReceipt;
  readonly postflight?: ControlPlaneDeploymentValidationPostflightReceipt;
  readonly rollback?: ControlPlaneDeploymentValidationRollbackEvidence;
  readonly expiry: ControlPlaneDeploymentValidationExpiryEvidence;
  readonly caveats: readonly string[];
  readonly nonClaims: readonly string[];
}

export const CONTROL_PLANE_DEPLOYMENT_VALIDATION_HOOK_STAGES = Object.freeze([
  'canary',
  'postflight',
  'rollback_rehearsal',
] as const);

export type ControlPlaneDeploymentValidationHookStage =
  (typeof CONTROL_PLANE_DEPLOYMENT_VALIDATION_HOOK_STAGES)[number];

export interface ControlPlaneDeploymentValidationHookContext {
  readonly operation: ControlPlaneDeploymentValidationOperation;
  readonly stage: ControlPlaneDeploymentValidationHookStage;
  readonly evidenceClass: 'mock' | 'deployment_rehearsal';
  readonly runtimeState: ControlPlaneRuntimeState;
  readonly artifact?: {
    readonly generation: number;
    readonly digest: string;
  };
  readonly postflightReceipt?: ControlPlaneDeploymentValidationPostflightReceipt;
}

export interface ControlPlaneDeploymentValidationHookResult {
  readonly status: 'pass' | 'fail' | 'unenforced';
}

/** Synchronous bounded rehearsal hook. It is test/rehearsal evidence, never production health proof. */
export interface ControlPlaneDeploymentValidationHook {
  readonly hookId: string;
  readonly stage: ControlPlaneDeploymentValidationHookStage;
  readonly run: (
    context: ControlPlaneDeploymentValidationHookContext,
  ) => ControlPlaneDeploymentValidationHookResult;
}

export interface ControlPlaneDeploymentValidationWorkflowInput {
  readonly runtime: ControlPlaneBundleRuntime;
  readonly activationEvidence: ControlPlaneRuntimeActivationEvidence;
  readonly hooks?: readonly ControlPlaneDeploymentValidationHook[];
}

export const CONTROL_PLANE_DEPLOYMENT_VALIDATION_HOOK_LIMIT = 8;
