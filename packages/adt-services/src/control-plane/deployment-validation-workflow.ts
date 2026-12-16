import { digestControlPlaneJson } from './canonical';
import type { ControlPlaneAuditCaptureEvidence } from './audit-runtime-evidence';
import {
  controlPlaneDeploymentValidationAuditCorrelation,
  controlPlaneDeploymentValidationStageAuditPayload,
} from './deployment-validation-audit';
import {
  CONTROL_PLANE_DEPLOYMENT_VALIDATION_CAVEATS,
  CONTROL_PLANE_DEPLOYMENT_VALIDATION_NON_CLAIMS,
  controlPlaneDeploymentValidationContractVersions,
  validateControlPlaneDeploymentValidationWorkflowReport,
} from './deployment-validation-report';
import {
  CONTROL_PLANE_DEPLOYMENT_VALIDATION_WORKFLOW_SCHEMA_VERSION,
  type ControlPlaneDeploymentValidationAuditCaptureEvidence,
  type ControlPlaneDeploymentValidationEvidenceClass,
  type ControlPlaneDeploymentValidationHook,
  type ControlPlaneDeploymentValidationOperation,
  type ControlPlaneDeploymentValidationPostflightReceipt,
  type ControlPlaneDeploymentValidationStage,
  type ControlPlaneDeploymentValidationStageEvidence,
  type ControlPlaneDeploymentValidationSubject,
  type ControlPlaneDeploymentValidationWorkflowInput,
  type ControlPlaneDeploymentValidationWorkflowReport,
} from './deployment-validation-types';
import { workflowCheck } from './deployment-validation-check';
import { runStageHooks, validateHooks } from './deployment-validation-hooks';
import {
  preflightValidationPolicyChecks,
  validationPolicyAllows,
} from './deployment-validation-policy';
import { freezeControlPlaneData } from './runtime-freeze';
import type {
  ControlPlaneBundleActivationResult,
  ControlPlaneCandidateValidationResult,
} from './runtime-types';
import {
  ControlPlaneContractError,
  type ControlPlaneValidationCheck,
  type ControlPlaneValidationReport,
} from './types';

const ENVIRONMENT_FINGERPRINT_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;

function requireSafeEnvironmentFingerprint(
  fingerprint: string | undefined,
): void {
  if (fingerprint === undefined) return;
  if (!ENVIRONMENT_FINGERPRINT_PATTERN.test(fingerprint)) {
    throw new ControlPlaneContractError(
      'CP_WORKFLOW_ENVIRONMENT_FINGERPRINT_INVALID',
      'Workflow environment fingerprint must be bounded non-URL operator evidence.',
    );
  }
}

function optionalField<Key extends string, Value>(
  key: Key,
  value: Value | undefined,
): Partial<Record<Key, Value>> {
  if (value === undefined) return {};
  return { [key]: value } as Partial<Record<Key, Value>>;
}

function snapshotWorkflowData<T>(value: T): T {
  try {
    return freezeControlPlaneData(structuredClone(value));
  } catch {
    throw new ControlPlaneContractError(
      'CP_WORKFLOW_INPUT_SNAPSHOT_INVALID',
      'Workflow candidate and activation evidence must be cloneable contract data before rehearsal hooks run.',
    );
  }
}

function uniqueCodes(
  codes: readonly (string | undefined)[],
): readonly string[] {
  return Object.freeze([
    ...new Set(codes.filter((code): code is string => code !== undefined)),
  ]);
}

function stageStatus(
  checks: readonly ControlPlaneValidationCheck[],
): 'pass' | 'fail' | 'unenforced' {
  if (checks.some((check) => check.status === 'fail')) return 'fail';
  if (checks.some((check) => check.status === 'unenforced')) {
    return 'unenforced';
  }
  return 'pass';
}

function reportDigest(report: ControlPlaneValidationReport): string {
  return digestControlPlaneJson(report);
}

function makeStage(input: {
  readonly stage: ControlPlaneDeploymentValidationStage;
  readonly evidenceClass: ControlPlaneDeploymentValidationEvidenceClass;
  readonly checks: readonly ControlPlaneValidationCheck[];
  readonly failureCodes?: readonly string[];
  readonly report?: ControlPlaneValidationReport;
  readonly auditCapture?: readonly ControlPlaneAuditCaptureEvidence[];
}): ControlPlaneDeploymentValidationStageEvidence {
  return freezeControlPlaneData({
    stage: input.stage,
    status: stageStatus(input.checks),
    evidenceClass: input.evidenceClass,
    ...(input.report
      ? {
          validationReportDigest: reportDigest(input.report),
          validationReportStatus: input.report.status,
        }
      : {}),
    artifacts: input.report?.artifacts ?? Object.freeze([]),
    checks: Object.freeze(input.checks),
    failureCodes: Object.freeze(input.failureCodes ?? []),
    ...(input.auditCapture ? { auditCapture: input.auditCapture } : {}),
  });
}

function notRunStage(
  stage: ControlPlaneDeploymentValidationStage,
  evidenceClass: ControlPlaneDeploymentValidationEvidenceClass,
): ControlPlaneDeploymentValidationStageEvidence {
  return freezeControlPlaneData({
    stage,
    status: 'not_run' as const,
    evidenceClass,
    artifacts: Object.freeze([]),
    checks: Object.freeze([]),
    failureCodes: Object.freeze([]),
  });
}

function auditStateChecks(
  evidence: readonly ControlPlaneAuditCaptureEvidence[] | undefined,
): readonly ControlPlaneValidationCheck[] {
  if (evidence === undefined) {
    return [
      workflowCheck(
        'CP_WORKFLOW_AUDIT_CAPTURE_NOT_CONFIGURED',
        'unenforced',
        'No audit capture hook is configured; audit evidence is explicitly unenforced.',
      ),
    ];
  }
  if (evidence.some((item) => item.status === 'capture-failed')) {
    return [
      workflowCheck(
        'CP_WORKFLOW_AUDIT_CAPTURE_FAILED',
        'unenforced',
        'Audit capture failed; capture failure is explicit best-effort evidence and does not change authority outcomes.',
      ),
    ];
  }
  return [
    workflowCheck(
      'CP_WORKFLOW_AUDIT_CAPTURE_CAPTURED',
      'pass',
      'Workflow audit evidence was accepted by the configured local capture seam.',
    ),
  ];
}

