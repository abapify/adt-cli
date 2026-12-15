/** Trusted producer stream factory for centralized audit envelopes. */

import { randomUUID } from 'node:crypto';
import type { WriteSafetyAuditEvent } from '../write-safety/audit';
import {
  CENTRALIZED_AUDIT_ENVELOPE_SCHEMA_VERSION,
  validateControlPlaneAuditCorrelation,
  validateControlPlaneAuditProducerIdentity,
  validateWriteSafetyAuditPayload,
  type CentralizedAuditEnvelope,
  type ControlPlaneAuditCaptureRecovery,
  type ControlPlaneAuditCorrelation,
  type ControlPlaneAuditPayload,
  type ControlPlaneAuditProducerIdentity,
} from './audit-contracts';
import { validateControlPlaneAuditPayload } from './audit-payload-validators';
import {
  completeCentralizedAuditEnvelope,
  digestControlPlaneAuditPayload,
} from './audit-envelope';
import { parseIsoTimestamp } from './validate-core';

/** Minimal local capture seam. Implementations must be synchronous. */
export interface ControlPlaneAuditEnvelopeSink {
  append(envelope: CentralizedAuditEnvelope): void;
}

export type ControlPlaneAuditCaptureStatus = 'captured' | 'capture-failed';

export interface ControlPlaneAuditCaptureFailureEvidence {
  readonly code: 'CP_AUDIT_LOCAL_CAPTURE_FAILED';
  readonly at: string;
  readonly producerSequence: number;
  readonly eventId: string;
  readonly eventDigest: string;
}

export type ControlPlaneAuditCaptureResult =
  | {
      readonly status: 'captured';
      readonly envelope: CentralizedAuditEnvelope;
      readonly failure?: never;
    }
  | {
      readonly status: 'capture-failed';
      readonly envelope?: never;
      readonly failure: ControlPlaneAuditCaptureFailureEvidence;
    };

/** Generic capture hook accepted by runtime control-plane seams. */
export interface ControlPlaneAuditCapture {
  capture(
    payload: ControlPlaneAuditPayload,
    options?: { readonly correlation?: ControlPlaneAuditCorrelation },
  ): ControlPlaneAuditCaptureResult;
}

export interface ControlPlaneAuditProducerOptions {
  readonly producer: ControlPlaneAuditProducerIdentity;
  readonly clock?: () => string;
  /** Trusted runtime/injected unique factory. Caller/tool input must never control this output. */
  readonly eventIdFactory?: () => string;
  /** Explicit synchronous local capture sink. Omitting a sink is invalid because construction alone is not capture evidence. */
  readonly sink: ControlPlaneAuditEnvelopeSink;
}

interface PendingGap {
  first: number;
  last: number;
  observedAt: string;
}

function validClockNow(clock: () => string): string {
  const now = clock();
  parseIsoTimestamp(now, 'auditProducer.clock');
  return now;
}

function validEventId(factory: () => string): string {
  const eventId = factory();
  if (eventId.trim() === '' || eventId.length > 512) {
    throw new Error('audit eventIdFactory must return a non-empty bounded id');
  }
  return eventId;
}

/**
 * One producer stream. Sequence assignment and digest chaining happen in one
 * synchronous construction step, so concurrent async callers cannot interleave
 * the counter within this producer object. No cross-stream ordering is implied.
 */
export class ControlPlaneAuditProducer implements ControlPlaneAuditCapture {
  readonly #producer: ControlPlaneAuditProducerIdentity;
  readonly #clock: () => string;
  readonly #eventIdFactory: () => string;
  readonly #sink: ControlPlaneAuditEnvelopeSink;
  #sequence = 0;
  #lastCapturedDigest?: string;
  #pendingGap?: PendingGap;
  readonly #wrappedWriteSafetyObjects = new WeakSet<object>();
  readonly #usedEventIds = new Set<string>();

  constructor(options: ControlPlaneAuditProducerOptions) {
    this.#producer = validateControlPlaneAuditProducerIdentity(
      options.producer,
    );
    this.#clock = options.clock ?? (() => new Date().toISOString());
    this.#eventIdFactory = options.eventIdFactory ?? randomUUID;
    if (!options.sink) {
      throw new Error(
        'control-plane audit capture requires an explicit synchronous local sink',
      );
    }
    this.#sink = options.sink;
    validClockNow(this.#clock);
  }

  get identity(): ControlPlaneAuditProducerIdentity {
    return this.#producer;
  }

  #recoveryForNextCapture(): ControlPlaneAuditCaptureRecovery | undefined {
    if (!this.#pendingGap) return undefined;
    return Object.freeze({
      firstMissingSequence: this.#pendingGap.first,
      lastMissingSequence: this.#pendingGap.last,
      missingCount: this.#pendingGap.last - this.#pendingGap.first + 1,
      reasonCode: 'CP_AUDIT_LOCAL_CAPTURE_FAILED',
      observedAt: this.#pendingGap.observedAt,
    });
  }

