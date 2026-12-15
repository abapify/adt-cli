/** Versioned centralized audit envelope integrity helpers. */

import { createHash } from 'node:crypto';
import type { WriteSafetyAuditEvent } from '../write-safety/audit';
import {
  canonicalizeControlPlaneJson,
  digestControlPlaneJson,
} from './canonical';
import {
  CENTRALIZED_AUDIT_ENVELOPE_SCHEMA_VERSION,
  controlPlaneAuditRedeliveryTuple,
  validateCaptureRecovery,
  validateControlPlaneAuditCorrelation,
  validateControlPlaneAuditProducerIdentity,
  validateWriteSafetyAuditPayload,
  type CentralizedAuditEnvelope,
  type ControlPlaneAuditPayload,
} from './audit-contracts';
import { validateControlPlaneAuditPayload } from './audit-payload-validators';
import { requireBoundedStringField } from './audit-validation-core';
import { ControlPlaneContractError } from './types';
import { freezeControlPlaneData } from './runtime-freeze';
import {
  assertExactKeys,
  assertRecord,
  contractError,
  optionalStringField,
  requireStringField,
  requireTimestampField,
} from './validate-core';

export function digestControlPlaneAuditPayload(payload: unknown): string {
  return digestControlPlaneJson(payload);
}

function envelopeIntegrityPreimage(
  envelope: Omit<CentralizedAuditEnvelope, 'eventDigest'>,
): Record<string, unknown> {
  return { ...envelope } as Record<string, unknown>;
}

export function digestCentralizedAuditEnvelopePreimage(
  envelope: Omit<CentralizedAuditEnvelope, 'eventDigest'>,
): string {
  return digestControlPlaneJson(envelopeIntegrityPreimage(envelope));
}

export function completeCentralizedAuditEnvelope(
  envelope: Omit<CentralizedAuditEnvelope, 'eventDigest'>,
): CentralizedAuditEnvelope {
  const completed = freezeControlPlaneData({
    ...envelope,
    eventDigest: digestCentralizedAuditEnvelopePreimage(envelope),
  });
  // Construction is a trust-boundary helper too: reject malformed or
  // internally inconsistent evidence instead of minting a structurally
  // digested but invalid envelope.
  return validateCentralizedAuditEnvelope(completed);
}

function validatePositiveSequence(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 1) {
    contractError(
      'CP_AUDIT_INVALID_PRODUCER_SEQUENCE',
      'envelope.producerSequence must be a positive safe integer.',
    );
  }
  return value as number;
}

function validatePayloadByFamily(
  payload: unknown,
  payloadFamily: unknown,
): ControlPlaneAuditPayload | WriteSafetyAuditEvent {
  if (payloadFamily === undefined) {
    return validateWriteSafetyAuditPayload(payload);
  }
  const validated = validateControlPlaneAuditPayload(payload);
  if (validated.payloadFamily !== payloadFamily) {
    contractError(
      'CP_AUDIT_PAYLOAD_FAMILY_MISMATCH',
      'envelope payloadFamily does not match payload payloadFamily.',
    );
  }
  return validated;
}

function validateEventId(input: Record<string, unknown>): string {
  const eventId = requireStringField(input, 'eventId', 'auditEnvelope');
  if (eventId.length > 512) {
    contractError(
      'CP_AUDIT_STRING_TOO_LONG',
      'auditEnvelope.eventId exceeds the audit bound.',
    );
  }
  return eventId;
}

function validateEmissionClock(input: Record<string, unknown>): void {
  assertRecord(input.emissionClock, 'auditEnvelope.emissionClock');
  assertExactKeys(
    input.emissionClock,
    ['trust'],
    'auditEnvelope.emissionClock',
  );
  if (input.emissionClock.trust !== 'producer-local-observation') {
    contractError(
      'CP_AUDIT_INVALID_CLOCK_TRUST',
      'producer timestamps must be labeled local observations.',
    );
  }
}

function validatePayloadEvidence(input: Record<string, unknown>): {
  readonly payloadSchemaVersion: string;
  readonly payload: ControlPlaneAuditPayload | WriteSafetyAuditEvent;
  readonly payloadDigest: string;
} {
  const payloadSchemaVersion = requireBoundedStringField(
    input,
    'payloadSchemaVersion',
    'auditEnvelope',
  );
  const payload = validatePayloadByFamily(input.payload, input.payloadFamily);
  const actualPayloadVersion = (payload as { readonly schemaVersion?: unknown })
    .schemaVersion;
  if (actualPayloadVersion !== payloadSchemaVersion) {
    contractError(
      'CP_AUDIT_PAYLOAD_VERSION_MISMATCH',
      'envelope payloadSchemaVersion does not match payload schemaVersion.',
    );
  }
  const payloadDigest = requireStringField(
    input,
    'payloadDigest',
    'auditEnvelope',
  );
  if (payloadDigest !== digestControlPlaneAuditPayload(payload)) {
    contractError(
      'CP_AUDIT_PAYLOAD_DIGEST_MISMATCH',
      'envelope payloadDigest does not match canonical payload bytes.',
    );
  }
  return Object.freeze({ payloadSchemaVersion, payload, payloadDigest });
}

