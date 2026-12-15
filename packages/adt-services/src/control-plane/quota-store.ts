import type {
  ControlPlaneQuotaConsumptionInput,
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
import { isoTimestampAtMs } from './iso-timestamp';
import { parseIsoTimestamp } from './validate-core';

const RECONCILIATION_HISTORY_CAPACITY = 1024;
const WINDOW_BUCKET_CAPACITY = 4096;
const OUTSTANDING_RESERVATION_CAPACITY = 4096;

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
  readonly strictEvidenceMaxStalenessSeconds?: number;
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

function immutableParts(
  parts: readonly ControlPlaneQuotaReservationPart[],
): readonly ControlPlaneQuotaReservationPart[] {
  return Object.freeze(parts.map((part) => Object.freeze({ ...part })));
}

function immutableEvidenceRequirement(
  requirement: ControlPlaneQuotaEvidenceRequirement | undefined,
): ControlPlaneQuotaEvidenceRequirement | undefined {
  return requirement === undefined
    ? undefined
    : Object.freeze({ ...requirement });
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

function reservationEvidenceRequirement(
  reservation: ReservationState,
  nowMs: number,
): ControlPlaneQuotaEvidenceRequirement | undefined {
  const maxStaleness = reservation.strictEvidenceMaxStalenessSeconds;
  if (maxStaleness === undefined) return undefined;
  return Object.freeze({
    notBefore: isoTimestampAtMs(nowMs - maxStaleness * 1000),
    notAfter: isoTimestampAtMs(nowMs),
  });
}

function staleEvidenceForAnyRequirement(
  evidence: ControlPlaneQuotaStoreEvidence,
  requirements: readonly (ControlPlaneQuotaEvidenceRequirement | undefined)[],
): boolean {
  return requirements.some((requirement) =>
    staleEvidence(evidence, requirement),
  );
}

function partsAreCurrentAtTransactionTime(
  parts: readonly ControlPlaneQuotaReservationPart[],
  nowMs: number,
): boolean {
  const nowSeconds = Math.floor(nowMs / 1000);
  return parts.every(
    (part) =>
      part.windowStartSeconds <= nowSeconds &&
      nowSeconds < part.windowStartSeconds + part.windowSeconds,
  );
}

function authorityExpiredAt(
  validBefore: string | undefined,
  nowMs: number,
): boolean {
  return (
    validBefore !== undefined &&
    nowMs >= parseIsoTimestamp(validBefore, 'quota.validBefore')
  );
}

interface CoreConsumeInput {
  readonly parts: readonly ControlPlaneQuotaReservationPart[];
  readonly evidence: ControlPlaneQuotaStoreEvidence;
  readonly nowMs: number;
  readonly evidenceRequirement?: ControlPlaneQuotaEvidenceRequirement;
  readonly validBefore?: string;
}

interface ReservationValidationInput {
  readonly reservationId: string;
  readonly parts: readonly ControlPlaneQuotaReservationPart[];
  readonly expiresAt: string;
  readonly now: string;
  readonly strictEvidenceMaxStalenessSeconds?: number;
  readonly validBefore?: string;
}

type StoreCommitResult = ControlPlaneQuotaReservationCommitResult & {
  readonly rejection?: ControlPlaneQuotaConsumptionRejection;
  readonly staleEvidence?: boolean;
  readonly transactionExpired?: boolean;
  readonly authorityExpired?: boolean;
};

interface ConsumeAndCommitInput {
  readonly reservationId: string;
  readonly parts: readonly ControlPlaneQuotaReservationPart[];
  readonly now: string;
  readonly evidence: ControlPlaneQuotaStoreEvidence;
  readonly evidenceRequirement?: ControlPlaneQuotaEvidenceRequirement;
  readonly validBefore?: string;
}

interface ReserveAtomicallyInput {
  readonly reservationId: string;
  readonly parts: readonly ControlPlaneQuotaReservationPart[];
  readonly expiresAt: string;
  readonly now: string;
  readonly evidenceRequirement?: ControlPlaneQuotaEvidenceRequirement;
  readonly strictEvidenceMaxStalenessSeconds?: number;
  readonly transactionNow?: () => string;
  readonly validBefore?: string;
}

type CoreReservationInput = Parameters<QuotaStoreCore['reserve']>[0];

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

  consume(input: CoreConsumeInput): ControlPlaneQuotaStoreAdmissionResult {
    assertValidParts(input.parts);
    this.pruneExpiredBuckets(input.nowMs);
    if (!partsAreCurrentAtTransactionTime(input.parts, input.nowMs)) {
      return Object.freeze({
        admitted: false,
        evidence: input.evidence,
        transactionExpired: true,
      });
    }
    if (authorityExpiredAt(input.validBefore, input.nowMs)) {
      return Object.freeze({
        admitted: false,
        evidence: input.evidence,
        transactionExpired: true,
        authorityExpired: true,
      });
    }
    if (staleEvidence(input.evidence, input.evidenceRequirement)) {
      return Object.freeze({
        admitted: false,
        evidence: input.evidence,
        staleEvidence: true,
      });
    }
    this.#assertBucketCapacity(input.parts);
    const blocking = this.#firstBlockingPart(input.parts);
    if (blocking) {
      return Object.freeze({
        admitted: false,
        evidence: input.evidence,
        rejection: rejectionFor(blocking, this.#usage(blocking)),
      });
    }
    for (const part of input.parts) {
      this.#bucket(part).committed += part.cost;
    }
    return Object.freeze({ admitted: true, evidence: input.evidence });
  }

  #assertReservationIdentity(input: ReservationValidationInput): void {
    if (input.reservationId.trim() === '') {
      throw reservationError('reservationId must be non-empty');
    }
    if (this.#reservations.has(input.reservationId)) {
      throw reservationError('reservationId must be unique');
    }
  }

  #assertStrictFreshness(input: ReservationValidationInput): void {
    const value = input.strictEvidenceMaxStalenessSeconds;
    if (value === undefined) return;
    if (Number.isFinite(value) && value >= 0) return;
    throw reservationError(
      'strictEvidenceMaxStalenessSeconds must be finite and non-negative',
    );
  }

  validateReservationInput(input: ReservationValidationInput): {
    readonly expiresAtMs: number;
    readonly nowMs: number;
  } {
    this.#assertReservationIdentity(input);
    if (input.parts.length === 0) {
      throw reservationError('parts must not be empty');
    }
    assertValidParts(input.parts);
    if (input.validBefore !== undefined) {
      parseIsoTimestamp(input.validBefore, 'quota.validBefore');
    }
    const expiresAtMs = parseIsoTimestamp(
      input.expiresAt,
      'reservation.expiresAt',
    );
    const nowMs = parseIsoTimestamp(input.now, 'quota.now');
    if (expiresAtMs <= nowMs) {
      throw reservationError('expiresAt must be after now');
    }
    this.#assertStrictFreshness(input);
    return { expiresAtMs, nowMs };
  }

  reserve(input: {
    readonly reservationId: string;
    readonly parts: readonly ControlPlaneQuotaReservationPart[];
    readonly expiresAt: string;
    readonly now: string;
    readonly evidence: ControlPlaneQuotaStoreEvidence;
    readonly evidenceRequirement?: ControlPlaneQuotaEvidenceRequirement;
    readonly strictEvidenceMaxStalenessSeconds?: number;
    readonly validBefore?: string;
  }): ControlPlaneQuotaStoreReservationResult {
    const { expiresAtMs, nowMs } = this.validateReservationInput(input);
    this.pruneExpiredBuckets(nowMs);
    if (authorityExpiredAt(input.validBefore, nowMs)) {
      return Object.freeze({
        reserved: false,
        evidence: input.evidence,
        transactionExpired: true,
        authorityExpired: true,
      });
    }
    if (staleEvidence(input.evidence, input.evidenceRequirement)) {
      return Object.freeze({
        reserved: false,
        evidence: input.evidence,
        staleEvidence: true,
      });
    }
    this.#assertBucketCapacity(input.parts);
    if (this.#reservations.size >= OUTSTANDING_RESERVATION_CAPACITY) {
      throw new ControlPlaneQuotaStoreUnavailableError(
        'Quota outstanding reservation capacity is exhausted; refusing to grow memory without bound.',
      );
    }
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
      Object.freeze({
        parts: input.parts,
        expiresAtMs,
        ...(input.strictEvidenceMaxStalenessSeconds === undefined
          ? {}
          : {
              strictEvidenceMaxStalenessSeconds:
                input.strictEvidenceMaxStalenessSeconds,
            }),
      }),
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

  #commitTemporalDenial(
    input: ConsumeAndCommitInput,
    nowMs: number,
  ): StoreCommitResult | undefined {
    if (!partsAreCurrentAtTransactionTime(input.parts, nowMs)) {
      return Object.freeze({
        committed: false,
        evidence: input.evidence,
        transactionExpired: true,
      });
    }
    if (authorityExpiredAt(input.validBefore, nowMs)) {
      return Object.freeze({
        committed: false,
        evidence: input.evidence,
        transactionExpired: true,
        authorityExpired: true,
      });
    }
    return undefined;
  }

  #commitReservationDenial(
    input: ConsumeAndCommitInput,
    nowMs: number,
  ): StoreCommitResult | undefined {
    const reservation = this.#reservations.get(input.reservationId);
    if (!reservation || nowMs >= reservation.expiresAtMs) {
      return this.#reservationFailure(
        input.reservationId,
        input.now,
        input.evidence,
      );
    }
    return undefined;
  }

  #commitEvidenceDenial(
    input: ConsumeAndCommitInput,
    nowMs: number,
  ): StoreCommitResult | undefined {
    const reservation = this.#reservations.get(input.reservationId);
    if (!reservation) return undefined;
    if (
      !staleEvidenceForAnyRequirement(input.evidence, [
        input.evidenceRequirement,
        reservationEvidenceRequirement(reservation, nowMs),
      ])
    ) {
      return undefined;
    }
    return Object.freeze({
      committed: false,
      evidence: input.evidence,
      staleEvidence: true,
    });
  }

  #commitCapacityDenial(
    input: ConsumeAndCommitInput,
  ): StoreCommitResult | undefined {
    const reservation = this.#reservations.get(input.reservationId);
    this.#assertBucketCapacity([...input.parts, ...(reservation?.parts ?? [])]);
    const blocking = this.#firstBlockingPart(input.parts);
    if (!blocking) return undefined;
    return Object.freeze({
      committed: false,
      evidence: input.evidence,
      rejection: rejectionFor(blocking, this.#usage(blocking)),
    });
  }

  #completeCommit(input: ConsumeAndCommitInput): StoreCommitResult {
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

  consumeAndCommit(input: ConsumeAndCommitInput): StoreCommitResult {
    assertValidParts(input.parts);
    const nowMs = parseIsoTimestamp(input.now, 'quota.now');
    this.pruneExpiredBuckets(nowMs);
    return (
      this.#commitTemporalDenial(input, nowMs) ??
      this.#commitReservationDenial(input, nowMs) ??
      this.#commitEvidenceDenial(input, nowMs) ??
      this.#commitCapacityDenial(input) ??
      this.#completeCommit(input)
    );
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

export abstract class BaseQuotaWindowedStore implements ControlPlaneQuotaWindowedStore {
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

  #evidenceRequirementAtTransactionTime(input: {
    readonly requirement: ControlPlaneQuotaEvidenceRequirement | undefined;
    readonly submittedNow: string;
    readonly effectiveNow: string;
  }): ControlPlaneQuotaEvidenceRequirement | undefined {
    if (!input.requirement) return undefined;
    const shiftMs =
      parseIsoTimestamp(input.effectiveNow, 'quota.transactionNow') -
      parseIsoTimestamp(input.submittedNow, 'quota.now');
    return Object.freeze({
      notBefore: isoTimestampAtMs(
        parseIsoTimestamp(
          input.requirement.notBefore,
          'quota.evidenceRequirement.notBefore',
        ) + shiftMs,
      ),
      notAfter: isoTimestampAtMs(
        parseIsoTimestamp(
          input.requirement.notAfter,
          'quota.evidenceRequirement.notAfter',
        ) + shiftMs,
      ),
    });
  }

  protected async serialized<T>(operation: () => T): Promise<T> {
    return await this.#queue.run(operation);
  }

  async consumeAtomically(
    input: ControlPlaneQuotaConsumptionInput,
  ): Promise<ControlPlaneQuotaStoreAdmissionResult> {
    const parts = immutableParts(input.parts);
    const evidenceRequirement = immutableEvidenceRequirement(
      input.evidenceRequirement,
    );
    assertValidParts(parts);
    if (input.validBefore !== undefined) {
      parseIsoTimestamp(input.validBefore, 'quota.validBefore');
    }
    return await this.serialized(() => {
      const effectiveNow = input.transactionNow?.() ?? input.now;
      const transactionMs = this.#observeMonotoneTime(effectiveNow);
      const transactionNow = isoTimestampAtMs(transactionMs);
      return this.core.consume({
        parts,
        evidence: this.evidence(transactionNow),
        nowMs: transactionMs,
        evidenceRequirement: this.#evidenceRequirementAtTransactionTime({
          requirement: evidenceRequirement,
          submittedNow: input.now,
          effectiveNow: transactionNow,
        }),
        ...(input.validBefore === undefined
          ? {}
          : { validBefore: input.validBefore }),
      });
    });
  }

  #reservationTransactionExpiry(input: {
    readonly reserveInput: ReserveAtomicallyInput;
    readonly transactionMs: number;
    readonly transactionNow: string;
  }): ControlPlaneQuotaStoreReservationResult | undefined {
    const expiredResult = (authorityExpired: boolean) =>
      Object.freeze({
        reserved: false,
        evidence: this.evidence(input.transactionNow),
        transactionExpired: true,
        ...(authorityExpired ? { authorityExpired: true } : {}),
      });
    if (
      !partsAreCurrentAtTransactionTime(
        input.reserveInput.parts,
        input.transactionMs,
      )
    ) {
      return expiredResult(false);
    }
    if (
      parseIsoTimestamp(
        input.reserveInput.expiresAt,
        'reservation.expiresAt',
      ) <= input.transactionMs
    ) {
      return expiredResult(false);
    }
    if (
      authorityExpiredAt(input.reserveInput.validBefore, input.transactionMs)
    ) {
      return expiredResult(true);
    }
    return undefined;
  }

  #coreReservationInput(
    input: ReserveAtomicallyInput,
    transactionNow: string,
  ): CoreReservationInput {
    return {
      reservationId: input.reservationId,
      parts: input.parts,
      expiresAt: input.expiresAt,
      now: transactionNow,
      evidence: this.evidence(transactionNow),
      ...(input.evidenceRequirement
        ? {
            evidenceRequirement: this.#evidenceRequirementAtTransactionTime({
              requirement: input.evidenceRequirement,
              submittedNow: input.now,
              effectiveNow: transactionNow,
            }),
          }
        : {}),
      ...(input.strictEvidenceMaxStalenessSeconds === undefined
        ? {}
        : {
            strictEvidenceMaxStalenessSeconds:
              input.strictEvidenceMaxStalenessSeconds,
          }),
      ...(input.validBefore === undefined
        ? {}
        : { validBefore: input.validBefore }),
    };
  }

  async reserveAtomically(
    input: ReserveAtomicallyInput,
  ): Promise<ControlPlaneQuotaStoreReservationResult> {
    const evidenceRequirement = immutableEvidenceRequirement(
      input.evidenceRequirement,
    );
    const capturedInput: ReserveAtomicallyInput = Object.freeze({
      ...input,
      parts: immutableParts(input.parts),
      ...(evidenceRequirement === undefined ? {} : { evidenceRequirement }),
    });
    this.core.validateReservationInput(capturedInput);
    return await this.serialized(() => {
      const effectiveNow =
        capturedInput.transactionNow?.() ?? capturedInput.now;
      const transactionMs = this.#observeMonotoneTime(effectiveNow);
      const transactionNow = isoTimestampAtMs(transactionMs);
      const expired = this.#reservationTransactionExpiry({
        reserveInput: capturedInput,
        transactionMs,
        transactionNow,
      });
      if (expired) return expired;
      return this.core.reserve(
        this.#coreReservationInput(capturedInput, transactionNow),
      );
    });
  }

  async consumeAndCommitReservationAtomically(input: {
    readonly reservationId: string;
    readonly parts: readonly ControlPlaneQuotaReservationPart[];
    readonly now: string;
    readonly evidenceRequirement?: ControlPlaneQuotaEvidenceRequirement;
    readonly transactionNow?: () => string;
    readonly validBefore?: string;
  }): Promise<
    ControlPlaneQuotaReservationCommitResult & {
      readonly rejection?: ControlPlaneQuotaConsumptionRejection;
      readonly staleEvidence?: boolean;
      readonly transactionExpired?: boolean;
      readonly authorityExpired?: boolean;
    }
  > {
    const parts = immutableParts(input.parts);
    const evidenceRequirement = immutableEvidenceRequirement(
      input.evidenceRequirement,
    );
    assertValidParts(parts);
    if (input.validBefore !== undefined) {
      parseIsoTimestamp(input.validBefore, 'quota.validBefore');
    }
    return await this.serialized(() => {
      const effectiveNow = input.transactionNow?.() ?? input.now;
      const transactionMs = this.#observeMonotoneTime(effectiveNow);
      const transactionNow = isoTimestampAtMs(transactionMs);
      return this.core.consumeAndCommit({
        reservationId: input.reservationId,
        parts,
        now: transactionNow,
        evidence: this.evidence(transactionNow),
        ...(evidenceRequirement
          ? {
              evidenceRequirement: this.#evidenceRequirementAtTransactionTime({
                requirement: evidenceRequirement,
                submittedNow: input.now,
                effectiveNow: transactionNow,
              }),
            }
          : {}),
        ...(input.validBefore === undefined
          ? {}
          : { validBefore: input.validBefore }),
      });
    });
  }

  async voidReservation(input: {
    readonly reservationId: string;
    readonly reason: ControlPlaneQuotaReservationTerminalReason;
    readonly transactionNow: () => string;
  }): Promise<boolean> {
    return await this.serialized(() => {
      const transactionMs = this.#observeMonotoneTime(input.transactionNow());
      return this.core.void(
        input.reservationId,
        isoTimestampAtMs(transactionMs),
        input.reason,
      );
    });
  }

  async reconcileExpiredReservations(input: {
    readonly transactionNow: () => string;
  }): Promise<readonly ControlPlaneQuotaReservationReconciliation[]> {
    return await this.serialized(() => {
      const transactionMs = this.#observeMonotoneTime(input.transactionNow());
      return this.core.reconcileExpired(isoTimestampAtMs(transactionMs));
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