function sanitizeAuditCaptureEvidence(
  evidence: readonly ControlPlaneAuditCaptureEvidence[],
): readonly ControlPlaneDeploymentValidationAuditCaptureEvidence[] {
  // Workflow reports need capture health, not runtime-controlled event IDs.
  // Omitting those identifiers prevents a custom event-ID factory from placing
  // URL-shaped or otherwise uncontrolled text into operator report evidence.
  return Object.freeze(
    evidence.map((item) =>
      Object.freeze({
        status: item.status,
        ...(item.errorCode ? { errorCode: item.errorCode } : {}),
      }),
    ),
  );
}

function appendAuditState(
  stage: ControlPlaneDeploymentValidationStageEvidence,
  evidence: readonly ControlPlaneAuditCaptureEvidence[] | undefined,
): ControlPlaneDeploymentValidationStageEvidence {
  const sanitized = evidence
    ? sanitizeAuditCaptureEvidence(evidence)
    : undefined;
  return freezeControlPlaneData({
    ...stage,
    checks: Object.freeze([...stage.checks, ...auditStateChecks(evidence)]),
    ...(sanitized ? { auditCapture: sanitized } : {}),
  });
}

function captureWorkflowStageAudit(input: {
  readonly runtime: ControlPlaneDeploymentValidationWorkflowInput['runtime'];
  readonly stage: ControlPlaneDeploymentValidationStageEvidence;
  readonly action: 'preflight' | 'canary' | 'postflight' | 'rollback_rehearsal';
  readonly subject: ControlPlaneDeploymentValidationSubject;
  readonly environmentFingerprint?: string;
  readonly validationReportDigest?: string;
}): ControlPlaneDeploymentValidationStageEvidence {
  const payload = controlPlaneDeploymentValidationStageAuditPayload({
    stage: input.stage,
    action: input.action,
    ...optionalField('environmentFingerprint', input.environmentFingerprint),
  });
  const validationReportDigest =
    input.validationReportDigest ?? input.stage.validationReportDigest;
  const evidence = input.runtime.captureAuditEvidence(
    payload,
    controlPlaneDeploymentValidationAuditCorrelation({
      subject: input.subject,
      ...optionalField('validationReportDigest', validationReportDigest),
    }),
  );
  return appendAuditState(input.stage, evidence ? [evidence] : undefined);
}

function subjectFromCandidate(
  validation: ControlPlaneCandidateValidationResult,
): ControlPlaneDeploymentValidationSubject {
  const candidate = validation.validatedCandidate;
  return freezeControlPlaneData({
    artifactType: 'control-plane-bundle' as const,
    schemaVersion: 'control-plane-bundle/v1' as const,
    ...(candidate
      ? { generation: candidate.generation, digest: candidate.digest }
      : {}),
  });
}

function preflightStage(input: {
  readonly operation: ControlPlaneDeploymentValidationOperation;
  readonly validation: ControlPlaneCandidateValidationResult;
  readonly externalPinsSupplied: boolean;
}): ControlPlaneDeploymentValidationStageEvidence {
  const report = input.validation.report;
  const checks: ControlPlaneValidationCheck[] = [];
  if (report.status === 'pass') {
    checks.push(
      workflowCheck(
        'CP_WORKFLOW_PREFLIGHT_VALIDATION_PASS',
        'pass',
        'Candidate bundle passed non-mutating offline validation.',
      ),
    );
  } else {
    checks.push(
      workflowCheck(
        'CP_WORKFLOW_PREFLIGHT_VALIDATION_FAILED',
        'fail',
        'Candidate bundle failed non-mutating offline validation.',
      ),
    );
  }
  checks.push(...preflightValidationPolicyChecks(input));
  if (input.operation === 'rollback_activation' && report.status === 'pass') {
    checks.push(rollbackMetadataCheck(input.validation));
    checks.push(rollbackPinsInputCheck(input.externalPinsSupplied));
  }
  return makeStage({
    stage: 'preflight',
    evidenceClass: 'static',
    checks,
    failureCodes: uniqueCodes([
      ...report.checks
        .filter((check) => check.status === 'fail')
        .map((check) => check.code),
      input.validation.rejectionCode,
      ...checks
        .filter((check) => check.status === 'fail')
        .map((check) => check.code),
    ]),
    report,
  });
}

function rollbackMetadataCheck(
  validation: ControlPlaneCandidateValidationResult,
): ControlPlaneValidationCheck {
  if (validation.validatedCandidate?.hasRollbackPins) {
    return workflowCheck(
      'CP_WORKFLOW_ROLLBACK_METADATA_PRESENT',
      'pass',
      'Rollback candidate carries rollback target metadata for external pin validation.',
    );
  }
  return workflowCheck(
    'CP_WORKFLOW_ROLLBACK_METADATA_REQUIRED',
    'fail',
    'Rollback workflow requires a newly issued bundle carrying rollback target metadata.',
  );
}

function rollbackPinsInputCheck(
  externalPinsSupplied: boolean,
): ControlPlaneValidationCheck {
  if (externalPinsSupplied) {
    return workflowCheck(
      'CP_WORKFLOW_ROLLBACK_EXTERNAL_PINS_PRESENT',
      'pass',
      'External pinned last-known-good rollback evidence was supplied for validation.',
    );
  }
  return workflowCheck(
    'CP_WORKFLOW_ROLLBACK_EXTERNAL_PINS_REQUIRED',
    'fail',
    'Rollback workflow requires externally supplied pinned last-known-good evidence.',
  );
}

