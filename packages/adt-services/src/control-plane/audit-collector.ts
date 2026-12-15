/**
 * Reference in-memory centralized-audit collector.
 *
 * This adapter exists to prove local contract semantics in tests. It is mock /
 * process-memory-only evidence, not production storage, not WORM/immutable
 * storage, not a hosted collector, and not compliance evidence.
 */

import { randomUUID } from 'node:crypto';
import type { CentralizedAuditEnvelope } from './audit-contracts';
import {
  controlPlaneAuditRedeliveryDigest,
  validateCentralizedAuditEnvelope,
} from './audit-envelope';
import {
  CENTRALIZED_AUDIT_RECEIPT_SCHEMA_VERSION,
  validateControlPlaneAuditBatch,
  type CentralizedAuditBatch,
} from './audit-batch';
import { digestControlPlaneJson } from './canonical';
import {
  ControlPlaneContractError,
  ControlPlaneDeterministicRejectionError,
} from './types';

export type ControlPlaneAuditIngestClassification =
  | 'malformed'
  | 'unsupported-version'
  | 'digest-mismatch'
  | 'sequence-gap'
  | 'conflict';

export class ControlPlaneAuditIngestError extends ControlPlaneDeterministicRejectionError {
  override readonly name = 'ControlPlaneAuditIngestError';

  constructor(
    readonly classification: ControlPlaneAuditIngestClassification,
    message: string,
    readonly quarantined = true,
  ) {
    super(message);
  }
}

export interface ControlPlaneAuditCollectorReceipt {
  readonly schemaVersion: typeof CENTRALIZED_AUDIT_RECEIPT_SCHEMA_VERSION;
  readonly receiptId: string;
  readonly batchDigest: string;
  readonly acceptedAt: string;
  readonly eventCount: number;
  readonly duplicateRedelivery: boolean;
  readonly persisted: true;
  readonly chainVerification: 'complete' | 'partial_capture_gap';
  readonly storage: {
    readonly kind: 'in-memory-reference';
    readonly evidenceClass: 'mock';
    readonly durability: 'process-memory-only';
  };
}

export interface ControlPlaneAuditQuarantineEvidence {
  readonly classification: ControlPlaneAuditIngestClassification;
  readonly at: string;
  readonly batchDigest?: string;
  readonly reasonCode?: string;
}

interface StreamState {
  readonly lastSequence: number;
  readonly lastEventDigest: string;
  readonly producerDigest: string;
}

function streamKey(envelope: CentralizedAuditEnvelope): string {
  return digestControlPlaneJson({
    keyVersion: 'control-plane-audit-stream/v1',
    deploymentId: envelope.producer.deploymentId,
    instanceId: envelope.producer.instanceId,
    streamId: envelope.producer.streamId,
  });
}

const UNSUPPORTED_VERSION_CODES = new Set([
  'CP_AUDIT_UNSUPPORTED_BATCH_VERSION',
  'CP_AUDIT_UNSUPPORTED_ENVELOPE_VERSION',
  'CP_AUDIT_UNSUPPORTED_PAYLOAD_VERSION',
]);
const DIGEST_MISMATCH_CODES = new Set([
  'CP_AUDIT_BATCH_MANIFEST_MISMATCH',
  'CP_AUDIT_CHAIN_DIGEST_CONFLICT',
  'CP_AUDIT_EVENT_DIGEST_MISMATCH',
  'CP_AUDIT_PAYLOAD_DIGEST_MISMATCH',
]);
const CONFLICT_CODES = new Set([
  'CP_AUDIT_CAPTURE_RECOVERY_CONTRADICTION',
  'CP_AUDIT_PRODUCER_IDENTITY_CONFLICT',
  'CP_AUDIT_REDELIVERY_CONFLICT',
  'CP_AUDIT_SEQUENCE_CONFLICT',
]);

function classifyContractError(
  error: unknown,
): ControlPlaneAuditIngestClassification {
  if (error instanceof ControlPlaneContractError) {
    if (UNSUPPORTED_VERSION_CODES.has(error.code)) return 'unsupported-version';
    if (DIGEST_MISMATCH_CODES.has(error.code)) return 'digest-mismatch';
    if (CONFLICT_CODES.has(error.code)) return 'conflict';
    if (error.code === 'CP_AUDIT_SEQUENCE_GAP') return 'sequence-gap';
  }
  return 'malformed';
}

