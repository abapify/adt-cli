import type {
  ControlPlaneQuotaConsumptionRejection,
  ControlPlaneQuotaEvidenceRequirement,
  ControlPlaneQuotaReservationCommitResult,
  ControlPlaneQuotaReservationPart,
  ControlPlaneQuotaReservationReconciliation,
  ControlPlaneQuotaReservationTerminalReason,
  ControlPlaneQuotaStoreAdmissionResult,
  ControlPlaneQuotaStoreEvidence,
  ControlPlaneQuotaStoreReservationResult,
  ControlPlaneQuotaWindowedStore,
} from './quota-runtime-types';
import { ControlPlaneQuotaStoreUnavailableError } from './quota-runtime-types';
import { parseIsoTimestamp } from './validate-core';

const RECONCILIATION_HISTORY_CAPACITY = 1024;
const WINDOW_BUCKET_CAPACITY = 4096;

interface BucketReservationState {
  readonly cost: number;
  readonly expiresAtMs: number;
}

interface WindowBucketState {
  committed: number;
  reserved: number;
  readonly windowStartSeconds: number;
  readonly windowSeconds: number;
  readonly reservations: Map<string, BucketReservationState>;
}

interface ReservationState {
  readonly parts: readonly ControlPlaneQuotaReservationPart[];
  readonly expiresAtMs: number;
}

function createBucket(
  part: ControlPlaneQuotaReservationPart,
): WindowBucketState {
  return {
    committed: 0,
    reserved: 0,
    windowStartSeconds: part.windowStartSeconds,
    windowSeconds: part.windowSeconds,
    reservations: new Map(),
  };
}

function reservationError(reason: string): Error {
  return new Error(`Invalid quota reservation input: ${reason}`);
}

const PART_INTEGER_RULES = Object.freeze([
  { key: 'cost', minimum: 1, label: 'positive' },
  { key: 'limit', minimum: 1, label: 'positive' },
  { key: 'windowSeconds', minimum: 1, label: 'positive' },
  { key: 'windowStartSeconds', minimum: 0, label: 'non-negative' },
] as const);

function partIntegerValue(
  part: ControlPlaneQuotaReservationPart,
  key: (typeof PART_INTEGER_RULES)[number]['key'],
): number {
  if (key === 'cost') return part.cost;
  if (key === 'limit') return part.limit;
  if (key === 'windowSeconds') return part.windowSeconds;
  return part.windowStartSeconds;
}

function assertValidPartIntegers(part: ControlPlaneQuotaReservationPart): void {
  for (const rule of PART_INTEGER_RULES) {
    const value = partIntegerValue(part, rule.key);
    if (!Number.isSafeInteger(value) || value < rule.minimum) {
      throw reservationError(
        `${rule.key} must be a ${rule.label} safe integer`,
      );
    }
  }
}

function assertValidParts(
  parts: readonly ControlPlaneQuotaReservationPart[],
): void {
  const seen = new Set<string>();
  for (const part of parts) {
    assertValidPartIntegers(part);
    if (seen.has(part.bucketKeyDigest)) {
      throw reservationError('duplicate bucket key in one atomic admission');
    }
    seen.add(part.bucketKeyDigest);
  }
}

function rejectionFor(
  part: ControlPlaneQuotaReservationPart,
  usageBefore: number,
): ControlPlaneQuotaConsumptionRejection {
  return {
    bucketKeyDigest: part.bucketKeyDigest,
    dimension: part.dimension,
    profileId: part.profileId,
    limit: part.limit,
    usageBefore,
    cost: part.cost,
  };
}

function staleEvidence(
  evidence: ControlPlaneQuotaStoreEvidence,
  requirement: ControlPlaneQuotaEvidenceRequirement | undefined,
): boolean {
  if (!requirement) return false;
  const evidenceMs = parseIsoTimestamp(evidence.evidenceAt, 'quota.evidenceAt');
  const notBeforeMs = parseIsoTimestamp(
    requirement.notBefore,
    'quota.evidenceRequirement.notBefore',
  );
  const notAfterMs = parseIsoTimestamp(
    requirement.notAfter,
    'quota.evidenceRequirement.notAfter',
  );
  return evidenceMs < notBeforeMs || evidenceMs > notAfterMs;
}

class QuotaStoreCore {
  readonly #buckets = new Map<string, WindowBucketState>();
  readonly #reservations = new Map<string, ReservationState>();
  readonly #reconciliations: ControlPlaneQuotaReservationReconciliation[] = [];
  #truncatedReconciliations = 0;