  #noteCaptureFailure(sequence: number, observedAt: string): void {
    if (this.#pendingGap && this.#pendingGap.last + 1 === sequence) {
      this.#pendingGap = { ...this.#pendingGap, last: sequence };
      return;
    }
    this.#pendingGap = { first: sequence, last: sequence, observedAt };
  }

  #construct(input: {
    readonly payload: ControlPlaneAuditPayload | WriteSafetyAuditEvent;
    readonly payloadFamily?: ControlPlaneAuditPayload['payloadFamily'];
    readonly correlation?: ControlPlaneAuditCorrelation;
    readonly emittedAt: string;
    readonly eventId: string;
  }): CentralizedAuditEnvelope {
    if (this.#usedEventIds.has(input.eventId)) {
      throw new Error(
        'audit eventIdFactory repeated an event id within one producer stream',
      );
    }
    const sequence = this.#sequence + 1;
    const captureRecovery = this.#recoveryForNextCapture();
    const preimage = {
      schemaVersion:
        CENTRALIZED_AUDIT_ENVELOPE_SCHEMA_VERSION as typeof CENTRALIZED_AUDIT_ENVELOPE_SCHEMA_VERSION,
      eventId: input.eventId,
      producer: this.#producer,
      producerSequence: sequence,
      emittedAt: input.emittedAt,
      emissionClock: { trust: 'producer-local-observation' as const },
      ...(input.correlation ? { correlation: input.correlation } : {}),
      payloadSchemaVersion: input.payload.schemaVersion,
      ...(input.payloadFamily ? { payloadFamily: input.payloadFamily } : {}),
      payloadDigest: digestControlPlaneAuditPayload(input.payload),
      ...(this.#lastCapturedDigest
        ? { previousEventDigest: this.#lastCapturedDigest }
        : {}),
      ...(captureRecovery ? { captureRecovery } : {}),
      payload: input.payload,
    };
    const envelope = completeCentralizedAuditEnvelope(preimage);
    // Sequence assignment is intentionally synchronous and atomic with
    // construction. The chain head advances only after accepted capture in
    // #append, so a failed capture never becomes hidden chain evidence.
    this.#sequence = sequence;
    this.#usedEventIds.add(input.eventId);
    return envelope;
  }

  /** Capture one control-plane payload. Capture failure is returned, never hidden. */
  capture(
    payloadInput: ControlPlaneAuditPayload,
    options: { readonly correlation?: ControlPlaneAuditCorrelation } = {},
  ): ControlPlaneAuditCaptureResult {
    const payload = validateControlPlaneAuditPayload(payloadInput);
    const emittedAt = validClockNow(this.#clock);
    const envelope = this.#construct({
      payload,
      payloadFamily: payload.payloadFamily,
      ...(options.correlation
        ? {
            correlation: validateControlPlaneAuditCorrelation(
              options.correlation,
            ),
          }
        : {}),
      emittedAt,
      eventId: validEventId(this.#eventIdFactory),
    });
    return this.#append(envelope, emittedAt);
  }

  /** Wrap and capture an existing trusted in-memory write-safety producer event without rewriting it. */
  captureWriteSafetyEvent(
    eventInput: WriteSafetyAuditEvent,
    options: { readonly activationId?: string } = {},
  ): ControlPlaneAuditCaptureResult {
    if (this.#wrappedWriteSafetyObjects.has(eventInput)) {
      throw new Error(
        'the same trusted write-safety event object was already wrapped by this producer; re-wrapping one emission occurrence would fabricate a new logical event identity',
      );
    }
    const payload = validateWriteSafetyAuditPayload(eventInput);
    this.#wrappedWriteSafetyObjects.add(eventInput);
    const emittedAt = validClockNow(this.#clock);
    const correlation = validateControlPlaneAuditCorrelation({
      invocationId: payload.correlationId,
      ...(options.activationId ? { activationId: options.activationId } : {}),
    });
    const envelope = this.#construct({
      payload,
      correlation,
      emittedAt,
      eventId: validEventId(this.#eventIdFactory),
    });
    return this.#append(envelope, emittedAt);
  }

  #append(
    envelope: CentralizedAuditEnvelope,
    observedAt: string,
  ): ControlPlaneAuditCaptureResult {
    try {
      this.#sink.append(envelope);
      this.#lastCapturedDigest = envelope.eventDigest;
      this.#pendingGap = undefined;
      return Object.freeze({ status: 'captured', envelope });
    } catch {
      this.#noteCaptureFailure(envelope.producerSequence, observedAt);
      return Object.freeze({
        status: 'capture-failed',
        failure: Object.freeze({
          code: 'CP_AUDIT_LOCAL_CAPTURE_FAILED',
          at: observedAt,
          producerSequence: envelope.producerSequence,
          eventId: envelope.eventId,
          eventDigest: envelope.eventDigest,
        }),
      });
    }
  }
}
