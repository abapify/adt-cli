import { timingSafeEqual } from 'node:crypto';
import { parseIsoTimestamp } from './iso-timestamp';
import {
  hostedControlPlaneError,
  type HostedControlPlaneActivationAssignment,
  type HostedControlPlaneRecoveryObservation,
  type HostedControlPlaneValidatedBundleArtifact,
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

export function digestEquals(leftHex: string, rightHex: string): boolean {
  const left = Buffer.from(leftHex, 'hex');
  const right = Buffer.from(rightHex, 'hex');
  return left.length === right.length && timingSafeEqual(left, right);
}

export function appendRecoveryEvidence(
  values: readonly HostedControlPlaneRecoveryObservation[],
  value: HostedControlPlaneRecoveryObservation,
  maximum: number,
): readonly HostedControlPlaneRecoveryObservation[] {
  if (values.length >= maximum) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_TOO_LARGE',
      'hosted control-plane recovery evidence collection is at its bounded capacity',
    );
  }
  return Object.freeze([...values, value]);
}

export function boundedAppend<T>(
  values: readonly T[],
  value: T,
  maximum = 256,
): readonly T[] {
  const next = [...values, value];
  return next.length > maximum ? next.slice(next.length - maximum) : next;
}
