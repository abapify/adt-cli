import { requireValidControlPlaneBundle } from './bundle';
import { parseIsoTimestamp } from './iso-timestamp';
import type { ControlPlaneValidationReport } from './types';
import {
  hostedControlPlaneError,
  type HostedControlPlaneActivationAssignment,
  type HostedControlPlaneState,
  type HostedControlPlaneValidatedBundleArtifact,
} from './hosted-control-plane-types';
import {
  hostedExpirationReached,
  newestHostedArtifact,
} from './hosted-control-plane-state-utils';
import { HOSTED_CONTROL_PLANE_MAX_ARTIFACT_ITEMS } from './hosted-control-plane-validation';

export function validatedBundleArtifact(input: {
  readonly tenantId: string;
  readonly success: ReturnType<typeof requireValidControlPlaneBundle>;
  readonly report: ControlPlaneValidationReport;
  readonly validationReportDigest: string;
}): HostedControlPlaneValidatedBundleArtifact {
  return Object.freeze({
    tenantId: input.tenantId,
    artifactDigest: input.success.digest,
    bundleId: input.success.bundle.bundleId,
    generation: input.success.bundle.generation,
    issuedAt: input.success.bundle.issuedAt,
    activationAt: input.success.bundle.activationAt,
    expiresAt: input.success.bundle.expiresAt,
    validationReportDigest: input.validationReportDigest,
    signedBundle: input.success.bundle,
    evidenceClass: input.report.evidenceClass,
  });
}

export function artifactsWithValidatedBundle(
  state: HostedControlPlaneState,
  artifact: HostedControlPlaneValidatedBundleArtifact,
): readonly HostedControlPlaneValidatedBundleArtifact[] {
  const existing = state.bundleArtifacts.find(
    (candidate) => candidate.artifactDigest === artifact.artifactDigest,
  );
  if (existing !== undefined) {
    // Artifact evidence is immutable by digest. Revalidating the same signed
    // bundle may produce a newer validation report, but it must not replace
    // the originally retained artifact evidence.
    return state.bundleArtifacts;
  }
  if (state.bundleArtifacts.length >= HOSTED_CONTROL_PLANE_MAX_ARTIFACT_ITEMS) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_TOO_LARGE',
      'hosted control-plane bundle artifact collection is at its bounded capacity',
    );
  }
  return Object.freeze([...state.bundleArtifacts, artifact]);
}

export function requireBundleArtifact(
  state: HostedControlPlaneState,
  artifactDigest: string,
): HostedControlPlaneValidatedBundleArtifact {
  const artifact = state.bundleArtifacts.find(
    (candidate) => candidate.artifactDigest === artifactDigest,
  );
  if (!artifact) {
    hostedControlPlaneError(
      'HOSTED_BUNDLE_ARTIFACT_NOT_FOUND',
      'hosted control-plane bundle artifact is unavailable',
    );
  }
  return artifact;
}

export function assertArtifactActivationWindow(
  artifact: HostedControlPlaneValidatedBundleArtifact,
  nowMs: number,
): void {
  if (
    nowMs < parseIsoTimestamp(artifact.activationAt, 'artifact.activationAt')
  ) {
    hostedControlPlaneError(
      'HOSTED_ACTIVATION_NOT_ACTIVE',
      'hosted control-plane artifact is outside its activation window',
    );
  }
  if (hostedExpirationReached(artifact.expiresAt, nowMs)) {
    hostedControlPlaneError(
      'HOSTED_ACTIVATION_NOT_ACTIVE',
      'hosted control-plane artifact is outside its activation window',
    );
  }
}

export function assertActivationNotBackward(
  state: HostedControlPlaneState,
  artifact: HostedControlPlaneValidatedBundleArtifact,
): void {
  const highestArtifact = newestHostedArtifact(state.bundleArtifacts);
  if (!highestArtifact) return;
  if (artifact.generation >= highestArtifact.generation) return;
  hostedControlPlaneError(
    'HOSTED_ACTIVATION_TARGET_MISMATCH',
    'hosted control-plane activation cannot move authority backwards',
  );
}

export function existingActivationAssignment(
  state: HostedControlPlaneState,
  artifact: HostedControlPlaneValidatedBundleArtifact,
): HostedControlPlaneActivationAssignment | undefined {
  return state.activationAssignments.find(
    (assignment) =>
      assignment.artifactDigest === artifact.artifactDigest &&
      assignment.generation === artifact.generation,
  );
}

export function newActivationAssignment(input: {
  readonly tenantId: string;
  readonly artifact: HostedControlPlaneValidatedBundleArtifact;
  readonly assignedAt: string;
  readonly assignedByOperatorDigest: string;
}): HostedControlPlaneActivationAssignment {
  return Object.freeze({
    tenantId: input.tenantId,
    activationId: `activation-${input.artifact.artifactDigest.slice(0, 32)}`,
    artifactDigest: input.artifact.artifactDigest,
    generation: input.artifact.generation,
    assignedAt: input.assignedAt,
    assignedByOperatorDigest: input.assignedByOperatorDigest,
  });
}