  #bucket(part: ControlPlaneQuotaReservationPart): WindowBucketState {
    const existing = this.#buckets.get(part.bucketKeyDigest);
    if (existing) return existing;
    const created = createBucket(part);
    this.#buckets.set(part.bucketKeyDigest, created);
    return created;
  }

  #usage(part: ControlPlaneQuotaReservationPart): number {
    const bucket = this.#buckets.get(part.bucketKeyDigest);
    if (!bucket) return 0;
    return bucket.committed + bucket.reserved;
  }

  #firstBlockingPart(parts: readonly ControlPlaneQuotaReservationPart[]) {
    return parts.find((part) => this.#usage(part) + part.cost > part.limit);
  }

  #assertBucketCapacity(
    parts: readonly ControlPlaneQuotaReservationPart[],
  ): void {
    const newKeys = new Set(
      parts
        .filter((part) => !this.#buckets.has(part.bucketKeyDigest))
        .map((part) => part.bucketKeyDigest),
    );
    if (this.#buckets.size + newKeys.size <= WINDOW_BUCKET_CAPACITY) return;
    throw new ControlPlaneQuotaStoreUnavailableError(
      'Quota window bucket capacity is exhausted; refusing to evict live allowance or grow memory without bound.',
    );
  }

  #recordReconciliation(
    event: ControlPlaneQuotaReservationReconciliation,
  ): void {
    this.#reconciliations.push(event);
    while (this.#reconciliations.length > RECONCILIATION_HISTORY_CAPACITY) {
      this.#reconciliations.shift();
      this.#truncatedReconciliations += 1;
    }
  }

  #expireReservationIfDue(
    reservationId: string,
    reservation: ReservationState,
    nowMs: number,
    now: string,
  ): void {
    if (reservation.expiresAtMs > nowMs) return;
    if (!this.#removeReservation(reservationId)) return;
    this.#recordReconciliation(
      Object.freeze({
        reservationId,
        reason: 'expired_unreconciled',
        at: now,
      }),
    );
  }

  #bucketCanBePruned(bucket: WindowBucketState, nowSeconds: number): boolean {
    return (
      bucket.reservations.size === 0 &&
      bucket.windowStartSeconds + bucket.windowSeconds <= nowSeconds
    );
  }

  /** Expired fixed windows without active reservations can never be used again under monotone time. */
  pruneExpiredBuckets(nowMs: number): void {
    const nowSeconds = Math.floor(nowMs / 1000);
    const now = new Date(nowMs).toISOString();
    // Abandoned reservations must not pin expired buckets forever. Reconcile
    // them explicitly before pruning so crash/partial submission can neither
    // consume allowance permanently nor silently become free allowance.
    for (const [reservationId, reservation] of [...this.#reservations]) {
      this.#expireReservationIfDue(reservationId, reservation, nowMs, now);
    }
    for (const [key, bucket] of this.#buckets) {
      if (this.#bucketCanBePruned(bucket, nowSeconds)) {
        this.#buckets.delete(key);
      }
    }
  }

  consume(
    parts: readonly ControlPlaneQuotaReservationPart[],
    evidence: ControlPlaneQuotaStoreEvidence,
    nowMs: number,
    evidenceRequirement?: ControlPlaneQuotaEvidenceRequirement,
  ): ControlPlaneQuotaStoreAdmissionResult {
    assertValidParts(parts);
    this.pruneExpiredBuckets(nowMs);
    if (staleEvidence(evidence, evidenceRequirement)) {
      return Object.freeze({ admitted: false, evidence, staleEvidence: true });
    }
    this.#assertBucketCapacity(parts);
    const blocking = this.#firstBlockingPart(parts);
    if (blocking) {
      return Object.freeze({
        admitted: false,
        evidence,
        rejection: rejectionFor(blocking, this.#usage(blocking)),
      });
    }
    for (const part of parts) {
      this.#bucket(part).committed += part.cost;
    }
    return Object.freeze({ admitted: true, evidence });
  }

  #assertValidReservationInput(input: {
    readonly reservationId: string;
    readonly parts: readonly ControlPlaneQuotaReservationPart[];
    readonly expiresAt: string;
    readonly now: string;
  }): { readonly expiresAtMs: number; readonly nowMs: number } {
    if (input.reservationId.trim() === '') {
      throw reservationError('reservationId must be non-empty');
    }
    if (this.#reservations.has(input.reservationId)) {
      throw reservationError('reservationId must be unique');
    }
    assertValidParts(input.parts);
    const expiresAtMs = parseIsoTimestamp(
      input.expiresAt,
      'reservation.expiresAt',
    );
    const nowMs = parseIsoTimestamp(input.now, 'quota.now');
    if (expiresAtMs <= nowMs) {
      throw reservationError('expiresAt must be after now');
    }
    return { expiresAtMs, nowMs };
  }

  reserve(input: {
    readonly reservationId: string;
    readonly parts: readonly ControlPlaneQuotaReservationPart[];
    readonly expiresAt: string;
    readonly now: string;
    readonly evidence: ControlPlaneQuotaStoreEvidence;
    readonly evidenceRequirement?: ControlPlaneQuotaEvidenceRequirement;
  }): ControlPlaneQuotaStoreReservationResult {
    const { expiresAtMs, nowMs } = this.#assertValidReservationInput(input);
    this.pruneExpiredBuckets(nowMs);
    if (staleEvidence(input.evidence, input.evidenceRequirement)) {
      return Object.freeze({
        reserved: false,
        evidence: input.evidence,
        staleEvidence: true,
      });
    }
    this.#assertBucketCapacity(input.parts);
    const blocking = this.#firstBlockingPart(input.parts);
    if (blocking) {
      return Object.freeze({
        reserved: false,
        evidence: input.evidence,
        rejection: rejectionFor(blocking, this.#usage(blocking)),
      });
    }
    for (const part of input.parts) {
      const bucket = this.#bucket(part);
      bucket.reserved += part.cost;
      bucket.reservations.set(input.reservationId, {
        cost: part.cost,
        expiresAtMs,
      });
    }
    this.#reservations.set(
      input.reservationId,
      Object.freeze({ parts: input.parts, expiresAtMs }),
    );
    return Object.freeze({ reserved: true, evidence: input.evidence });
  }

  #removeReservation(reservationId: string): ReservationState | undefined {
    const reservation = this.#reservations.get(reservationId);
    if (!reservation) return undefined;
    for (const part of reservation.parts) {
      const bucket = this.#buckets.get(part.bucketKeyDigest);
      const bucketReservation = bucket?.reservations.get(reservationId);
      if (!bucket || !bucketReservation) continue;
      bucket.reserved -= bucketReservation.cost;
      bucket.reservations.delete(reservationId);
    }
    this.#reservations.delete(reservationId);
    return reservation;
  }

  #reservationFailure(
    reservationId: string,
    now: string,
    evidence: ControlPlaneQuotaStoreEvidence,
  ): ControlPlaneQuotaReservationCommitResult & { readonly expired?: boolean } {
    const reservation = this.#reservations.get(reservationId);
    if (!reservation) {
      return Object.freeze({
        committed: false,
        evidence,
        reasonCode: 'CONTROL_PLANE_QUOTA_RESERVATION_UNKNOWN',
      });
    }
    const nowMs = parseIsoTimestamp(now, 'quota.now');
    if (nowMs < reservation.expiresAtMs) {
      return Object.freeze({
        committed: false,
        evidence,
        reasonCode: 'CONTROL_PLANE_QUOTA_RESERVATION_UNKNOWN',
      });
    }
    this.#removeReservation(reservationId);
    this.#recordReconciliation(
      Object.freeze({ reservationId, reason: 'expired_unreconciled', at: now }),
    );
    return Object.freeze({
      committed: false,
      evidence,
      reasonCode: 'CONTROL_PLANE_QUOTA_RESERVATION_EXPIRED',
      expired: true,
    });
  }

  #commitParts(parts: readonly ControlPlaneQuotaReservationPart[]): void {
    for (const part of parts) {
      this.#bucket(part).committed += part.cost;
    }
  }

  consumeAndCommit(input: {
    readonly reservationId: string;
    readonly parts: readonly ControlPlaneQuotaReservationPart[];
    readonly now: string;
    readonly evidence: ControlPlaneQuotaStoreEvidence;
    readonly evidenceRequirement?: ControlPlaneQuotaEvidenceRequirement;
  }): ControlPlaneQuotaReservationCommitResult & {
    readonly rejection?: ControlPlaneQuotaConsumptionRejection;
    readonly staleEvidence?: boolean;
  } {
    assertValidParts(input.parts);
    const nowMs = parseIsoTimestamp(input.now, 'quota.now');
    this.pruneExpiredBuckets(nowMs);
    if (staleEvidence(input.evidence, input.evidenceRequirement)) {
      return Object.freeze({
        committed: false,
        evidence: input.evidence,
        staleEvidence: true,
      });
    }
    const reservation = this.#reservations.get(input.reservationId);
    if (!reservation || nowMs >= reservation.expiresAtMs) {
      return this.#reservationFailure(
        input.reservationId,
        input.now,
        input.evidence,
      );
    }
    this.#assertBucketCapacity([...input.parts, ...reservation.parts]);
    const blocking = this.#firstBlockingPart(input.parts);
    if (blocking) {
      return Object.freeze({
        committed: false,
        evidence: input.evidence,
        rejection: rejectionFor(blocking, this.#usage(blocking)),
      });
    }
    const removed = this.#removeReservation(input.reservationId);
    if (!removed) {
      return Object.freeze({
        committed: false,
        evidence: input.evidence,
        reasonCode: 'CONTROL_PLANE_QUOTA_RESERVATION_UNKNOWN',
      });
    }
    this.#commitParts(input.parts);
    this.#commitParts(removed.parts);
    this.#recordReconciliation(
      Object.freeze({
        reservationId: input.reservationId,
        reason: 'committed_at_sap_network_start',
        at: input.now,
      }),
    );
    return Object.freeze({ committed: true, evidence: input.evidence });
  }

  void(
    reservationId: string,
    now: string,
    reason: ControlPlaneQuotaReservationTerminalReason,
  ): boolean {
    const reservation = this.#reservations.get(reservationId);
    if (!reservation) return false;
    const nowMs = parseIsoTimestamp(now, 'quota.now');
    if (nowMs >= reservation.expiresAtMs) {
      this.#removeReservation(reservationId);
      this.#recordReconciliation(
        Object.freeze({
          reservationId,
          reason: 'expired_unreconciled',
          at: now,
        }),
      );
      return false;
    }
    const removed = this.#removeReservation(reservationId);
    if (!removed) return false;
    this.#recordReconciliation(
      Object.freeze({ reservationId, reason, at: now }),
    );
    return true;
  }

  reconcileExpired(
    now: string,
  ): readonly ControlPlaneQuotaReservationReconciliation[] {
    const nowMs = parseIsoTimestamp(now, 'quota.now');
    const expired = [...this.#reservations.entries()].filter(
      ([, reservation]) => reservation.expiresAtMs <= nowMs,
    );
    const events: ControlPlaneQuotaReservationReconciliation[] = [];
    for (const [reservationId] of expired) {
      if (!this.#removeReservation(reservationId)) continue;
      const event = Object.freeze({
        reservationId,
        reason: 'expired_unreconciled' as const,
        at: now,
      });
      this.#recordReconciliation(event);
      events.push(event);
    }
    return Object.freeze(events);
  }

  reconciliationHistory(): readonly ControlPlaneQuotaReservationReconciliation[] {
    return Object.freeze([...this.#reconciliations]);
  }

  reconciliationEvidenceTruncatedCount(): number {
    return this.#truncatedReconciliations;
  }
}

class AsyncSerializedQueue {
  #tail: Promise<void> = Promise.resolve();

  async run<T>(operation: () => T): Promise<T> {
    const result = this.#tail.then(operation);
    this.#tail = result.then(
      () => undefined,
      () => undefined,
    );
    return await result;
  }
}

abstract class BaseQuotaWindowedStore implements ControlPlaneQuotaWindowedStore {
  protected readonly core = new QuotaStoreCore();
  readonly #queue = new AsyncSerializedQueue();
  #lastTransactionMs = -1;

  abstract readonly evidenceKind: ControlPlaneQuotaWindowedStore['evidenceKind'];
  abstract readonly evidenceClass: ControlPlaneQuotaWindowedStore['evidenceClass'];

  protected evidence(now: string): ControlPlaneQuotaStoreEvidence {
    return Object.freeze({
      storeKind: this.evidenceKind,
      evidenceClass: this.evidenceClass,
      evidenceAt: now,
    });
  }

  #observeMonotoneTime(now: string): number {
    const nowMs = parseIsoTimestamp(now, 'quota.now');
    if (nowMs < this.#lastTransactionMs) {
      throw new ControlPlaneQuotaStoreUnavailableError(
        'Quota accounting clock moved backwards; refusing to reset or reuse window state.',
      );
    }
    this.#lastTransactionMs = Math.max(this.#lastTransactionMs, nowMs);
    return nowMs;
  }

  protected async serialized<T>(operation: () => T): Promise<T> {
    return await this.#queue.run(operation);
  }

  async consumeAtomically(
    parts: readonly ControlPlaneQuotaReservationPart[],
    now: string,
    evidenceRequirement?: ControlPlaneQuotaEvidenceRequirement,
  ): Promise<ControlPlaneQuotaStoreAdmissionResult> {
    return await this.serialized(() =>
      this.core.consume(
        parts,
        this.evidence(now),
        this.#observeMonotoneTime(now),
        evidenceRequirement,
      ),
    );
  }

  async reserveAtomically(input: {
    readonly reservationId: string;
    readonly parts: readonly ControlPlaneQuotaReservationPart[];
    readonly expiresAt: string;
    readonly now: string;
    readonly evidenceRequirement?: ControlPlaneQuotaEvidenceRequirement;
  }): Promise<ControlPlaneQuotaStoreReservationResult> {
    return await this.serialized(() => {
      this.#observeMonotoneTime(input.now);
      return this.core.reserve({
        ...input,
        evidence: this.evidence(input.now),
      });
    });
  }

  async consumeAndCommitReservationAtomically(input: {
    readonly reservationId: string;
    readonly parts: readonly ControlPlaneQuotaReservationPart[];
    readonly now: string;
    readonly evidenceRequirement?: ControlPlaneQuotaEvidenceRequirement;
  }): Promise<
    ControlPlaneQuotaReservationCommitResult & {
      readonly rejection?: ControlPlaneQuotaConsumptionRejection;
      readonly staleEvidence?: boolean;
    }
  > {
    return await this.serialized(() => {
      this.#observeMonotoneTime(input.now);
      return this.core.consumeAndCommit({
        reservationId: input.reservationId,
        parts: input.parts,
        now: input.now,
        evidence: this.evidence(input.now),
        ...(input.evidenceRequirement
          ? { evidenceRequirement: input.evidenceRequirement }
          : {}),
      });
    });
  }

  async voidReservation(
    reservationId: string,
    now: string,
    reason: ControlPlaneQuotaReservationTerminalReason,
  ): Promise<boolean> {
    return await this.serialized(() => {
      this.#observeMonotoneTime(now);
      return this.core.void(reservationId, now, reason);
    });
  }

  async reconcileExpiredReservations(
    now: string,
  ): Promise<readonly ControlPlaneQuotaReservationReconciliation[]> {
    return await this.serialized(() => {
      this.#observeMonotoneTime(now);
      return this.core.reconcileExpired(now);
    });
  }

  reconciliationHistory(): readonly ControlPlaneQuotaReservationReconciliation[] {
    return this.core.reconciliationHistory();
  }

  reconciliationEvidenceTruncatedCount(): number {
    return this.core.reconciliationEvidenceTruncatedCount();
  }
}

