/** Bundle/validation audit payload construction from already validated report evidence. */

import { digestControlPlaneJson } from './canonical';
import { CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS } from './audit-contracts';
import type {
  ControlPlaneAuditBundleLifecyclePayload,
  ControlPlaneAuditDeploymentValidationPayload,
} from './audit-payloads';
import type { ControlPlaneValidationReport } from './types';

function reportDigest(report: ControlPlaneValidationReport): string {
  return digestControlPlaneJson(report);
}

function checkCounts(report: ControlPlaneValidationReport): {
  readonly pass: number;
  readonly fail: number;
  readonly unenforced: number;
} {
  return Object.freeze({
    pass: report.checks.filter((check) => check.status === 'pass').length,
    fail: report.checks.filter((check) => check.status === 'fail').length,
    unenforced: report.checks.filter((check) => check.status === 'unenforced')
      .length,
  });
}

export function controlPlaneValidationAuditPayload(input: {
  readonly report: ControlPlaneValidationReport;
  readonly action: 'activation_validation' | 'rollback_rehearsal' | 'preflight';
}): ControlPlaneAuditDeploymentValidationPayload {
  return Object.freeze({
    schemaVersion:
      CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS['deployment-validation'],
    payloadFamily: 'deployment-validation',
    action: input.action,
    evidenceClass:
      input.action === 'rollback_rehearsal' ? 'mock' : 'local_runtime',
    status: input.report.status,
    reportDigest: reportDigest(input.report),
    artifactEvidence: Object.freeze(
      input.report.artifacts.slice(0, 16).map((artifact) =>
        Object.freeze({
          artifactType: artifact.artifactType,
          generation: artifact.generation,
          digest: artifact.digest,
          schemaVersion: artifact.schemaVersion,
        }),
      ),
    ),
    failedCheckCodes: Object.freeze(
      input.report.checks
        .filter((check) => check.status === 'fail')
        .slice(0, 32)
        .map((check) => check.code),
    ),
    checkStatusCounts: checkCounts(input.report),
    nonClaimsDigest: digestControlPlaneJson(input.report.nonClaims),
    ...(input.report.environmentFingerprint
      ? { environmentFingerprint: input.report.environmentFingerprint }
      : {}),
  });
}

function subjectFields(report: ControlPlaneValidationReport): {
  readonly bundleId?: string;
  readonly generation?: number;
  readonly bundleDigest?: string;
} {
  return {
    ...(report.subject.bundleId ? { bundleId: report.subject.bundleId } : {}),
    ...(report.subject.generation
      ? { generation: report.subject.generation }
      : {}),
    ...(report.subject.digest ? { bundleDigest: report.subject.digest } : {}),
  };
}

function lifecycleStatus(
  rehearsal: boolean,
  reportStatus: ControlPlaneValidationReport['status'],
): 'success' | 'failure' | 'mock' {
  if (rehearsal) return 'mock';
  return reportStatus === 'pass' ? 'success' : 'failure';
}

export function controlPlaneBundleLifecycleAuditPayload(input: {
  readonly report: ControlPlaneValidationReport;
  readonly action: 'activation' | 'rejection' | 'rollback_rehearsal';
  readonly rejectionCode?: string;
  readonly mutatedRuntime?: boolean;
}): ControlPlaneAuditBundleLifecyclePayload {
  const rehearsal = input.action === 'rollback_rehearsal';
  return Object.freeze({
    schemaVersion:
      CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS['bundle-lifecycle'],
    payloadFamily: 'bundle-lifecycle',
    action: input.action,
    evidenceClass: rehearsal ? 'mock' : 'local_runtime',
    status: lifecycleStatus(rehearsal, input.report.status),
    ...subjectFields(input.report),
    reportDigest: reportDigest(input.report),
    ...(input.rejectionCode ? { rejectionCode: input.rejectionCode } : {}),
    ...(input.mutatedRuntime === undefined
      ? {}
      : { mutatedRuntime: input.mutatedRuntime }),
  });
}

export function controlPlaneBundleAuditCorrelation(
  report: ControlPlaneValidationReport,
): {
  readonly bundleGeneration?: number;
  readonly bundleDigest?: string;
  readonly validationReportDigest: string;
} {
  return Object.freeze({
    ...(report.subject.generation
      ? { bundleGeneration: report.subject.generation }
      : {}),
    ...(report.subject.digest ? { bundleDigest: report.subject.digest } : {}),
    validationReportDigest: reportDigest(report),
  });
}
