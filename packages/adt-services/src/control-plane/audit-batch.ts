/** Deterministic centralized-audit batch construction and at-least-once export retry. */

import {
  CENTRALIZED_AUDIT_ENVELOPE_SCHEMA_VERSION,
  CONTROL_PLANE_AUDIT_CANONICALIZATION_VERSION,
  type CentralizedAuditEnvelope,
} from './audit-contracts';
import {
  canonicalizeControlPlaneJson,
  digestControlPlaneJson,
} from './canonical';
import { validateCentralizedAuditEnvelope } from './audit-envelope';
import {
  ControlPlaneContractError,
  ControlPlaneDeterministicRejectionError,
} from './types';
import {
  assertExactKeys,
  assertPlainDataArray,
  assertRecord,
  contractError,
  requireTimestampField,
} from './validate-core';
import { randomUUID } from 'node:crypto';
import { requireBoundedStringField } from './audit-validation-core';

export const CENTRALIZED_AUDIT_BATCH_SCHEMA_VERSION =
  'centralized-audit-batch/v1';
export const CENTRALIZED_AUDIT_BATCH_MANIFEST_SCHEMA_VERSION =
  'centralized-audit-batch-manifest/v1';
export const CENTRALIZED_AUDIT_RECEIPT_SCHEMA_VERSION =
  'centralized-audit-receipt/v1';
export const CONTROL_PLANE_AUDIT_BATCH_MAX_EVENTS = 1024;

export interface ControlPlaneAuditStreamBatchEvidence {
  readonly deploymentId: string;
  readonly instanceId: string;
  readonly streamId: string;
  readonly firstSequence: number;
  readonly lastSequence: number;
  readonly eventCount: number;
  readonly firstEventDigest: string;
  readonly lastEventDigest: string;
  readonly continuity: 'complete' | 'capture_gap_present';
}

export interface ControlPlaneAuditBatchManifest {
  readonly schemaVersion: typeof CENTRALIZED_AUDIT_BATCH_MANIFEST_SCHEMA_VERSION;
  readonly canonicalizationVersion: typeof CONTROL_PLANE_AUDIT_CANONICALIZATION_VERSION;
  readonly envelopeSchemaVersion: typeof CENTRALIZED_AUDIT_ENVELOPE_SCHEMA_VERSION;
  readonly eventCount: number;
  readonly producerStreams: readonly ControlPlaneAuditStreamBatchEvidence[];
  /** SHA-256 over the canonical ordered list of event payload digests. */
  readonly payloadDigest: string;
  /** SHA-256 over the canonical ordered list of event digests. */
  readonly eventsDigest: string;
  /** Content-derived batch identity. Export retry metadata is outside this preimage. */
  readonly batchDigest: string;
}

export interface ControlPlaneAuditExportMetadata {
  readonly retryCount: number;
  readonly exportedAt: string;
  readonly exportAttemptId: string;
}

export interface CentralizedAuditBatch {
  readonly schemaVersion: typeof CENTRALIZED_AUDIT_BATCH_SCHEMA_VERSION;
  readonly manifest: ControlPlaneAuditBatchManifest;
  readonly exportMetadata: ControlPlaneAuditExportMetadata;
  readonly events: readonly CentralizedAuditEnvelope[];
}

function streamIdentityKey(envelope: CentralizedAuditEnvelope): string {
  return digestControlPlaneJson({
    keyVersion: 'control-plane-audit-stream/v1',
    deploymentId: envelope.producer.deploymentId,
    instanceId: envelope.producer.instanceId,
    streamId: envelope.producer.streamId,
  });
}

function requireValidGap(
  previous: CentralizedAuditEnvelope,
  current: CentralizedAuditEnvelope,
): void {
  const recovery = current.captureRecovery;
  const expectedFirst = previous.producerSequence + 1;
  const expectedLast = current.producerSequence - 1;
  const gapChecks = [
    recovery !== undefined,
    recovery?.firstMissingSequence === expectedFirst,
    recovery?.lastMissingSequence === expectedLast,
    recovery?.missingCount === expectedLast - expectedFirst + 1,
  ];
  if (gapChecks.some((check) => !check)) {
    throw new ControlPlaneContractError(
      'CP_AUDIT_SEQUENCE_GAP',
      'audit event stream contains an unmarked or contradictory sequence gap',
    );
  }
}