function artifactContext(
  validation: ControlPlaneCandidateValidationResult,
): { readonly generation: number; readonly digest: string } | undefined {
  const candidate = validation.validatedCandidate;
  if (!candidate) return undefined;
  return Object.freeze({
    generation: candidate.generation,
    digest: candidate.digest,
  });
}

function canaryActivationCheck(
  activation: ControlPlaneBundleActivationResult,
): ControlPlaneValidationCheck {
  if (activation.activated) {
    return workflowCheck(
      'CP_WORKFLOW_CANARY_ACTIVATION_PASS',
      'pass',
      'Isolated runtime clone activation passed existing atomic validation and activation behavior.',
      'mock',
    );
  }
  return workflowCheck(
    'CP_WORKFLOW_CANARY_ACTIVATION_REJECTED',
    'fail',
    'Isolated runtime clone activation was rejected by existing validation behavior.',
    'mock',
  );
}

function canaryPolicyCheck(
  activation: ControlPlaneBundleActivationResult,
  validation: ControlPlaneCandidateValidationResult,
): ControlPlaneValidationCheck[] {
  if (!activation.activated) return [];
  if (validationPolicyAllows(validation, 'mock')) return [];
  return [
    workflowCheck(
      'CP_WORKFLOW_VALIDATION_POLICY_EVIDENCE_CLASS_FORBIDDEN',
      'fail',
      'Signed validation policy does not allow the mock evidence class required for canary rehearsal.',
      'mock',
    ),
  ];
}

function canaryHookChecks(input: {
  readonly hooks: readonly ControlPlaneDeploymentValidationHook[];
  readonly validation: ControlPlaneCandidateValidationResult;
  readonly rehearsal: ControlPlaneDeploymentValidationWorkflowInput['runtime'];
  readonly activation: ControlPlaneBundleActivationResult;
}): readonly ControlPlaneValidationCheck[] {
  if (!input.activation.activated) return Object.freeze([]);
  return runStageHooks({
    hooks: input.hooks,
    stage: 'canary',
    context: {
      operation: 'deployment_activation',
      stage: 'canary',
      evidenceClass: 'mock',
      runtimeState: input.rehearsal.state(),
      ...optionalField('artifact', artifactContext(input.validation)),
    },
  });
}

function canaryStage(input: {
  readonly runtime: ControlPlaneDeploymentValidationWorkflowInput['runtime'];
  readonly candidate: unknown;
  readonly activationEvidence: ControlPlaneDeploymentValidationWorkflowInput['activationEvidence'];
  readonly validation: ControlPlaneCandidateValidationResult;
  readonly hooks: readonly ControlPlaneDeploymentValidationHook[];
}): ControlPlaneDeploymentValidationStageEvidence {
  const rehearsal = input.runtime.createIsolatedRehearsalRuntime();
  const activation = rehearsal.activateBundle(
    input.candidate,
    input.activationEvidence,
  );
  const checks: ControlPlaneValidationCheck[] = [
    canaryActivationCheck(activation),
    canaryAuthorityCheck(rehearsal, activation),
    ...canaryPolicyCheck(activation, input.validation),
    ...canaryHookChecks({
      hooks: input.hooks,
      validation: input.validation,
      rehearsal,
      activation,
    }),
  ];
  return makeStage({
    stage: 'canary',
    evidenceClass: 'mock',
    checks,
    failureCodes: uniqueCodes([
      activation.rejectionCode,
      ...checks
        .filter((check) => check.status === 'fail')
        .map((check) => check.code),
    ]),
    report: activation.report,
  });
}

function canaryAuthorityCheck(
  rehearsal: ControlPlaneDeploymentValidationWorkflowInput['runtime'],
  activation: ControlPlaneBundleActivationResult,
): ControlPlaneValidationCheck {
  if (!activation.activated) {
    return workflowCheck(
      'CP_WORKFLOW_CANARY_AUTHORITY_UNENFORCED',
      'unenforced',
      'Canary authority readiness is unenforced because rehearsal activation was rejected.',
      'mock',
    );
  }
  let authority: ReturnType<typeof rehearsal.currentAuthority>;
  try {
    authority = rehearsal.currentAuthority();
  } catch {
    return workflowCheck(
      'CP_WORKFLOW_CANARY_AUTHORITY_UNAVAILABLE',
      'fail',
      'Isolated clone does not expose current process-local authority evidence after activation.',
      'mock',
    );
  }
  if (authority?.digest === activation.activation?.digest) {
    return workflowCheck(
      'CP_WORKFLOW_CANARY_AUTHORITY_READY',
      'pass',
      'Isolated clone exposes current process-local authority for the activated artifact digest.',
      'mock',
    );
  }
  return workflowCheck(
    'CP_WORKFLOW_CANARY_AUTHORITY_UNAVAILABLE',
    'fail',
    'Isolated clone does not expose current process-local authority evidence after activation.',
    'mock',
  );
}

function rollbackActivationCheck(
  rehearsal: ReturnType<
    ControlPlaneDeploymentValidationWorkflowInput['runtime']['rehearseRollback']
  >,
): ControlPlaneValidationCheck {
  if (rehearsal.activated) {
    return workflowCheck(
      'CP_WORKFLOW_ROLLBACK_REHEARSAL_ACTIVATION_PASS',
      'pass',
      'Non-mutating rollback rehearsal clone activation passed existing validation behavior.',
      'mock',
    );
  }
  return workflowCheck(
    'CP_WORKFLOW_ROLLBACK_REHEARSAL_REJECTED',
    'fail',
    'Non-mutating rollback rehearsal clone activation was rejected.',
    'mock',
  );
}

