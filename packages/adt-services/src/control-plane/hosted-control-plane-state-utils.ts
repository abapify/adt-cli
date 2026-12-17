import { parseIsoTimestamp } from './iso-timestamp';
import type {
  HostedControlPlaneActivationAssignment,
  HostedControlPlaneValidatedBundleArtifact,
} from './hosted-control-plane-types';

export function newestHostedArtifact(
  artifacts: readonly HostedControlPlaneValidatedBundleArtifact[],
): HostedControlPlaneValidatedBundleArtifact | undefined {
  return artifacts.reduce<
    HostedControlPlaneValidatedBundleArtifact | undefined
  >(
    (newest, artifact) =>
      newest === undefined || artifact.generation > newest.generation
        ? artifact
        : newest,
    undefined,
  );
}

export function newestHostedAssignment(
  assignments: readonly HostedControlPlaneActivationAssignment[],
): HostedControlPlaneActivationAssignment | undefined {
  return assignments.reduce<HostedControlPlaneActivationAssignment | undefined>(
    (newest, assignment) =>
      newest === undefined || assignment.generation > newest.generation
        ? assignment
        : newest,
    undefined,
  );
}

export function hostedExpirationReached(
  timestamp: string,
  nowMs: number,
): boolean {
  return nowMs >= parseIsoTimestamp(timestamp, 'hosted.expiresAt');
}

export function exactHostedKeySet(
  value: Record<string, unknown>,
  keys: readonly string[],
): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => own.includes(key));
}