function validateStreamTransition(
  previous: CentralizedAuditEnvelope,
  current: CentralizedAuditEnvelope,
): 'complete' | 'capture_gap_present' {
  if (current.producerSequence <= previous.producerSequence) {
    throw new ControlPlaneContractError(
      'CP_AUDIT_SEQUENCE_CONFLICT',
      'audit event stream sequence is duplicated or reversed within a batch',
    );
  }
  if (current.producerSequence === previous.producerSequence + 1) {
    if (current.captureRecovery !== undefined) {
      throw new ControlPlaneContractError(
        'CP_AUDIT_CAPTURE_RECOVERY_CONTRADICTION',
        'audit event stream carries capture recovery for a contiguous captured transition',
      );
    }
    if (current.previousEventDigest !== previous.eventDigest) {
      throw new ControlPlaneContractError(
        'CP_AUDIT_CHAIN_DIGEST_CONFLICT',
        'audit event stream chain digest does not match the preceding captured event',
      );
    }
    return 'complete';
  }
  requireValidGap(previous, current);
  // Failed captures never enter the chain. The first successful event after
  // an explicitly marked capture gap must still link to the preceding captured
  // envelope digest; an unmarked export gap is classified before this check.
  if (current.previousEventDigest !== previous.eventDigest) {
    throw new ControlPlaneContractError(
      'CP_AUDIT_CHAIN_DIGEST_CONFLICT',
      'audit event stream chain digest does not match the preceding captured event',
    );
  }
  return 'capture_gap_present';
}

interface MutableStreamEvidence {
  firstSequence: number;
  lastSequence: number;
  eventCount: number;
  firstEventDigest: string;
  lastEventDigest: string;
  continuity: 'complete' | 'capture_gap_present';
  previous?: CentralizedAuditEnvelope;
  identity: CentralizedAuditEnvelope['producer'];
}

function initialStreamEvidence(
  envelope: CentralizedAuditEnvelope,
): MutableStreamEvidence {
  return {
    firstSequence: envelope.producerSequence,
    lastSequence: envelope.producerSequence,
    eventCount: 1,
    firstEventDigest: envelope.eventDigest,
    lastEventDigest: envelope.eventDigest,
    continuity: envelope.captureRecovery ? 'capture_gap_present' : 'complete',
    previous: envelope,
    identity: envelope.producer,
  };
}

function assertSameProducerIdentity(
  current: MutableStreamEvidence,
  envelope: CentralizedAuditEnvelope,
): void {
  if (
    canonicalizeControlPlaneJson(envelope.producer) ===
    canonicalizeControlPlaneJson(current.identity)
  ) {
    return;
  }
  throw new ControlPlaneContractError(
    'CP_AUDIT_PRODUCER_IDENTITY_CONFLICT',
    'audit event stream auxiliary producer identity changed within one stream',
  );
}

function applyStreamTransition(
  current: MutableStreamEvidence,
  envelope: CentralizedAuditEnvelope,
): void {
  const previous = current.previous;
  if (!previous) {
    throw new Error('audit stream evidence lost its preceding envelope');
  }
  const transition = validateStreamTransition(previous, envelope);
  if (transition === 'capture_gap_present') {
    current.continuity = 'capture_gap_present';
  }
  current.lastSequence = envelope.producerSequence;
  current.lastEventDigest = envelope.eventDigest;
  current.eventCount += 1;
  current.previous = envelope;
}

function streamEvidence(events: readonly CentralizedAuditEnvelope[]): {
  readonly streams: readonly ControlPlaneAuditStreamBatchEvidence[];
} {
  const byKey = new Map<string, MutableStreamEvidence>();
  const ordered: MutableStreamEvidence[] = [];
  for (const envelope of events) {
    const key = streamIdentityKey(envelope);
    let current = byKey.get(key);
    if (!current) {
      current = initialStreamEvidence(envelope);
      byKey.set(key, current);
      ordered.push(current);
      continue;
    }
    assertSameProducerIdentity(current, envelope);
    applyStreamTransition(current, envelope);
  }
  return {
    streams: Object.freeze(
      ordered.map((stream) =>
        Object.freeze({
          deploymentId: stream.identity.deploymentId,
          instanceId: stream.identity.instanceId,
          streamId: stream.identity.streamId,
          firstSequence: stream.firstSequence,
          lastSequence: stream.lastSequence,
          eventCount: stream.eventCount,
          firstEventDigest: stream.firstEventDigest,
          lastEventDigest: stream.lastEventDigest,
          continuity: stream.continuity,
        }),
      ),
    ),
  };
}

function manifestPreimage(input: {
  readonly eventCount: number;
  readonly producerStreams: readonly ControlPlaneAuditStreamBatchEvidence[];
  readonly payloadDigest: string;
  readonly eventsDigest: string;
}): Record<string, unknown> {
  return {
    schemaVersion: CENTRALIZED_AUDIT_BATCH_MANIFEST_SCHEMA_VERSION,
    canonicalizationVersion: CONTROL_PLANE_AUDIT_CANONICALIZATION_VERSION,
    envelopeSchemaVersion: CENTRALIZED_AUDIT_ENVELOPE_SCHEMA_VERSION,
    eventCount: input.eventCount,
    producerStreams: input.producerStreams,
    payloadDigest: input.payloadDigest,
    eventsDigest: input.eventsDigest,
  };
}