function rollbackSafetyChecks(
  rehearsal: ReturnType<
    ControlPlaneDeploymentValidationWorkflowInput['runtime']['rehearseRollback']
  >,
): ControlPlaneValidationCheck[] {
  const checks: ControlPlaneValidationCheck[] = [];
  if (rehearsal.supersededGenerationReactivated) {
    checks.push(
      workflowCheck(
        'CP_WORKFLOW_ROLLBACK_SUPERSEDED_REACTIVATION',
        'fail',
        'Rollback evidence indicates an impossible superseded-generation reactivation.',
        'mock',
      ),
    );
  }
  if (rehearsal.expiredLastKnownGoodResurrected) {
    checks.push(
      workflowCheck(
        'CP_WORKFLOW_ROLLBACK_EXPIRED_TARGET_RESURRECTED',
        'fail',
        'Rollback evidence indicates expired last-known-good privilege resurrection.',
        'mock',
      ),
    );
  }
  return checks;
}

function rollbackPolicyCheck(
  rehearsal: ReturnType<
    ControlPlaneDeploymentValidationWorkflowInput['runtime']['rehearseRollback']
  >,
  validation: ControlPlaneCandidateValidationResult,
): ControlPlaneValidationCheck[] {
  if (!rehearsal.activated) return [];
  if (validationPolicyAllows(validation, 'mock')) return [];
  return [
    workflowCheck(
      'CP_WORKFLOW_VALIDATION_POLICY_EVIDENCE_CLASS_FORBIDDEN',
      'fail',
      'Signed validation policy does not allow the mock evidence class required for rollback rehearsal.',
      'mock',
    ),
  ];
}

function rollbackHookChecks(input: {
  readonly hooks: readonly ControlPlaneDeploymentValidationHook[];
  readonly validation: ControlPlaneCandidateValidationResult;
  readonly rehearsal: ReturnType<
    ControlPlaneDeploymentValidationWorkflowInput['runtime']['rehearseRollback']
  >;
}): readonly ControlPlaneValidationCheck[] {
  if (!input.rehearsal.activated) return Object.freeze([]);
  return runStageHooks({
    hooks: input.hooks,
    stage: 'rollback_rehearsal',
    context: {
      operation: 'rollback_activation',
      stage: 'rollback_rehearsal',
      evidenceClass: 'mock',
      runtimeState: input.rehearsal.rehearsalState,
      ...optionalField('artifact', artifactContext(input.validation)),
    },
  });
}

function rollbackFailureCodes(input: {
  readonly rehearsal: ReturnType<
    ControlPlaneDeploymentValidationWorkflowInput['runtime']['rehearseRollback']
  >;
  readonly checks: readonly ControlPlaneValidationCheck[];
}): readonly string[] {
  const rehearsalFailure = input.rehearsal.activated
    ? undefined
    : input.rehearsal.report.checks.find((check) => check.status === 'fail')
        ?.code;
  return uniqueCodes([
    rehearsalFailure,
    ...input.checks
      .filter((check) => check.status === 'fail')
      .map((check) => check.code),
  ]);
}

function rollbackRehearsalStage(input: {
  readonly runtime: ControlPlaneDeploymentValidationWorkflowInput['runtime'];
  readonly candidate: unknown;
  readonly activationEvidence: ControlPlaneDeploymentValidationWorkflowInput['activationEvidence'];
  readonly validation: ControlPlaneCandidateValidationResult;
  readonly hooks: readonly ControlPlaneDeploymentValidationHook[];
}): {
  readonly stage: ControlPlaneDeploymentValidationStageEvidence;
  readonly rehearsal: ReturnType<
    ControlPlaneDeploymentValidationWorkflowInput['runtime']['rehearseRollback']
  >;
} {
  const rehearsal = input.runtime.rehearseRollback(
    input.candidate,
    input.activationEvidence,
    { emitAudit: false },
  );
  const checks: ControlPlaneValidationCheck[] = [
    rollbackActivationCheck(rehearsal),
    ...rollbackSafetyChecks(rehearsal),
    ...rollbackPolicyCheck(rehearsal, input.validation),
    ...rollbackHookChecks({
      hooks: input.hooks,
      validation: input.validation,
      rehearsal,
    }),
  ];
  const stage = makeStage({
    stage: 'rollback_rehearsal',
    evidenceClass: 'mock',
    checks,
    failureCodes: rollbackFailureCodes({ rehearsal, checks }),
    report: rehearsal.report,
  });
  return Object.freeze({ stage, rehearsal });
}

function activationGateStage(input: {
  readonly preflight: ControlPlaneDeploymentValidationStageEvidence;
  readonly rehearsal: ControlPlaneDeploymentValidationStageEvidence;
}): ControlPlaneDeploymentValidationStageEvidence {
  const admitted =
    input.preflight.status === 'pass' && input.rehearsal.status === 'pass';
  return makeStage({
    stage: 'activation_gate',
    evidenceClass: 'static',
    checks: [
      admitted
        ? workflowCheck(
            'CP_WORKFLOW_ACTIVATION_GATE_ADMITTED',
            'pass',
            'Preflight and non-mutating rehearsal evidence passed; production activation is admitted.',
          )
        : workflowCheck(
            'CP_WORKFLOW_ACTIVATION_GATE_DENIED',
            'fail',
            'Activation gate is fail-closed because preflight or rehearsal evidence did not pass.',
          ),
    ],
    failureCodes: admitted ? [] : ['CP_WORKFLOW_ACTIVATION_GATE_DENIED'],
  });
}