function validatePreviousEventDigest(
  input: Record<string, unknown>,
): string | undefined {
  const previousEventDigest = optionalStringField(
    input,
    'previousEventDigest',
    'auditEnvelope',
  );
  const invalidDigest =
    previousEventDigest !== undefined &&
    !/^[0-9a-f]{64}$/.test(previousEventDigest);
  if (invalidDigest) {
    contractError(
      'CP_AUDIT_INVALID_CHAIN_DIGEST',
      'previousEventDigest must be a lowercase SHA-256 hex digest.',
    );
  }
  return previousEventDigest;
}

function validateCaptureRecoveryPosition(
  captureRecovery: ReturnType<typeof validateCaptureRecovery> | undefined,
  producerSequence: number,
): void {
  if (captureRecovery === undefined) return;
  const invalidPosition = [
    producerSequence === 1,
    captureRecovery.lastMissingSequence >= producerSequence,
    captureRecovery.firstMissingSequence >= producerSequence,
  ].some(Boolean);
  if (invalidPosition) {
    contractError(
      'CP_AUDIT_INVALID_CAPTURE_RECOVERY_POSITION',
      'capture recovery must describe only missing sequences before the current envelope.',
    );
  }
}

function validateChainPosition(input: {
  readonly producerSequence: number;
  readonly previousEventDigest?: string;
  readonly captureRecovery?: ReturnType<typeof validateCaptureRecovery>;
}): void {
  const noPriorCapturedEnvelope = [
    input.captureRecovery?.firstMissingSequence === 1,
    input.captureRecovery?.lastMissingSequence === input.producerSequence - 1,
  ].every(Boolean);
  const hasNoPriorEnvelope = [
    input.producerSequence === 1,
    noPriorCapturedEnvelope,
  ].some(Boolean);
  const invalidOrigin = [
    hasNoPriorEnvelope,
    input.previousEventDigest !== undefined,
  ].every(Boolean);
  if (invalidOrigin) {
    contractError(
      'CP_AUDIT_INVALID_CHAIN_ORIGIN',
      'an envelope without a prior captured producer event must not carry a previous event digest.',
    );
  }
  const missingChainDigest = [
    input.producerSequence > 1,
    !noPriorCapturedEnvelope,
    input.previousEventDigest === undefined,
  ].every(Boolean);
  if (missingChainDigest) {
    contractError(
      'CP_AUDIT_MISSING_CHAIN_DIGEST',
      'producer envelopes with prior captured evidence require previousEventDigest.',
    );
  }
}

function validateChainEvidence(
  input: Record<string, unknown>,
  producerSequence: number,
): {
  readonly previousEventDigest?: string;
  readonly captureRecovery?: ReturnType<typeof validateCaptureRecovery>;
} {
  const previousEventDigest = validatePreviousEventDigest(input);
  const captureRecovery =
    input.captureRecovery === undefined
      ? undefined
      : validateCaptureRecovery(input.captureRecovery);
  validateCaptureRecoveryPosition(captureRecovery, producerSequence);
  validateChainPosition({
    producerSequence,
    ...(previousEventDigest === undefined ? {} : { previousEventDigest }),
    ...(captureRecovery === undefined ? {} : { captureRecovery }),
  });
  return Object.freeze({
    ...(previousEventDigest === undefined ? {} : { previousEventDigest }),
    ...(captureRecovery === undefined ? {} : { captureRecovery }),
  });
}

function validateEnvelopeShape(input: Record<string, unknown>): void {
  assertExactKeys(
    input,
    [
      'schemaVersion',
      'eventId',
      'producer',
      'producerSequence',
      'emittedAt',
      'emissionClock',
      'correlation',
      'payloadSchemaVersion',
      'payloadFamily',
      'payloadDigest',
      'previousEventDigest',
      'captureRecovery',
      'eventDigest',
      'payload',
    ],
    'auditEnvelope',
  );
  if (input.schemaVersion !== CENTRALIZED_AUDIT_ENVELOPE_SCHEMA_VERSION) {
    contractError(
      'CP_AUDIT_UNSUPPORTED_ENVELOPE_VERSION',
      'auditEnvelope schemaVersion is not centralized-audit-envelope/v1.',
    );
  }
}