function buildManifest(
  events: readonly CentralizedAuditEnvelope[],
): ControlPlaneAuditBatchManifest {
  const streams = streamEvidence(events).streams;
  const payloadDigest = digestControlPlaneJson(
    events.map((event) => event.payloadDigest),
  );
  const eventsDigest = digestControlPlaneJson(
    events.map((event) => event.eventDigest),
  );
  const preimage = manifestPreimage({
    eventCount: events.length,
    producerStreams: streams,
    payloadDigest,
    eventsDigest,
  });
  return Object.freeze({
    ...preimage,
    batchDigest: digestControlPlaneJson(preimage),
  } as ControlPlaneAuditBatchManifest);
}

/** Construct a deterministic batch. Input event order is canonical evidence order. */
export function createControlPlaneAuditBatch(input: {
  readonly events: readonly unknown[];
  readonly exportedAt: string;
  readonly retryCount?: number;
  readonly exportAttemptId?: string;
}): CentralizedAuditBatch {
  if (
    input.events.length === 0 ||
    input.events.length > CONTROL_PLANE_AUDIT_BATCH_MAX_EVENTS
  ) {
    throw new ControlPlaneContractError(
      'CP_AUDIT_BATCH_EVENT_BOUND',
      'audit batch must contain between one and 1024 events',
    );
  }
  const events = Object.freeze(
    input.events.map((event) => validateCentralizedAuditEnvelope(event)),
  );
  const retryCount = input.retryCount ?? 0;
  if (!Number.isSafeInteger(retryCount) || retryCount < 0) {
    throw new ControlPlaneContractError(
      'CP_AUDIT_INVALID_RETRY_COUNT',
      'audit batch retryCount must be a non-negative safe integer',
    );
  }
  const exportMetadata = validateExportMetadata({
    retryCount,
    exportedAt: input.exportedAt,
    exportAttemptId: input.exportAttemptId ?? randomUUID(),
  });
  return Object.freeze({
    schemaVersion: CENTRALIZED_AUDIT_BATCH_SCHEMA_VERSION,
    manifest: buildManifest(events),
    exportMetadata,
    events,
  });
}

function validateExportMetadata(
  input: unknown,
): ControlPlaneAuditExportMetadata {
  assertRecord(input, 'auditBatch.exportMetadata');
  assertExactKeys(
    input,
    ['retryCount', 'exportedAt', 'exportAttemptId'],
    'auditBatch.exportMetadata',
  );
  requirePositiveIntegerOrZero(
    input,
    'retryCount',
    'auditBatch.exportMetadata',
  );
  requireTimestampField(input, 'exportedAt', 'auditBatch.exportMetadata');
  requireBoundedStringField(
    input,
    'exportAttemptId',
    'auditBatch.exportMetadata',
  );
  return Object.freeze({
    retryCount: input.retryCount as number,
    exportedAt: input.exportedAt as string,
    exportAttemptId: input.exportAttemptId as string,
  });
}

function requirePositiveIntegerOrZero(
  input: Record<string, unknown>,
  key: string,
  path: string,
): void {
  const value = Object.getOwnPropertyDescriptor(input, key)?.value;
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    contractError(
      'CP_AUDIT_INVALID_RETRY_COUNT',
      `${path}.${key} must be a non-negative safe integer`,
    );
  }
}

/** Strictly validate a batch and recompute every canonical manifest/digest fact. */
export function validateControlPlaneAuditBatch(
  input: unknown,
): CentralizedAuditBatch {
  assertRecord(input, 'auditBatch');
  assertExactKeys(
    input,
    ['schemaVersion', 'manifest', 'exportMetadata', 'events'],
    'auditBatch',
  );
  if (input.schemaVersion !== CENTRALIZED_AUDIT_BATCH_SCHEMA_VERSION) {
    contractError(
      'CP_AUDIT_UNSUPPORTED_BATCH_VERSION',
      'auditBatch schemaVersion is not centralized-audit-batch/v1',
    );
  }
  assertRecord(input.manifest, 'auditBatch.manifest');
  assertExactKeys(
    input.manifest,
    [
      'schemaVersion',
      'canonicalizationVersion',
      'envelopeSchemaVersion',
      'eventCount',
      'producerStreams',
      'payloadDigest',
      'eventsDigest',
      'batchDigest',
    ],
    'auditBatch.manifest',
  );
  if (!Array.isArray(input.events)) {
    contractError(
      'CP_CONTRACT_EXPECTED_ARRAY',
      'auditBatch.events must be an array',
    );
  }
  assertPlainDataArray(input.events, 'auditBatch.events');
  const exportMetadata = validateExportMetadata(input.exportMetadata);
  const reconstructed = createControlPlaneAuditBatch({
    events: input.events,
    exportedAt: exportMetadata.exportedAt,
    retryCount: exportMetadata.retryCount,
    exportAttemptId: exportMetadata.exportAttemptId,
  });
  if (
    canonicalizeControlPlaneJson(reconstructed.manifest) !==
    canonicalizeControlPlaneJson(input.manifest)
  ) {
    contractError(
      'CP_AUDIT_BATCH_MANIFEST_MISMATCH',
      'audit batch manifest does not match canonical event evidence',
    );
  }
  return Object.freeze({
    schemaVersion: CENTRALIZED_AUDIT_BATCH_SCHEMA_VERSION,
    manifest: reconstructed.manifest,
    exportMetadata,
    events: reconstructed.events,
  });
}