function activationStage(input: {
  readonly runtime: ControlPlaneDeploymentValidationWorkflowInput['runtime'];
  readonly candidate: unknown;
  readonly activationEvidence: ControlPlaneDeploymentValidationWorkflowInput['activationEvidence'];
  readonly gate: ControlPlaneDeploymentValidationStageEvidence;
  readonly operation: ControlPlaneDeploymentValidationOperation;
}): {
  readonly stage: ControlPlaneDeploymentValidationStageEvidence;
  readonly result?: ControlPlaneBundleActivationResult;
} {
  if (input.gate.status !== 'pass') {
    return Object.freeze({ stage: notRunStage('activation', 'local_runtime') });
  }
  const result =
    input.operation === 'rollback_activation'
      ? input.runtime.activateRollbackBundle(
          input.candidate,
          input.activationEvidence,
        )
      : input.runtime.activateBundle(input.candidate, input.activationEvidence);
  const checks = [
    result.activated
      ? workflowCheck(
          'CP_WORKFLOW_ACTIVATION_ATOMIC_PASS',
          'pass',
          'Existing runtime activation behavior atomically replaced control-plane authority state.',
        )
      : workflowCheck(
          'CP_WORKFLOW_ACTIVATION_REJECTED',
          'fail',
          'Existing runtime activation behavior rejected the candidate; no partial activation is claimed.',
        ),
  ];
  const stageWithoutCaptureState = makeStage({
    stage: 'activation',
    evidenceClass: 'local_runtime',
    checks,
    failureCodes: result.activated
      ? []
      : uniqueCodes(['CP_WORKFLOW_ACTIVATION_REJECTED', result.rejectionCode]),
    report: result.report,
    auditCapture: result.auditCapture,
  });
  return Object.freeze({
    stage: appendAuditState(stageWithoutCaptureState, result.auditCapture),
    result,
  });
}

function auditCaptureState(
  evidence: readonly ControlPlaneAuditCaptureEvidence[] | undefined,
): 'not_configured' | 'captured' | 'capture_failed' {
  if (evidence === undefined || evidence.length === 0) return 'not_configured';
  return evidence.some((item) => item.status === 'capture-failed')
    ? 'capture_failed'
    : 'captured';
}

function workflowAuditCaptureState(
  stages: readonly ControlPlaneDeploymentValidationStageEvidence[],
): 'not_configured' | 'captured' | 'capture_failed' {
  if (
    stages.some(
      (stage) =>
        stage.auditCapture?.some((item) => item.status === 'capture-failed') ||
        stage.checks.some(
          (check) => check.code === 'CP_WORKFLOW_AUDIT_CAPTURE_FAILED',
        ),
    )
  ) {
    return 'capture_failed';
  }
  if (
    stages.some(
      (stage) =>
        stage.auditCapture?.some((item) => item.status === 'captured') ||
        stage.checks.some(
          (check) => check.code === 'CP_WORKFLOW_AUDIT_CAPTURE_CAPTURED',
        ),
    )
  ) {
    return 'captured';
  }
  return 'not_configured';
}

function rollbackAvailability(
  report: ControlPlaneValidationReport,
): 'pinned_target_validated' | 'unenforced' | 'unavailable' {
  const pinCheck = report.checks.find(
    (check) =>
      check.code === 'CP_VALIDATE_ROLLBACK_PINS' ||
      check.code === 'CP_ROLLBACK_PINS_UNENFORCED',
  );
  if (pinCheck?.code === 'CP_VALIDATE_ROLLBACK_PINS') {
    return 'pinned_target_validated';
  }
  if (pinCheck?.code === 'CP_ROLLBACK_PINS_UNENFORCED') return 'unenforced';
  return 'unavailable';
}

function authorityReceipt(input: {
  readonly runtime: ControlPlaneDeploymentValidationWorkflowInput['runtime'];
  readonly activation: ControlPlaneBundleActivationResult;
}): Pick<
  ControlPlaneDeploymentValidationPostflightReceipt,
  'authorityState' | 'authorityEvidenceStatus' | 'authorityObservedAt'
> {
  let authority: ReturnType<
    ControlPlaneDeploymentValidationWorkflowInput['runtime']['currentAuthority']
  >;
  let authorityObservedAt: string | undefined;
  const observedAt = () =>
    authorityObservedAt === undefined ? {} : { authorityObservedAt };
  try {
    authorityObservedAt = input.runtime.currentTime();
    authority = input.runtime.currentAuthority(authorityObservedAt);
  } catch {
    return Object.freeze({
      authorityState: 'unavailable' as const,
      authorityEvidenceStatus: 'fail' as const,
      ...observedAt(),
    });
  }
  const activatedDigest = input.activation.activation?.digest;
  if (authority !== undefined && authority.digest === activatedDigest) {
    return Object.freeze({
      authorityState: 'current_bundle_authority' as const,
      authorityEvidenceStatus: 'pass' as const,
      ...observedAt(),
    });
  }
  if (authority === undefined) {
    return Object.freeze({
      authorityState: 'safe_baseline' as const,
      authorityEvidenceStatus: 'unenforced' as const,
      ...observedAt(),
    });
  }
  return Object.freeze({
    authorityState: 'unavailable' as const,
    authorityEvidenceStatus: 'fail' as const,
    ...observedAt(),
  });
}

function postflightReceipt(input: {
  readonly runtime: ControlPlaneDeploymentValidationWorkflowInput['runtime'];
  readonly activation: ControlPlaneBundleActivationResult;
}): ControlPlaneDeploymentValidationPostflightReceipt {
  const artifact = input.activation.activation;
  if (!input.activation.activated || artifact === undefined) {
    throw new ControlPlaneContractError(
      'CP_WORKFLOW_POSTFLIGHT_WITHOUT_ACTIVATION',
      'Postflight receipt construction requires successful atomic activation evidence.',
    );
  }
  return freezeControlPlaneData({
    activationTime: artifact.activatedAt,
    bundleGeneration: artifact.generation,
    bundleDigest: artifact.digest,
    activationValidationReportDigest: reportDigest(input.activation.report),
    ...authorityReceipt(input),
    auditCaptureState: auditCaptureState(input.activation.auditCapture),
    rollbackAvailability: rollbackAvailability(input.activation.report),
  });
}