function recoveryMatchesGap(
  previousSequence: number,
  current: CentralizedAuditEnvelope,
): boolean {
  const recovery = current.captureRecovery;
  if (!recovery) return false;
  return (
    recovery.firstMissingSequence === previousSequence + 1 &&
    recovery.lastMissingSequence === current.producerSequence - 1 &&
    recovery.missingCount ===
      current.producerSequence - 1 - (previousSequence + 1) + 1
  );
}

/**
 * Reference collector with explicit rejection/quarantine evidence. Acceptance
 * is all-or-nothing for one batch; mixed duplicate/new overlap is rejected
 * rather than partially repaired.
 */
export class ReferenceControlPlaneAuditCollector {
  readonly #clock: () => string;
  readonly #receiptIdFactory: () => string;
  readonly #batches = new Map<
    string,
    {
      readonly batch: CentralizedAuditBatch;
      readonly receipt: ControlPlaneAuditCollectorReceipt;
    }
  >();
  readonly #redeliveries = new Map<string, string>();
  readonly #streams = new Map<string, StreamState>();
  readonly #quarantine: ControlPlaneAuditQuarantineEvidence[] = [];
  #ingesting = false;

  constructor(
    options: {
      readonly clock?: () => string;
      readonly receiptIdFactory?: () => string;
    } = {},
  ) {
    this.#clock = options.clock ?? (() => new Date().toISOString());
    this.#receiptIdFactory = options.receiptIdFactory ?? randomUUID;
  }

  get quarantines(): readonly ControlPlaneAuditQuarantineEvidence[] {
    return Object.freeze([...this.#quarantine]);
  }

  get acceptedEventCount(): number {
    return this.#redeliveries.size;
  }

  #quarantineAndThrow(
    classification: ControlPlaneAuditIngestClassification,
    message: string,
    batchDigest?: string,
    reasonCode?: string,
  ): never {
    let at = 'collector-clock-unavailable';
    try {
      at = this.#clock();
    } catch {
      // Timestamp unavailability is explicit evidence; it must not mask the rejection.
    }
    this.#quarantine.push(
      Object.freeze({
        classification,
        at,
        ...(batchDigest ? { batchDigest } : {}),
        ...(reasonCode ? { reasonCode } : {}),
      }),
    );
    throw new ControlPlaneAuditIngestError(classification, message);
  }

