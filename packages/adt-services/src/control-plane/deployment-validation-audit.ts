import { digestControlPlaneJson } from './canonical';
import { CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS } from './audit-contracts';
import type { ControlPlaneAuditDeploymentValidationPayload } from './audit-payloads';
import type {
  ControlPlaneDeploymentValidationStageEvidence,
  ControlPlaneDeploymentValidationSubject,
} from './deployment-validation-types';
import { CONTROL_PLANE_DEPLOYMENT_VALIDATION_NON_CLAIMS } from './deployment-validation-report';

const AUDIT_CAPTURE_HEALTH_CHECK_CODES = Object.freeze([
  'CP_WORKFLOW_AUDIT_CAPTURE_NOT_CONFIGURED',
  'CP_WORKFLOW_AUDIT_CAPTURE_FAILED',
  'CP_WORKFLOW_AUDIT_CAPTURE_CAPTURED',
]);

function withoutCaptureHealthEvidence(
  stage: ControlPlaneDeploymentValidationStageEvidence,
): ControlPlaneDeploymentValidationStageEvidence {
  const { auditCapture: _auditCapture, ...stagePreimage } = stage;
  return Object.freeze({
    ...stagePreimage,
    checks: Object.freeze(
      stage.checks.filter(
        (check) => !AUDIT_CAPTURE_HEALTH_CHECK_CODES.includes(check.code),
      ),
    ),
  });
}

function checkCounts(stage: ControlPlaneDeploymentValidationStageEvidence): {
  readonly pass: number;
  readonly fail: number;
  readonly unenforced: number;
} {
  return Object.freeze({
    pass: stage.checks.filter((check) => check.status === 'pass').length,
    fail: stage.checks.filter((check) => check.status === 'fail').length,
    unenforced: stage.checks.filter((check) => check.status === 'unenforced')
      .length,
  });
}

/** Digest of deterministic stage evidence excluding capture receipts for the event being constructed. */
export function controlPlaneDeploymentValidationStageDigest(
  stage: ControlPlaneDeploymentValidationStageEvidence,
): string {
  // This is the digest of the workflow stage evidence, not merely the wrapped
  // bundle-validation report. The underlying bundle report digest remains a
  // field inside that preimage. Capture receipts and the capture-health check
  // for the event being constructed are meta-evidence and cannot recursively
  // be part of the payload digest emitted through that same capture seam.
  return digestControlPlaneJson({
    stageEvidenceVersion: 'control-plane-deployment-validation-stage/v1',
    ...withoutCaptureHealthEvidence(stage),
  });
}

/** Build an existing deployment-validation audit payload for one real workflow stage. */
export function controlPlaneDeploymentValidationStageAuditPayload(input: {
  readonly stage: ControlPlaneDeploymentValidationStageEvidence;
  readonly action: 'preflight' | 'canary' | 'postflight' | 'rollback_rehearsal';
  readonly environmentFingerprint?: string;
}): ControlPlaneAuditDeploymentValidationPayload {
  const stage = withoutCaptureHealthEvidence(input.stage);
  return Object.freeze({
    schemaVersion:
      CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS['deployment-validation'],
    payloadFamily: 'deployment-validation',
    action: input.action,
    evidenceClass: stage.evidenceClass,
    status:
      stage.status === 'pass'
        ? 'pass'
        : stage.status === 'fail'
          ? 'fail'
          : 'unenforced',
    reportDigest: controlPlaneDeploymentValidationStageDigest(stage),
    artifactEvidence: Object.freeze(
      stage.artifacts.slice(0, 16).map((artifact) =>
        Object.freeze({
          artifactType: artifact.artifactType,
          generation: artifact.generation,
          digest: artifact.digest,
          schemaVersion: artifact.schemaVersion,
        }),
      ),
    ),
    failedCheckCodes: Object.freeze(stage.failureCodes.slice(0, 32)),
    checkStatusCounts: checkCounts(stage),
    nonClaimsDigest: digestControlPlaneJson(
      CONTROL_PLANE_DEPLOYMENT_VALIDATION_NON_CLAIMS,
    ),
    ...(input.environmentFingerprint
      ? { environmentFingerprint: input.environmentFingerprint }
      : {}),
  });
}

export function controlPlaneDeploymentValidationAuditCorrelation(input: {
  readonly subject: ControlPlaneDeploymentValidationSubject;
  readonly validationReportDigest?: string;
}): {
  readonly bundleGeneration?: number;
  readonly bundleDigest?: string;
  readonly validationReportDigest?: string;
} {
  return Object.freeze({
    ...(input.subject.generation
      ? { bundleGeneration: input.subject.generation }
      : {}),
    ...(input.subject.digest ? { bundleDigest: input.subject.digest } : {}),
    ...(input.validationReportDigest
      ? { validationReportDigest: input.validationReportDigest }
      : {}),
  });
}
