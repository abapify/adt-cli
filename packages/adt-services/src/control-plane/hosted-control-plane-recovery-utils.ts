import type {
  HostedControlPlaneRecoveryClassification,
  HostedControlPlaneValidatedBundleArtifact,
} from './hosted-control-plane-types';

function matchesActiveArtifact(input: {
  readonly generation: number;
  readonly digest: string;
  readonly activeArtifact?: HostedControlPlaneValidatedBundleArtifact;
}): boolean {
  if (input.activeArtifact === undefined) return false;
  if (input.generation !== input.activeArtifact.generation) return false;
  return input.digest === input.activeArtifact.artifactDigest;
}

function classifyKnownRecoveryArtifact(input: {
  readonly generation: number;
  readonly digest: string;
  readonly artifactAtGeneration?: HostedControlPlaneValidatedBundleArtifact;
  readonly activeArtifact?: HostedControlPlaneValidatedBundleArtifact;
}): HostedControlPlaneRecoveryClassification {
  if (matchesActiveArtifact(input)) return 'matches-authority';
  if (input.artifactAtGeneration === undefined) return 'generation-gap';
  if (input.activeArtifact === undefined) return 'not-current-authority';
  if (input.generation >= input.activeArtifact.generation) {
    return 'not-current-authority';
  }
  return 'generation-gap';
}

export function classifyHostedRecoveryEvidence(input: {
  readonly expired: boolean;
  readonly generation: number;
  readonly digest: string;
  readonly highestArtifact?: HostedControlPlaneValidatedBundleArtifact;
  readonly artifactAtGeneration?: HostedControlPlaneValidatedBundleArtifact;
  readonly activeArtifact?: HostedControlPlaneValidatedBundleArtifact;
}): HostedControlPlaneRecoveryClassification {
  if (input.expired) return 'expired-lease';
  if (
    input.highestArtifact === undefined ||
    input.generation > input.highestArtifact.generation
  ) {
    return 'unknown-higher-generation';
  }
  if (
    input.artifactAtGeneration !== undefined &&
    input.digest !== input.artifactAtGeneration.artifactDigest
  ) {
    return 'digest-conflict';
  }
  return classifyKnownRecoveryArtifact(input);
}