  #validateBatch(input: unknown): CentralizedAuditBatch {
    try {
      return validateControlPlaneAuditBatch(input);
    } catch (error) {
      const classification = classifyContractError(error);
      const reasonCode =
        error instanceof ControlPlaneContractError ? error.code : undefined;
      this.#quarantineAndThrow(
        classification,
        error instanceof Error ? error.message : 'malformed audit batch',
        undefined,
        reasonCode,
      );
    }
  }

  #duplicateAnalysis(batch: CentralizedAuditBatch): {
    readonly duplicateCount: number;
    readonly conflictingTuple: boolean;
  } {
    let duplicateCount = 0;
    let conflictingTuple = false;
    for (const event of batch.events) {
      const redelivery = controlPlaneAuditRedeliveryDigest(event);
      const acceptedDigest = this.#redeliveries.get(redelivery);
      if (acceptedDigest === undefined) continue;
      if (acceptedDigest === event.eventDigest) duplicateCount += 1;
      else conflictingTuple = true;
    }
    return { duplicateCount, conflictingTuple };
  }

  #assertPersistedProducerIdentity(input: {
    readonly event: CentralizedAuditEnvelope;
    readonly persisted: { readonly producerDigest: string } | undefined;
    readonly batchDigest: string;
  }): void {
    if (
      input.persisted &&
      input.persisted.producerDigest !==
        digestControlPlaneJson(input.event.producer)
    ) {
      this.#quarantineAndThrow(
        'conflict',
        'reference collector observed changed auxiliary producer identity within one stream',
        input.batchDigest,
        'CP_AUDIT_PRODUCER_IDENTITY_CONFLICT',
      );
    }
  }

  #validateStreamOrigin(input: {
    readonly event: CentralizedAuditEnvelope;
    readonly batchDigest: string;
  }): 'complete' | 'partial_capture_gap' {
    if (input.event.producerSequence === 1) return 'complete';
    const recovery = input.event.captureRecovery;
    const originGap =
      recovery !== undefined &&
      recovery.firstMissingSequence === 1 &&
      recovery.lastMissingSequence === input.event.producerSequence - 1 &&
      recovery.missingCount === input.event.producerSequence - 1;
    if (!originGap) {
      this.#quarantineAndThrow(
        'sequence-gap',
        'reference collector has no producer-stream history for a non-origin sequence',
        input.batchDigest,
        'CP_AUDIT_SEQUENCE_GAP',
      );
    }
    return 'partial_capture_gap';
  }

  #assertChainDigest(input: {
    readonly event: CentralizedAuditEnvelope;
    readonly expectedPrevious: string | undefined;
    readonly batchDigest: string;
  }): void {
    if (input.event.previousEventDigest !== input.expectedPrevious) {
      this.#quarantineAndThrow(
        'digest-mismatch',
        'reference collector observed a chain digest conflict',
        input.batchDigest,
        'CP_AUDIT_CHAIN_DIGEST_CONFLICT',
      );
    }
  }

  #validateStreamTransition(input: {
    readonly event: CentralizedAuditEnvelope;
    readonly previous: CentralizedAuditEnvelope | undefined;
    readonly persisted:
      | { readonly lastSequence: number; readonly lastEventDigest: string }
      | undefined;
    readonly batchDigest: string;
  }): 'complete' | 'partial_capture_gap' {
    const previousSequence =
      input.previous?.producerSequence ?? input.persisted?.lastSequence;
    if (previousSequence === undefined) {
      return this.#validateStreamOrigin(input);
    }
    if (input.event.producerSequence <= previousSequence) {
      this.#quarantineAndThrow(
        'conflict',
        'reference collector observed duplicated or reversed stream sequence',
        input.batchDigest,
        'CP_AUDIT_SEQUENCE_CONFLICT',
      );
    }
    const expectedPrevious =
      input.previous?.eventDigest ?? input.persisted?.lastEventDigest;
    if (input.event.producerSequence === previousSequence + 1) {
      if (input.event.captureRecovery !== undefined) {
        this.#quarantineAndThrow(
          'conflict',
          'reference collector observed capture recovery on a contiguous stream transition',
          input.batchDigest,
          'CP_AUDIT_CAPTURE_RECOVERY_CONTRADICTION',
        );
      }
      this.#assertChainDigest({
        event: input.event,
        expectedPrevious,
        batchDigest: input.batchDigest,
      });
      return 'complete';
    }
    if (!recoveryMatchesGap(previousSequence, input.event)) {
      this.#quarantineAndThrow(
        'sequence-gap',
        'reference collector observed an unmarked audit sequence gap',
        input.batchDigest,
        'CP_AUDIT_SEQUENCE_GAP',
      );
    }
    this.#assertChainDigest({
      event: input.event,
      expectedPrevious,
      batchDigest: input.batchDigest,
    });
    return 'partial_capture_gap';
  }

  #validateContinuity(
    batch: CentralizedAuditBatch,
  ): 'complete' | 'partial_capture_gap' {
    const local = new Map<string, CentralizedAuditEnvelope>();
    let chainVerification: 'complete' | 'partial_capture_gap' = 'complete';
    for (const event of batch.events) {
      validateCentralizedAuditEnvelope(event);
      const key = streamKey(event);
      const persisted = this.#streams.get(key);
      this.#assertPersistedProducerIdentity({
        event,
        persisted,
        batchDigest: batch.manifest.batchDigest,
      });
      const transition = this.#validateStreamTransition({
        event,
        previous: local.get(key),
        persisted,
        batchDigest: batch.manifest.batchDigest,
      });
      if (transition === 'partial_capture_gap') {
        chainVerification = 'partial_capture_gap';
      }
      local.set(key, event);
    }
    return chainVerification;
  }

  #receiptFor(input: {
    readonly batch: CentralizedAuditBatch;
    readonly chainVerification: 'complete' | 'partial_capture_gap';
    readonly receiptId: string;
    readonly acceptedAt: string;
  }): ControlPlaneAuditCollectorReceipt {
    return Object.freeze({
      schemaVersion: CENTRALIZED_AUDIT_RECEIPT_SCHEMA_VERSION,
      receiptId: input.receiptId,
      batchDigest: input.batch.manifest.batchDigest,
      acceptedAt: input.acceptedAt,
      eventCount: input.batch.events.length,
      duplicateRedelivery: false,
      persisted: true,
      chainVerification: input.chainVerification,
      storage: Object.freeze({
        kind: 'in-memory-reference' as const,
        evidenceClass: 'mock' as const,
        durability: 'process-memory-only' as const,
      }),
    });
  }

  #commitBatch(
    batch: CentralizedAuditBatch,
    receipt: ControlPlaneAuditCollectorReceipt,
  ): void {
    for (const event of batch.events) {
      this.#redeliveries.set(
        controlPlaneAuditRedeliveryDigest(event),
        event.eventDigest,
      );
    }
    this.#batches.set(batch.manifest.batchDigest, { batch, receipt });
    const lastEventByStream = new Map<string, CentralizedAuditEnvelope>();
    for (const event of batch.events) {
      lastEventByStream.set(streamKey(event), event);
    }
    for (const stream of batch.manifest.producerStreams) {
      const key = digestControlPlaneJson({
        keyVersion: 'control-plane-audit-stream/v1',
        deploymentId: stream.deploymentId,
        instanceId: stream.instanceId,
        streamId: stream.streamId,
      });
      const lastEvent = lastEventByStream.get(key);
      if (!lastEvent) {
        throw new Error('accepted audit batch stream lost its final envelope');
      }
      this.#streams.set(key, {
        lastSequence: stream.lastSequence,
        lastEventDigest: stream.lastEventDigest,
        producerDigest: digestControlPlaneJson(lastEvent.producer),
      });
    }
  }

  /** Ingest one batch atomically into the reference in-memory adapter. */
  ingest(input: unknown): ControlPlaneAuditCollectorReceipt {
    if (this.#ingesting) {
      throw new ControlPlaneAuditIngestError(
        'conflict',
        'reference collector ingestion is not reentrant',
        false,
      );
    }
    this.#ingesting = true;
    try {
      return this.#ingestReentrant(input);
    } finally {
      this.#ingesting = false;
    }
  }

  #ingestReentrant(input: unknown): ControlPlaneAuditCollectorReceipt {
    const batch = this.#validateBatch(input);
    const duplicates = this.#duplicateAnalysis(batch);
    if (duplicates.conflictingTuple) {
      this.#quarantineAndThrow(
        'conflict',
        'reference collector observed conflicting content for the same structured redelivery tuple',
        batch.manifest.batchDigest,
        'CP_AUDIT_REDELIVERY_CONFLICT',
      );
    }
    if (duplicates.duplicateCount === batch.events.length) {
      const existing = this.#batches.get(batch.manifest.batchDigest);
      if (!existing) {
        this.#quarantineAndThrow(
          'conflict',
          'reference collector observed duplicate events without the identical accepted batch evidence',
          batch.manifest.batchDigest,
          'CP_AUDIT_PARTIAL_BATCH_OVERLAP',
        );
      }
      return Object.freeze({
        ...existing.receipt,
        duplicateRedelivery: true,
      });
    }
    if (duplicates.duplicateCount > 0) {
      this.#quarantineAndThrow(
        'conflict',
        'reference collector rejects mixed duplicate/new batch overlap instead of partially repairing it',
        batch.manifest.batchDigest,
        'CP_AUDIT_MIXED_BATCH_OVERLAP',
      );
    }

    const chainVerification = this.#validateContinuity(batch);
    // Resolve external clock/id inputs before the atomic in-memory commit so an
    // injected failure cannot leave redelivery state without batch/receipt state.
    const receiptId = this.#receiptIdFactory();
    const acceptedAt = this.#clock();
    const receipt = this.#receiptFor({
      batch,
      chainVerification,
      receiptId,
      acceptedAt,
    });
    // Commit canonical batch, redelivery, and stream evidence contiguously in
    // process memory. The receipt is returned only after that accepted state
    // exists and remains process-memory-only mock evidence.
    this.#commitBatch(batch, receipt);
    return receipt;
  }

  /** Test/inspection helper returning canonical accepted batch evidence by digest. */
  acceptedBatch(batchDigest: string): CentralizedAuditBatch | undefined {
    return this.#batches.get(batchDigest)?.batch;
  }
}