function envelopePreimage(input: {
  readonly eventId: string;
  readonly producer: ReturnType<
    typeof validateControlPlaneAuditProducerIdentity
  >;
  readonly producerSequence: number;
  readonly emittedAt: unknown;
  readonly correlation?: ReturnType<
    typeof validateControlPlaneAuditCorrelation
  >;
  readonly payloadSchemaVersion: string;
  readonly payloadFamily?: unknown;
  readonly payloadDigest: string;
  readonly previousEventDigest?: string;
  readonly captureRecovery?: ReturnType<typeof validateCaptureRecovery>;
  readonly payload: ControlPlaneAuditPayload | WriteSafetyAuditEvent;
}): Omit<CentralizedAuditEnvelope, 'eventDigest'> {
  return {
    schemaVersion: CENTRALIZED_AUDIT_ENVELOPE_SCHEMA_VERSION,
    eventId: input.eventId,
    producer: input.producer,
    producerSequence: input.producerSequence,
    emittedAt: input.emittedAt as string,
    emissionClock: { trust: 'producer-local-observation' as const },
    ...(input.correlation ? { correlation: input.correlation } : {}),
    payloadSchemaVersion: input.payloadSchemaVersion,
    ...(input.payloadFamily === undefined
      ? {}
      : { payloadFamily: input.payloadFamily }),
    payloadDigest: input.payloadDigest,
    ...(input.previousEventDigest
      ? { previousEventDigest: input.previousEventDigest }
      : {}),
    ...(input.captureRecovery
      ? { captureRecovery: input.captureRecovery }
      : {}),
    payload: input.payload,
  } as Omit<CentralizedAuditEnvelope, 'eventDigest'>;
}

function requireMatchingEventDigest(
  preimage: Omit<CentralizedAuditEnvelope, 'eventDigest'>,
  eventDigest: string,
): void {
  if (eventDigest !== digestCentralizedAuditEnvelopePreimage(preimage)) {
    contractError(
      'CP_AUDIT_EVENT_DIGEST_MISMATCH',
      'envelope eventDigest does not match canonical integrity preimage.',
    );
  }
}

/** Strictly validate an envelope, including canonical payload and event digests. */
export function validateCentralizedAuditEnvelope(
  input: unknown,
): CentralizedAuditEnvelope {
  assertRecord(input, 'auditEnvelope');
  validateEnvelopeShape(input);
  const eventId = validateEventId(input);
  const producer = validateControlPlaneAuditProducerIdentity(input.producer);
  const producerSequence = validatePositiveSequence(input.producerSequence);
  requireTimestampField(input, 'emittedAt', 'auditEnvelope');
  validateEmissionClock(input);
  const correlation =
    input.correlation === undefined
      ? undefined
      : validateControlPlaneAuditCorrelation(input.correlation);
  const payloadEvidence = validatePayloadEvidence(input);
  const chainEvidence = validateChainEvidence(input, producerSequence);
  const eventDigest = requireStringField(input, 'eventDigest', 'auditEnvelope');
  const preimage = envelopePreimage({
    eventId,
    producer,
    producerSequence,
    emittedAt: input.emittedAt,
    ...(correlation === undefined ? {} : { correlation }),
    payloadSchemaVersion: payloadEvidence.payloadSchemaVersion,
    payloadFamily: input.payloadFamily,
    payloadDigest: payloadEvidence.payloadDigest,
    ...chainEvidence,
    payload: payloadEvidence.payload,
  });
  requireMatchingEventDigest(preimage, eventDigest);
  return freezeControlPlaneData({
    ...preimage,
    eventDigest,
  }) as CentralizedAuditEnvelope;
}

/** Canonical digest of the structured redelivery tuple; never string concatenation. */
export function controlPlaneAuditRedeliveryDigest(
  envelope: CentralizedAuditEnvelope,
): string {
  return digestControlPlaneJson(
    controlPlaneAuditRedeliveryTuple({
      deploymentId: envelope.producer.deploymentId,
      instanceId: envelope.producer.instanceId,
      streamId: envelope.producer.streamId,
      producerSequence: envelope.producerSequence,
      eventId: envelope.eventId,
    }),
  );
}

/** Digest raw canonical UTF-8 text. Exported for batch/manifest evidence. */
export function sha256CanonicalTextDigest(canonicalText: string): string {
  return createHash('sha256').update(canonicalText, 'utf8').digest('hex');
}

export function canonicalizeControlPlaneAuditEvidence(value: unknown): string {
  return canonicalizeControlPlaneJson(value);
}

export class ControlPlaneAuditContractError extends ControlPlaneContractError {}