/**
 * Exact process-local windowed ledger. It is truthful per-instance accounting;
 * it is not proof of a global distributed ceiling across multiple processes.
 */
export class InMemoryControlPlaneQuotaStore extends BaseQuotaWindowedStore {
  override readonly evidenceKind = 'process-local-exact' as const;
  override readonly evidenceClass = 'local_runtime' as const;
}

export interface MockDistributedQuotaStoreFailureControl {
  failNextTransactions(count: number): void;
  overrideEvidenceAt(evidenceAt: string | undefined): void;
}

/**
 * Serialized async reference store for strict and failure-mode tests. It is a
 * mock/emulator of distributed semantics, not a production distributed service.
 */
export class MockDistributedControlPlaneQuotaStore
  extends BaseQuotaWindowedStore
  implements MockDistributedQuotaStoreFailureControl
{
  override readonly evidenceKind = 'mock-distributed-reference' as const;
  override readonly evidenceClass = 'mock' as const;
  #failuresRemaining = 0;
  #evidenceAtOverride: string | undefined;

  failNextTransactions(count: number): void {
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new RangeError('failure count must be a non-negative safe integer');
    }
    this.#failuresRemaining = count;
  }

  overrideEvidenceAt(evidenceAt: string | undefined): void {
    if (evidenceAt !== undefined) {
      parseIsoTimestamp(evidenceAt, 'mock.evidenceAt');
    }
    this.#evidenceAtOverride = evidenceAt;
  }

  protected override evidence(now: string): ControlPlaneQuotaStoreEvidence {
    return Object.freeze({
      storeKind: this.evidenceKind,
      evidenceClass: this.evidenceClass,
      evidenceAt: this.#evidenceAtOverride ?? now,
    });
  }

  protected override async serialized<T>(operation: () => T): Promise<T> {
    return await super.serialized(() => {
      if (this.#failuresRemaining > 0) {
        this.#failuresRemaining -= 1;
        throw new ControlPlaneQuotaStoreUnavailableError(
          'Mock distributed quota store transaction failure.',
        );
      }
      return operation();
    });
  }
}
