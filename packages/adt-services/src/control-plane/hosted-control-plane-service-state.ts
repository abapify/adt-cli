import type { ControlPlaneObservedBundleState } from './types';
import {
  HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
  type HostedControlPlaneState,
  type HostedControlPlaneValidatedBundleArtifact,
} from './hosted-control-plane-types';

export function copyState(
  state: HostedControlPlaneState,
  patch: Partial<HostedControlPlaneState>,
): HostedControlPlaneState {
  return Object.freeze({
    ...state,
    ...patch,
    bundleArtifacts: Object.freeze([
      ...(patch.bundleArtifacts ?? state.bundleArtifacts),
    ]),
    activationAssignments: Object.freeze([
      ...(patch.activationAssignments ?? state.activationAssignments),
    ]),
    enrollments: Object.freeze([...(patch.enrollments ?? state.enrollments)]),
    heartbeats: Object.freeze([...(patch.heartbeats ?? state.heartbeats)]),
    recoveryObservations: Object.freeze([
      ...(patch.recoveryObservations ?? state.recoveryObservations),
    ]),
    auditSupport: Object.freeze({
      ...(patch.auditSupport ?? state.auditSupport),
      nonClaims: HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
    }),
  });
}

export function artifactObservedState(
  artifact: HostedControlPlaneValidatedBundleArtifact,
): ControlPlaneObservedBundleState {
  return Object.freeze({
    generation: artifact.generation,
    canonicalDigest: artifact.artifactDigest,
    bundleId: artifact.bundleId,
    expiresAt: artifact.expiresAt,
  });
}

function auditCaptureMonotonicRank(
  value: HostedControlPlaneState['auditSupport']['auditCapture'],
): number {
  if (value === 'capture_failed') return 2;
  if (value === 'captured') return 1;
  return 0;
}

export function mergeRestoredAuditSupport(
  backup: HostedControlPlaneState['auditSupport'],
  current: HostedControlPlaneState['auditSupport'],
): HostedControlPlaneState['auditSupport'] {
  const selected =
    auditCaptureMonotonicRank(backup.auditCapture) >=
    auditCaptureMonotonicRank(current.auditCapture)
      ? backup
      : current;
  return Object.freeze({
    ...selected,
    nonClaims: HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
  });
}