function authorityPostflightChecks(
  receipt: ControlPlaneDeploymentValidationPostflightReceipt,
): readonly ControlPlaneValidationCheck[] {
  if (receipt.authorityEvidenceStatus === 'pass') {
    return [
      workflowCheck(
        'CP_WORKFLOW_POSTFLIGHT_AUTHORITY_CURRENT',
        'pass',
        'Postflight runtime evidence exposes current authority for the activated artifact digest.',
      ),
    ];
  }
  if (receipt.authorityEvidenceStatus === 'unenforced') {
    return [
      workflowCheck(
        'CP_WORKFLOW_POSTFLIGHT_AUTHORITY_UNENFORCED',
        'unenforced',
        'Current bundle authority evidence is unavailable after activation; runtime consumers use safe-baseline semantics.',
      ),
    ];
  }
  return [
    workflowCheck(
      'CP_WORKFLOW_POSTFLIGHT_AUTHORITY_MISMATCH',
      'fail',
      'Postflight authority evidence does not match the activated artifact digest.',
    ),
  ];
}

function postflightHookChecks(input: {
  readonly runtime: ControlPlaneDeploymentValidationWorkflowInput['runtime'];
  readonly hooks: readonly ControlPlaneDeploymentValidationHook[];
  readonly operation: ControlPlaneDeploymentValidationOperation;
  readonly receipt: ControlPlaneDeploymentValidationPostflightReceipt;
}): readonly ControlPlaneValidationCheck[] {
  return runStageHooks({
    hooks: input.hooks,
    stage: 'postflight',
    context: {
      operation: input.operation,
      stage: 'postflight',
      evidenceClass: 'mock',
      runtimeState: input.runtime.state(),
      artifact: {
        generation: input.receipt.bundleGeneration,
        digest: input.receipt.bundleDigest,
      },
      postflightReceipt: input.receipt,
    },
  });
}

function postflightFailureEvidence(input: {
  readonly checks: readonly ControlPlaneValidationCheck[];
  readonly receipt: ControlPlaneDeploymentValidationPostflightReceipt;
}): {
  readonly checks: readonly ControlPlaneValidationCheck[];
  readonly receipt: ControlPlaneDeploymentValidationPostflightReceipt;
} {
  const failed = input.checks.some((check) => check.status !== 'pass');
  if (!failed) {
    return Object.freeze({
      checks: input.checks,
      receipt: input.receipt,
    });
  }
  return Object.freeze({
    checks: Object.freeze([
      ...input.checks,
      workflowCheck(
        'CP_WORKFLOW_POSTFLIGHT_NO_UNDO_FABRICATED',
        'unenforced',
        'Postflight failure or missing core evidence occurred after atomic activation; no undo, SAP rollback, or restoration is fabricated.',
      ),
    ]),
    receipt: freezeControlPlaneData({
      ...input.receipt,
      failureBoundary: 'activation_already_mutated_no_undo_fabricated' as const,
    }),
  });
}

function postflightStageEvidence(input: {
  readonly checks: readonly ControlPlaneValidationCheck[];
  readonly receipt: ControlPlaneDeploymentValidationPostflightReceipt;
}): ControlPlaneDeploymentValidationStageEvidence {
  const stage = makeStage({
    stage: 'postflight',
    evidenceClass: 'local_runtime',
    checks: input.checks,
    failureCodes: uniqueCodes(
      input.checks
        .filter((check) => check.status === 'fail')
        .map((check) => check.code),
    ),
  });
  if (stage.status !== 'pass') return stage;
  if (input.receipt.authorityEvidenceStatus !== 'unenforced') return stage;
  return freezeControlPlaneData({
    ...stage,
    status: 'unenforced' as const,
  });
}

function postflightStage(input: {
  readonly runtime: ControlPlaneDeploymentValidationWorkflowInput['runtime'];
  readonly activation: ControlPlaneBundleActivationResult;
  readonly hooks: readonly ControlPlaneDeploymentValidationHook[];
  readonly operation: ControlPlaneDeploymentValidationOperation;
  readonly auditStages: readonly ControlPlaneDeploymentValidationStageEvidence[];
}): {
  readonly stage: ControlPlaneDeploymentValidationStageEvidence;
  readonly receipt: ControlPlaneDeploymentValidationPostflightReceipt;
} {
  const receipt = freezeControlPlaneData({
    ...postflightReceipt(input),
    auditCaptureState: workflowAuditCaptureState(input.auditStages),
  });
  const hookChecks = postflightHookChecks({
    runtime: input.runtime,
    hooks: input.hooks,
    operation: input.operation,
    receipt,
  });
  const finalReceipt = freezeControlPlaneData({
    ...receipt,
    ...authorityReceipt(input),
  });
  const initialChecks: ControlPlaneValidationCheck[] = [
    workflowCheck(
      'CP_WORKFLOW_POSTFLIGHT_RECEIPT_PRESENT',
      'pass',
      'Postflight receipt records actual activated artifact and runtime evidence.',
    ),
    ...authorityPostflightChecks(finalReceipt),
    ...hookChecks,
  ];
  const failureEvidence = postflightFailureEvidence({
    checks: initialChecks,
    receipt: finalReceipt,
  });
  return Object.freeze({
    stage: postflightStageEvidence(failureEvidence),
    receipt: failureEvidence.receipt,
  });
}

function activationReceipt(
  gate: ControlPlaneDeploymentValidationStageEvidence,
  result: ControlPlaneBundleActivationResult | undefined,
): ControlPlaneDeploymentValidationWorkflowReport['activation'] {
  const artifact = result?.activation;
  return freezeControlPlaneData({
    attempted: result !== undefined,
    admittedByGate: gate.status === 'pass',
    activated: result?.activated === true,
    mutatedRuntime: result?.activated === true,
    atomicity:
      'existing_control_plane_bundle_runtime_atomic_activation' as const,
    ...(result?.rejectionCode ? { rejectionCode: result.rejectionCode } : {}),
    ...(artifact
      ? {
          artifact: {
            generation: artifact.generation,
            digest: artifact.digest,
            activatedAt: artifact.activatedAt,
            expiresAt: artifact.expiresAt,
          },
        }
      : {}),
  });
}

