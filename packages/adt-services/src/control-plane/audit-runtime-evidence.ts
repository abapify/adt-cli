/** Shared truthful capture-result evidence returned by runtime seams. */

import type {
  ControlPlaneAuditCapture,
  ControlPlaneAuditCaptureResult,
} from './audit-producer';
import type {
  ControlPlaneAuditCorrelation,
  ControlPlaneAuditPayload,
} from './audit-contracts';
import { validateControlPlaneAuditCorrelation } from './audit-contracts';
import { validateControlPlaneAuditPayload } from './audit-payload-validators';
import { digestControlPlaneJson } from './canonical';
import type { ControlPlaneAuthorizationSnapshot } from './runtime-types';
import {
  digestControlPlaneAuditPayload,
  validateCentralizedAuditEnvelope,
} from './audit-envelope';

function omitExplicitUndefined(value: unknown): unknown {
  if (Array.isArray(value))
    return value.map((item) => omitExplicitUndefined(item));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .map(([key, item]) => [key, omitExplicitUndefined(item)]),
    );
  }
  return value;
}

/** Deployment-scoped pseudonymous principal correlation digest; never raw principal identity. */
export function controlPlaneAuditPrincipalDigest(input: {
  readonly deployment: ControlPlaneAuthorizationSnapshot['deployment'];
  readonly principal: ControlPlaneAuthorizationSnapshot['principal'];
}): string {
  return digestControlPlaneJson({
    pseudonymVersion: 'control-plane-audit-principal/v1',
    deployment: omitExplicitUndefined(input.deployment),
    principal: omitExplicitUndefined(input.principal),
  });
}

export interface ControlPlaneAuditCaptureEvidence {
  readonly status: 'captured' | 'capture-failed';
  readonly eventId?: string;
  readonly producerSequence?: number;
  readonly errorCode?:
    'CP_AUDIT_LOCAL_CAPTURE_FAILED' | 'CP_AUDIT_CAPTURE_EXCEPTION';
}

function evidenceForResult(
  result: ControlPlaneAuditCaptureResult,
  expectedPayload: ControlPlaneAuditPayload,
): ControlPlaneAuditCaptureEvidence {
  if (result.status === 'captured') {
    const envelope = validateCentralizedAuditEnvelope(result.envelope);
    if (
      envelope.payloadDigest !== digestControlPlaneAuditPayload(expectedPayload)
    ) {
      throw new Error(
        'audit capture returned a valid envelope for different payload evidence',
      );
    }
    return Object.freeze({
      status: 'captured',
      eventId: envelope.eventId,
      producerSequence: envelope.producerSequence,
    });
  }
  return Object.freeze({
    status: 'capture-failed',
    eventId: result.failure.eventId,
    producerSequence: result.failure.producerSequence,
    errorCode: result.failure.code,
  });
}

/**
 * Best-effort runtime capture. Invalid/failed audit capture is explicit and
 * never changes the security decision or runtime mutation outcome.
 */
export function captureControlPlaneRuntimeAudit(input: {
  readonly capture: ControlPlaneAuditCapture | undefined;
  readonly payload: ControlPlaneAuditPayload;
  readonly correlation?: ControlPlaneAuditCorrelation;
}): ControlPlaneAuditCaptureEvidence | undefined {
  if (!input.capture) return undefined;
  try {
    const payload = validateControlPlaneAuditPayload(input.payload);
    return evidenceForResult(
      input.capture.capture(payload, {
        ...(input.correlation
          ? {
              correlation: validateControlPlaneAuditCorrelation(
                input.correlation,
              ),
            }
          : {}),
      }),
      payload,
    );
  } catch {
    return Object.freeze({
      status: 'capture-failed',
      errorCode: 'CP_AUDIT_CAPTURE_EXCEPTION',
    });
  }
}

export function appendAuditEvidence<Evidence>(
  evidence: readonly Evidence[],
  next: Evidence | undefined,
): readonly Evidence[] {
  if (next === undefined) return evidence;
  return Object.freeze([...evidence, next]);
}

export interface ControlPlaneAuditCaptureHealth {
  readonly status: 'disabled' | 'no-capture-failure' | 'capture-failed';
  readonly failures: readonly ControlPlaneAuditCaptureEvidence[];
}

/** Bounded failure ledger for APIs whose legacy return type cannot carry audit evidence. */
export function appendAuditCaptureFailure(
  failures: readonly ControlPlaneAuditCaptureEvidence[],
  evidence: ControlPlaneAuditCaptureEvidence | undefined,
  maxEntries = 16,
): readonly ControlPlaneAuditCaptureEvidence[] {
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) {
    throw new Error(
      'audit capture failure ledger bound must be a positive safe integer',
    );
  }
  if (evidence?.status !== 'capture-failed') return failures;
  return Object.freeze([...failures, evidence].slice(-maxEntries));
}