/** Replace only attempt metadata; canonical batch digest identity remains unchanged. */
export function controlPlaneAuditBatchForAttempt(
  batch: CentralizedAuditBatch,
  metadata: ControlPlaneAuditExportMetadata,
): CentralizedAuditBatch {
  return Object.freeze({
    ...batch,
    exportMetadata: validateExportMetadata(metadata),
  });
}

function validMaxAttempts(value: number | undefined): number {
  const maxAttempts = value ?? 3;
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1) {
    throw new RangeError('maxAttempts must be a positive safe integer');
  }
  return maxAttempts;
}

function exportMetadataForAttempt(input: {
  readonly attempt: number;
  readonly clock: () => string;
  readonly attemptIdFactory?: () => string;
}): ControlPlaneAuditExportMetadata {
  return {
    retryCount: input.attempt - 1,
    exportedAt: input.clock(),
    exportAttemptId: (input.attemptIdFactory ?? randomUUID)(),
  };
}

function assertRetryableDeliveryError(
  error: unknown,
  isRetryable?: (error: unknown) => boolean,
): void {
  if (error instanceof ControlPlaneDeterministicRejectionError) throw error;
  if (isRetryable && !isRetryable(error)) throw error;
}

function deliverySuccess<Receipt>(input: {
  readonly attempts: number;
  readonly batch: CentralizedAuditBatch;
  readonly receipt: Receipt;
}): ControlPlaneAuditExportResult<Receipt> {
  return Object.freeze({
    delivered: true,
    attempts: input.attempts,
    batch: input.batch,
    receipt: input.receipt,
  });
}

function deliveryExhausted<Receipt>(input: {
  readonly attempts: number;
  readonly batch: CentralizedAuditBatch;
}): ControlPlaneAuditExportResult<Receipt> {
  return Object.freeze({
    delivered: false,
    attempts: input.attempts,
    batch: input.batch,
    failure: Object.freeze({
      classification: 'retryable-exhausted' as const,
      // Transport error text is intentionally not copied here: it can contain
      // endpoint URLs, credentials, or caller-controlled payload fragments.
      message: 'audit export delivery failed after bounded retry',
    }),
  });
}

export interface ControlPlaneAuditExportResult<Receipt = unknown> {
  readonly delivered: boolean;
  readonly attempts: number;
  readonly batch: CentralizedAuditBatch;
  readonly receipt?: Receipt;
  readonly failure?: {
    readonly classification: 'retryable-exhausted';
    readonly message: string;
  };
}

/**
 * Bounded at-least-once delivery helper. The transport is caller-owned; this
 * helper does not implement a network exporter or central endpoint.
 */
export async function deliverControlPlaneAuditBatchWithRetry<Receipt>(input: {
  readonly batch: CentralizedAuditBatch;
  readonly deliver: (batch: CentralizedAuditBatch) => Promise<Receipt>;
  readonly maxAttempts?: number;
  readonly clock?: () => string;
  readonly attemptIdFactory?: () => string;
  /** Transport-owned transient-error classification. Deterministic contract errors never retry. */
  readonly isRetryable?: (error: unknown) => boolean;
}): Promise<ControlPlaneAuditExportResult<Receipt>> {
  const maxAttempts = validMaxAttempts(input.maxAttempts);
  const clock = input.clock ?? (() => new Date().toISOString());
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const attemptBatch = controlPlaneAuditBatchForAttempt(
      input.batch,
      exportMetadataForAttempt({
        attempt,
        clock,
        ...(input.attemptIdFactory
          ? { attemptIdFactory: input.attemptIdFactory }
          : {}),
      }),
    );
    try {
      const receipt = await input.deliver(attemptBatch);
      return deliverySuccess({
        attempts: attempt,
        batch: attemptBatch,
        receipt,
      });
    } catch (error) {
      assertRetryableDeliveryError(error, input.isRetryable);
      // Retry exhaustion is classified below without copying transport error text.
    }
  }
  return deliveryExhausted({ attempts: maxAttempts, batch: input.batch });
}