function finalSubject(input: {
  readonly initial: ControlPlaneDeploymentValidationSubject;
  readonly result?: ControlPlaneBundleActivationResult;
}): ControlPlaneDeploymentValidationSubject {
  const artifact = input.result?.activation;
  if (!artifact) return input.initial;
  return freezeControlPlaneData({
    artifactType: 'control-plane-bundle' as const,
    schemaVersion: 'control-plane-bundle/v1' as const,
    generation: artifact.generation,
    digest: artifact.digest,
  });
}

function workflowStatus(
  stages: readonly ControlPlaneDeploymentValidationStageEvidence[],
  activation: ControlPlaneDeploymentValidationWorkflowReport['activation'],
): 'pass' | 'fail' {
  if (!activation.activated) return 'fail';
  return stages.every((stage) => stage.status === 'pass') ? 'pass' : 'fail';
}

function buildWorkflowReport(input: {
  readonly operation: ControlPlaneDeploymentValidationOperation;
  readonly evaluatedAt: string;
  readonly environmentFingerprint?: string;
  readonly validation: ControlPlaneCandidateValidationResult;
  readonly subject: ControlPlaneDeploymentValidationSubject;
  readonly stages: readonly ControlPlaneDeploymentValidationStageEvidence[];
  readonly activation: ControlPlaneDeploymentValidationWorkflowReport['activation'];
  readonly postflight?: ControlPlaneDeploymentValidationPostflightReceipt;
  readonly rollback?: ControlPlaneDeploymentValidationWorkflowReport['rollback'];
}): ControlPlaneDeploymentValidationWorkflowReport {
  const status = workflowStatus(input.stages, input.activation);
  const candidate = input.validation.validatedCandidate;
  return validateControlPlaneDeploymentValidationWorkflowReport(
    freezeControlPlaneData({
      schemaVersion:
        CONTROL_PLANE_DEPLOYMENT_VALIDATION_WORKFLOW_SCHEMA_VERSION,
      operation: input.operation,
      status,
      subject: input.subject,
      contractVersions: controlPlaneDeploymentValidationContractVersions(),
      evaluatedAt: input.evaluatedAt,
      ...optionalField('environmentFingerprint', input.environmentFingerprint),
      stages: input.stages,
      activation: input.activation,
      ...optionalField('postflight', input.postflight),
      ...optionalField('rollback', input.rollback),
      expiry: {
        evaluatedAt: input.evaluatedAt,
        ...(candidate
          ? {
              candidateExpiresAt: candidate.expiresAt,
              maxOfflineUseSeconds: candidate.maxOfflineUseSeconds,
            }
          : {}),
        repeatability: 'process_local_time_and_chain_state_dependent' as const,
      },
      caveats: CONTROL_PLANE_DEPLOYMENT_VALIDATION_CAVEATS,
      nonClaims: CONTROL_PLANE_DEPLOYMENT_VALIDATION_NON_CLAIMS,
    }),
  );
}

function runWorkflow(
  operation: ControlPlaneDeploymentValidationOperation,
  candidate: unknown,
  input: ControlPlaneDeploymentValidationWorkflowInput,
): ControlPlaneDeploymentValidationWorkflowReport {
  const hooks = validateHooks(input.hooks);
  const runtime = input.runtime;
  const evaluatedAt = runtime.currentTime();
  const candidateSnapshot = snapshotWorkflowData(candidate);
  const activationEvidenceSnapshot = snapshotWorkflowData(
    input.activationEvidence,
  );
  const validation = runtime.validateCandidate(
    candidateSnapshot,
    activationEvidenceSnapshot,
  );
  requireSafeEnvironmentFingerprint(validation.report.environmentFingerprint);
  const inputSnapshot = Object.freeze({
    candidate: candidateSnapshot,
    activationEvidence: activationEvidenceSnapshot,
  });
  const workflowInput = Object.freeze({
    ...input,
    runtime,
    activationEvidence: inputSnapshot.activationEvidence,
  });
  const initialSubject = subjectFromCandidate(validation);
  const preflightWithoutAudit = preflightStage({
    operation,
    validation,
    externalPinsSupplied:
      inputSnapshot.activationEvidence.rollbackValidation !== undefined,
  });
  const preflight = captureWorkflowStageAudit({
    runtime,
    stage: preflightWithoutAudit,
    action: 'preflight',
    subject: initialSubject,
    ...optionalField(
      'environmentFingerprint',
      validation.report.environmentFingerprint,
    ),
  });

  const rehearsal = rehearsalStage({
    operation,
    preflight,
    candidate: inputSnapshot.candidate,
    input: workflowInput,
    validation,
    hooks,
  });
  const gate = activationGateStage({ preflight, rehearsal });
  const activation = activationStage({
    runtime,
    candidate: inputSnapshot.candidate,
    activationEvidence: inputSnapshot.activationEvidence,
    gate,
    operation,
  });
  const activationEvidence = activationReceipt(gate, activation.result);
  const postflight = postflightStageIfActivated({
    operation,
    runtime,
    activation,
    hooks,
    auditStages: Object.freeze([preflight, rehearsal, activation.stage]),
  });
  const subject = finalSubject({
    initial: initialSubject,
    ...(activation.result ? { result: activation.result } : {}),
  });
  const postflightWithAudit = capturePostflightAuditIfRan({
    runtime,
    postflight,
    subject,
    environmentFingerprint: validation.report.environmentFingerprint,
  });
  const finalPostflightReceipt = postflight.receipt
    ? freezeControlPlaneData({
        ...postflight.receipt,
        auditCaptureState: workflowAuditCaptureState([
          preflight,
          rehearsal,
          activation.stage,
          postflightWithAudit,
        ]),
      })
    : undefined;
  const rollback = rollbackEvidence({
    operation,
    rehearsal,
    activation: activation.result,
    externalPinsSupplied:
      inputSnapshot.activationEvidence.rollbackValidation !== undefined,
  });
  return buildWorkflowReport({
    operation,
    evaluatedAt,
    ...optionalField(
      'environmentFingerprint',
      validation.report.environmentFingerprint,
    ),
    validation,
    subject,
    stages: Object.freeze([
      preflight,
      rehearsal,
      gate,
      activation.stage,
      postflightWithAudit,
    ]),
    activation: activationEvidence,
    ...(finalPostflightReceipt ? { postflight: finalPostflightReceipt } : {}),
    ...(rollback ? { rollback } : {}),
  });
}

