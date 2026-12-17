import { hostedControlPlaneError } from './hosted-control-plane-types';
import type { HostedControlPlaneEnrollment } from './hosted-control-plane-types';
import {
  assertHostedBoundedId,
  assertHostedCredential,
  assertHostedDigest,
  assertHostedOperationInput,
} from './hosted-control-plane-input-utils';
import { hostedExpirationReached } from './hosted-control-plane-state-utils';

export interface ParsedHeartbeatInput {
  readonly instanceId: string;
  readonly instanceCredential: string;
  readonly heartbeatId: string;
  readonly generation?: number;
  readonly digest?: string;
}

function validHeartbeatGeneration(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isSafeInteger(value)) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_INVALID',
      'heartbeat.generation must be a positive safe integer',
    );
  }
  if ((value as number) < 1) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_INVALID',
      'heartbeat.generation must be a positive safe integer',
    );
  }
  return value as number;
}

export function parseHeartbeatInput(input: unknown): ParsedHeartbeatInput {
  const payload = assertHostedOperationInput(
    input,
    ['instanceId', 'instanceCredential', 'heartbeatId', 'generation', 'digest'],
    'heartbeat',
    ['generation', 'digest'],
  );
  const generation = validHeartbeatGeneration(payload.generation);
  const digest =
    payload.digest === undefined
      ? undefined
      : assertHostedDigest(payload.digest, 'heartbeat.digest');
  if ((generation === undefined) !== (digest === undefined)) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_INVALID',
      'heartbeat generation and digest must be present together',
    );
  }
  return {
    instanceId: assertHostedBoundedId(
      payload.instanceId,
      'heartbeat.instanceId',
    ),
    instanceCredential: assertHostedCredential(
      payload.instanceCredential,
      'heartbeat.instanceCredential',
    ),
    heartbeatId: assertHostedBoundedId(
      payload.heartbeatId,
      'heartbeat.heartbeatId',
    ),
    ...(generation === undefined ? {} : { generation }),
    ...(digest === undefined ? {} : { digest }),
  };
}

export function enrollmentExpired(
  enrollment: HostedControlPlaneEnrollment,
  nowMs: number,
): boolean {
  if (hostedExpirationReached(enrollment.leaseExpiresAt, nowMs)) return true;
  return hostedExpirationReached(enrollment.enrollmentExpiresAt, nowMs);
}