function rehearsalStage(input: {
  readonly operation: ControlPlaneDeploymentValidationOperation;
  readonly preflight: ControlPlaneDeploymentValidationStageEvidence;
  readonly candidate: unknown;
  readonly input: ControlPlaneDeploymentValidationWorkflowInput;
  readonly validation: ControlPlaneCandidateValidationResult;
  readonly hooks: readonly ControlPlaneDeploymentValidationHook[];
}): ControlPlaneDeploymentValidationStageEvidence {
  if (input.preflight.status !== 'pass') {
    return notRunStage(
      input.operation === 'rollback_activation'
        ? 'rollback_rehearsal'
        : 'canary',
      'mock',
    );
  }
  const rollback = input.operation === 'rollback_activation';
  const stage = rollback
    ? rollbackRehearsalStage({
        runtime: input.input.runtime,
        candidate: input.candidate,
        activationEvidence: input.input.activationEvidence,
        validation: input.validation,
        hooks: input.hooks,
      }).stage
    : canaryStage({
        runtime: input.input.runtime,
        candidate: input.candidate,
        activationEvidence: input.input.activationEvidence,
        validation: input.validation,
        hooks: input.hooks,
      });
  return captureWorkflowStageAudit({
    runtime: input.input.runtime,
    stage,
    action: rollback ? 'rollback_rehearsal' : 'canary',
    subject: subjectFromCandidate(input.validation),
    ...optionalField(
      'environmentFingerprint',
      input.validation.report.environmentFingerprint,
    ),
  });
}

function postflightStageIfActivated(input: {
  readonly operation: ControlPlaneDeploymentValidationOperation;
  readonly runtime: ControlPlaneDeploymentValidationWorkflowInput['runtime'];
  readonly activation: {
    readonly stage: ControlPlaneDeploymentValidationStageEvidence;
    readonly result?: ControlPlaneBundleActivationResult;
  };
  readonly hooks: readonly ControlPlaneDeploymentValidationHook[];
  readonly auditStages: readonly ControlPlaneDeploymentValidationStageEvidence[];
}): {
  readonly stage: ControlPlaneDeploymentValidationStageEvidence;
  readonly receipt?: ControlPlaneDeploymentValidationPostflightReceipt;
} {
  if (!input.activation.result?.activated) {
    return Object.freeze({ stage: notRunStage('postflight', 'local_runtime') });
  }
  return postflightStage({
    runtime: input.runtime,
    activation: input.activation.result,
    hooks: input.hooks,
    operation: input.operation,
    auditStages: input.auditStages,
  });
}

function capturePostflightAuditIfRan(input: {
  readonly runtime: ControlPlaneDeploymentValidationWorkflowInput['runtime'];
  readonly postflight: {
    readonly stage: ControlPlaneDeploymentValidationStageEvidence;
    readonly receipt?: ControlPlaneDeploymentValidationPostflightReceipt;
  };
  readonly subject: ControlPlaneDeploymentValidationSubject;
  readonly environmentFingerprint?: string;
}): ControlPlaneDeploymentValidationStageEvidence {
  if (input.postflight.stage.status === 'not_run')
    return input.postflight.stage;
  return captureWorkflowStageAudit({
    runtime: input.runtime,
    stage: input.postflight.stage,
    action: 'postflight',
    subject: input.subject,
    ...optionalField('environmentFingerprint', input.environmentFingerprint),
    ...optionalField(
      'validationReportDigest',
      input.postflight.receipt?.activationValidationReportDigest,
    ),
  });
}

function rollbackEvidence(input: {
  readonly operation: ControlPlaneDeploymentValidationOperation;
  readonly rehearsal: ControlPlaneDeploymentValidationStageEvidence;
  readonly activation?: ControlPlaneBundleActivationResult;
  readonly externalPinsSupplied: boolean;
}): ControlPlaneDeploymentValidationWorkflowReport['rollback'] | undefined {
  if (input.operation !== 'rollback_activation') return undefined;
  return freezeControlPlaneData({
    rehearsalRequired: true as const,
    rehearsalAttempted: input.rehearsal.status !== 'not_run',
    rehearsalPassed: input.rehearsal.status === 'pass',
    activatedAfterRehearsal: input.activation?.activated === true,
    externalPinsSupplied: input.externalPinsSupplied,
    supersededGenerationReactivated: input.rehearsal.failureCodes.includes(
      'CP_WORKFLOW_ROLLBACK_SUPERSEDED_REACTIVATION',
    ),
    expiredLastKnownGoodResurrected: input.rehearsal.failureCodes.includes(
      'CP_WORKFLOW_ROLLBACK_EXPIRED_TARGET_RESURRECTED',
    ),
  });
}

/**
 * Run the local/mock deployment validation workflow around an existing runtime.
 * Rehearsal is isolated and non-mutating; production mutation happens only
 * through the existing atomic activation path after the fail-closed gate.
 */
export function runControlPlaneDeploymentValidationWorkflow(
  candidate: unknown,
  input: ControlPlaneDeploymentValidationWorkflowInput,
): ControlPlaneDeploymentValidationWorkflowReport {
  return runWorkflow('deployment_activation', candidate, input);
}

/**
 * Run rehearsal-first rollback validation. Production activation remains a
 * newly issued higher-generation bundle validated by external last-known-good
 * pins; this function never reactivates a superseded artifact directly.
 */
export function runControlPlaneRollbackValidationWorkflow(
  candidate: unknown,
  input: ControlPlaneDeploymentValidationWorkflowInput,
): ControlPlaneDeploymentValidationWorkflowReport {
  return runWorkflow('rollback_activation', candidate, input);
}
