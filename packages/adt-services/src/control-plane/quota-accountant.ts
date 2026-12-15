import { randomUUID } from 'node:crypto';
import { digestControlPlaneJson } from './canonical';
import {
  controlPlaneInvocationsAreMutationRelevant,
  resolveControlPlaneInventoryCost,
  type ControlPlaneQuotaCostResolution,
} from './quota-cost';
import { controlPlaneAccountingPrincipalIdentity } from './quota-principal';
import { controlPlaneBundleAuthorityValidBefore } from './authority';
import {
  controlPlaneQuotaPolicyView,
  windowedDimensionRelevantForAdmissionKind,
  type ControlPlaneQuotaPolicyView,
  type ControlPlaneWindowedConstraint,
} from './quota-policy-view';
import type {
  ControlPlaneMutationReservationDecision,
  ControlPlaneQuotaAccountantOptions,
  ControlPlaneQuotaAdmissionInput,
  ControlPlaneQuotaAdmissionKind,
  ControlPlaneQuotaApplicabilityEvidence,
  ControlPlaneQuotaDecision,
  ControlPlaneQuotaEvidenceRequirement,
  ControlPlaneQuotaReservationPart,
  ControlPlaneQuotaStoreAdmissionResult,
  ControlPlaneQuotaStoreReservationResult,
  ControlPlaneWindowedAccountingDimension,
} from './quota-runtime-types';
import { ControlPlaneQuotaStoreUnavailableError } from './quota-runtime-types';
import { isoTimestampAtMs } from './iso-timestamp';
import { parseIsoTimestamp } from './validate-core';
import {
  controlPlaneQuotaAuditCorrelation,
  controlPlaneQuotaDecisionAuditPayload,
  controlPlaneQuotaReconciliationAuditPayload,
} from './audit-quota-evidence';
import {
  appendAuditCaptureFailure,
  captureControlPlaneRuntimeAudit,
  type ControlPlaneAuditCaptureEvidence,
  type ControlPlaneAuditCaptureHealth,
} from './audit-runtime-evidence';
import { CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS } from './audit-contracts';

export { controlPlaneInvocationsAreMutationRelevant } from './quota-cost';

const DEFAULT_MUTATION_RESERVATION_TTL_SECONDS = 30;

interface AtomicAdmissionResult {
  readonly quota: ControlPlaneQuotaDecision;
  readonly parts: readonly ControlPlaneQuotaReservationPart[];
  readonly expiresAt?: string;
  readonly reservationId?: string;
}

interface PreparedAdmission {
  readonly parts: readonly ControlPlaneQuotaReservationPart[];
  readonly evidenceRequirement?: ControlPlaneQuotaEvidenceRequirement;
  readonly cost: number;
}

type StoreReservationRequest = Parameters<
  ControlPlaneQuotaAccountantOptions['store']['reserveAtomically']
>[0];

type StoreConsumptionRequest = Parameters<
  ControlPlaneQuotaAccountantOptions['store']['consumeAtomically']
>[0];

function constraintRequiresStrictAccounting(
  constraint: ControlPlaneWindowedConstraint,
): boolean {
  return (
    constraint.policyFamily === 'serverCeilings' ||
    constraint.mode === 'strict_governed'
  );
}

function costIndeterminateApplicability(input: {
  readonly applicability: readonly ControlPlaneQuotaApplicabilityEvidence[];
  readonly admissionKind: ControlPlaneQuotaAdmissionKind;
}): readonly ControlPlaneQuotaApplicabilityEvidence[] {
  return Object.freeze(
    input.applicability.map((entry) => {
      const relevant = windowedDimensionRelevantForAdmissionKind({
        policyFamily: entry.policyFamily,
        dimension: entry.dimension,
        admissionKind: input.admissionKind,
      });
      if (!relevant || entry.status !== 'enforced') return entry;
      return Object.freeze({
        status: 'unenforced' as const,
        policyFamily: entry.policyFamily,
        dimension: entry.dimension,
        profileId: entry.profileId,
        surface: entry.surface,
        ...(entry.mode ? { mode: entry.mode } : {}),
        reasonCode: 'CONTROL_PLANE_QUOTA_COST_INDETERMINATE' as const,
        ...(entry.aggregateExposure
          ? { aggregateExposure: entry.aggregateExposure }
          : {}),
      });
    }),
  );
}

function positiveWindowStart(nowMs: number, windowSeconds: number): number {
  return Math.floor(nowMs / 1000 / windowSeconds) * windowSeconds;
}

function isoAfterSeconds(now: string, seconds: number): string {
  return isoTimestampAtMs(parseIsoTimestamp(now, 'quota.now') + seconds * 1000);
}

function quotaAuditEvidence(input: {
  readonly accountantOptions: ControlPlaneQuotaAccountantOptions;
  readonly admission: ControlPlaneQuotaAdmissionInput;
  readonly admissionKind: ControlPlaneQuotaAdmissionKind;
  readonly baseAction:
    | 'invocation_admission'
    | 'mutation_reservation'
    | 'reservation_commit'
    | 'reservation_void'
    | 'network_start_admission';
  readonly decision: ControlPlaneQuotaDecision;
  readonly reservationId?: string;
  readonly reservationOutcome?:
    | 'committed'
    | 'voided'
    | 'not_voided'
    | 'unavailable'
    | 'expired_unreconciled';
}): ControlPlaneQuotaDecision {
  const capture = captureControlPlaneRuntimeAudit({
    capture: input.accountantOptions.auditCapture,
    payload: controlPlaneQuotaDecisionAuditPayload({
      baseAction: input.baseAction,
      admissionKind: input.admissionKind,
      decision: input.decision,
      ...(input.reservationId ? { reservationId: input.reservationId } : {}),
      ...(input.reservationOutcome
        ? { reservationOutcome: input.reservationOutcome }
        : {}),
    }),
    correlation: controlPlaneQuotaAuditCorrelation({
      snapshot: input.admission.snapshot,
      ...(input.reservationId ? { reservationId: input.reservationId } : {}),
    }),
  });
  if (!capture) return input.decision;
  return Object.freeze({ ...input.decision, auditCapture: [capture] });
}

/** Central quota accounting adapter. It is a narrowing layer and never evaluates write-safety authority itself. */
export class ControlPlaneQuotaAccountant {
  readonly #options: ControlPlaneQuotaAccountantOptions;
  #auditCaptureFailures: readonly ControlPlaneAuditCaptureEvidence[] =
    Object.freeze([]);

  constructor(options: ControlPlaneQuotaAccountantOptions) {
    if (options.runtimeInstanceId.trim() === '') {
      throw new Error(
        'runtimeInstanceId must be a non-empty stable non-secret value',
      );
    }
    const maxStaleness = options.strictAccountingMaxStalenessSeconds ?? 0;
    if (!Number.isFinite(maxStaleness) || maxStaleness < 0) {
      throw new RangeError(
        'strictAccountingMaxStalenessSeconds must be finite and non-negative',
      );
    }
    this.#options = Object.freeze({ ...options });
  }

  /** Truthful best-effort audit-capture health for primitive APIs that return only lifecycle values. */
  auditCaptureHealth(): ControlPlaneAuditCaptureHealth {
    if (!this.#options.auditCapture) {
      return Object.freeze({
        status: 'disabled' as const,
        failures: Object.freeze([]),
      });
    }
    return Object.freeze({
      status:
        this.#auditCaptureFailures.length === 0
          ? ('no-capture-failure' as const)
          : ('capture-failed' as const),
      failures: this.#auditCaptureFailures,
    });
  }

  #recordPrimitiveAuditCapture(
    evidence: ControlPlaneAuditCaptureEvidence | undefined,
  ): void {
    this.#auditCaptureFailures = appendAuditCaptureFailure(
      this.#auditCaptureFailures,
      evidence,
    );
  }

  #now(): string {
    return this.#options.clock();
  }

  #policyView(input: {
    readonly admissionKind: ControlPlaneQuotaAdmissionKind;
    readonly admission: ControlPlaneQuotaAdmissionInput;
    readonly now: string;
  }): ControlPlaneQuotaPolicyView {
    return controlPlaneQuotaPolicyView({
      snapshot: input.admission.snapshot,
      runtimeSurface: input.admission.runtimeSurface,
      admissionKind: input.admissionKind,
      wiredSurfaces: this.#options.wiredSurfaces,
      storeEvidenceKind: this.#options.store.evidenceKind,
      now: input.now,
    });
  }

  #bucketKey(input: {
    readonly constraint: ControlPlaneWindowedConstraint;
    readonly admission: ControlPlaneQuotaAdmissionInput;
    readonly windowStartSeconds: number;
  }): string {
    const approximate = input.constraint.mode === 'bounded_local_approximation';
    return digestControlPlaneJson({
      keyVersion: 'control-plane-quota-bucket/v1',
      policyFamily: input.constraint.policyFamily,
      dimension: input.constraint.dimension,
      profileId: input.constraint.profileId,
      scope: input.constraint.principalScoped ? 'principal' : 'deployment',
      principal: input.constraint.principalScoped
        ? controlPlaneAccountingPrincipalIdentity(
            input.admission.snapshot.principal,
          )
        : null,
      deployment: this.#options.deployment,
      runtimeSurface: input.admission.runtimeSurface,
      windowStartSeconds: input.windowStartSeconds,
      windowSeconds: input.constraint.windowSeconds,
      ...(approximate
        ? { runtimeInstanceId: this.#options.runtimeInstanceId }
        : {}),
    });
  }

  #partsFor(input: {
    readonly constraints: readonly ControlPlaneWindowedConstraint[];
    readonly admission: ControlPlaneQuotaAdmissionInput;
    readonly cost: number;
    readonly nowMs: number;
  }): readonly ControlPlaneQuotaReservationPart[] {
    const byKey = new Map<string, ControlPlaneQuotaReservationPart>();
    for (const constraint of input.constraints) {
      const windowStartSeconds = positiveWindowStart(
        input.nowMs,
        constraint.windowSeconds,
      );
      const limit =
        constraint.mode === 'bounded_local_approximation'
          ? constraint.localAllocation
          : constraint.limit;
      if (limit === undefined) {
        throw new Error('bounded local approximation requires localAllocation');
      }
      const bucketKeyDigest = this.#bucketKey({
        constraint,
        admission: input.admission,
        windowStartSeconds,
      });
      byKey.set(
        bucketKeyDigest,
        Object.freeze({
          bucketKeyDigest,
          dimension: constraint.dimension,
          profileId: constraint.profileId,
          limit,
          windowStartSeconds,
          windowSeconds: constraint.windowSeconds,
          cost: input.cost,
          ...(constraintRequiresStrictAccounting(constraint)
            ? { strictAccounting: true as const }
            : {}),
        }),
      );
    }
    return Object.freeze([...byKey.values()]);
  }

  #costFor(
    admission: ControlPlaneQuotaAdmissionInput,
    dimension: ControlPlaneWindowedAccountingDimension,
  ): ControlPlaneQuotaCostResolution {
    const quotaPolicy = admission.snapshot.quotaPolicy;
    if (!quotaPolicy) return { cost: 1 };
    return resolveControlPlaneInventoryCost({
      invocations: admission.invocationEvidence.invocations,
      quotaPolicy,
      dimension,
    });
  }

  #deny(input: {
    readonly reasonCode: ControlPlaneQuotaDecision['reasonCode'];
    readonly reason: string;
    readonly applicability: readonly ControlPlaneQuotaApplicabilityEvidence[];
    readonly rejection?: {
      readonly dimension: ControlPlaneWindowedAccountingDimension;
      readonly profileId: string;
      readonly limit: number;
      readonly usageBefore: number;
      readonly cost: number;
    };
  }): ControlPlaneQuotaDecision {
    return Object.freeze({
      decision: 'deny',
      reasonCode: input.reasonCode,
      reason: input.reason,
      applicability: input.applicability,
      ...(input.rejection
        ? {
            dimension: input.rejection.dimension,
            profileId: input.rejection.profileId,
            limit: input.rejection.limit,
            usageBefore: input.rejection.usageBefore,
            cost: input.rejection.cost,
          }
        : {}),
    });
  }

  #allow(input: {
    readonly reason: string;
    readonly applicability: readonly ControlPlaneQuotaApplicabilityEvidence[];
    readonly storeEvidence?: ControlPlaneQuotaDecision['storeEvidence'];
  }): ControlPlaneQuotaDecision {
    return Object.freeze({
      decision: 'allow',
      reasonCode: 'CONTROL_PLANE_QUOTA_ALLOWED',
      reason: input.reason,
      applicability: input.applicability,
      ...(input.storeEvidence ? { storeEvidence: input.storeEvidence } : {}),
    });
  }

  #hasStrictConstraint(
    constraints: readonly ControlPlaneWindowedConstraint[],
  ): boolean {
    return constraints.some(constraintRequiresStrictAccounting);
  }

  #evidenceRequirement(
    constraints: readonly ControlPlaneWindowedConstraint[],
    now: string,
  ): ControlPlaneQuotaEvidenceRequirement | undefined {
    if (!this.#hasStrictConstraint(constraints)) return undefined;
    const maxStaleness = this.#options.strictAccountingMaxStalenessSeconds ?? 0;
    return Object.freeze({
      notBefore: isoAfterSeconds(now, -maxStaleness),
      notAfter: now,
    });
  }

  #authorityDecision(input: {
    readonly admissionKind: ControlPlaneQuotaAdmissionKind;
    readonly reserve: boolean;
    readonly applicability: readonly ControlPlaneQuotaApplicabilityEvidence[];
  }): ControlPlaneQuotaDecision {
    const deny = input.reserve || input.admissionKind === 'sap_network_start';
    return Object.freeze({
      decision: deny ? ('deny' as const) : ('allow' as const),
      reasonCode: 'CONTROL_PLANE_QUOTA_NO_CURRENT_AUTHORITY' as const,
      reason: deny
        ? 'No current validated control-plane authority exists; mutation or network dispatch fails closed.'
        : 'No current validated control-plane authority exists; central quota is unenforced rather than green evidence.',
      applicability: input.applicability,
    });
  }

  #mutationRelevanceDecision(
    admission: ControlPlaneQuotaAdmissionInput,
    applicability: readonly ControlPlaneQuotaApplicabilityEvidence[],
  ): ControlPlaneQuotaDecision | undefined {
    const mutationRelevant = controlPlaneInvocationsAreMutationRelevant(
      admission.invocationEvidence.invocations,
    );
    if (mutationRelevant === true) return undefined;
    return this.#deny({
      reasonCode: 'CONTROL_PLANE_QUOTA_COST_INDETERMINATE',
      reason:
        mutationRelevant === false
          ? 'Exact inventory evidence proves this invocation is not mutation-relevant; mutation reservation is invalid.'
          : 'Exact inventory evidence cannot prove mutation relevance; mutation reservation fails closed.',
      applicability,
    });
  }

  #preflightDecision(input: {
    readonly admissionKind: ControlPlaneQuotaAdmissionKind;
    readonly admission: ControlPlaneQuotaAdmissionInput;
    readonly reserve: boolean;
    readonly view: ControlPlaneQuotaPolicyView;
  }): ControlPlaneQuotaDecision | undefined {
    if (!input.view.authorityCurrent) {
      return this.#authorityDecision({
        admissionKind: input.admissionKind,
        reserve: input.reserve,
        applicability: input.view.applicability,
      });
    }
    if (input.admissionKind === 'mutation_dispatch') {
      const mutationDecision = this.#mutationRelevanceDecision(
        input.admission,
        input.view.applicability,
      );
      if (mutationDecision) return mutationDecision;
    }
    if (input.view.constraints.length > 0) return undefined;
    return this.#allow({
      reason:
        'No applicable selected windowed control-plane quota constraint exists for this admission.',
      applicability: input.view.applicability,
    });
  }

  #prepareAdmission(input: {
    readonly admissionKind: ControlPlaneQuotaAdmissionKind;
    readonly admission: ControlPlaneQuotaAdmissionInput;
    readonly view: ControlPlaneQuotaPolicyView;
    readonly now: string;
    readonly nowMs: number;
  }): PreparedAdmission | { readonly quota: ControlPlaneQuotaDecision } {
    const costResolution = this.#costFor(
      input.admission,
      input.view.constraints[0].dimension,
    );
    if (costResolution.cost === undefined) {
      return {
        quota: this.#deny({
          reasonCode: 'CONTROL_PLANE_QUOTA_COST_INDETERMINATE',
          reason:
            costResolution.indeterminateReason ??
            'Quota cost cannot be determined exactly.',
          applicability: costIndeterminateApplicability({
            applicability: input.view.applicability,
            admissionKind: input.admissionKind,
          }),
        }),
      };
    }
    return {
      parts: this.#partsFor({
        constraints: input.view.constraints,
        admission: input.admission,
        cost: costResolution.cost,
        nowMs: input.nowMs,
      }),
      evidenceRequirement: this.#evidenceRequirement(
        input.view.constraints,
        input.now,
      ),
      cost: costResolution.cost,
    };
  }

  #consumptionStoreRequest(input: {
    readonly prepared: PreparedAdmission;
    readonly now: string;
    readonly validBefore?: string;
  }): StoreConsumptionRequest {
    return {
      parts: input.prepared.parts,
      now: input.now,
      transactionNow: this.#options.clock,
      ...(input.prepared.evidenceRequirement
        ? { evidenceRequirement: input.prepared.evidenceRequirement }
        : {}),
      ...(input.validBefore === undefined
        ? {}
        : { validBefore: input.validBefore }),
    };
  }

  #consumptionDenial(input: {
    readonly result: ControlPlaneQuotaStoreAdmissionResult;
    readonly view: ControlPlaneQuotaPolicyView;
  }): ControlPlaneQuotaDecision | undefined {
    if (input.result.transactionExpired === true) {
      const authorityExpired = input.result.authorityExpired === true;
      return this.#deny({
        reasonCode: authorityExpired
          ? 'CONTROL_PLANE_QUOTA_NO_CURRENT_AUTHORITY'
          : 'CONTROL_PLANE_QUOTA_ACCOUNTING_STALE',
        reason: authorityExpired
          ? 'Control-plane authority expired before the serialized accounting transaction executed; no allowance was consumed.'
          : 'Caller-computed fixed-window input expired before the serialized accounting transaction executed; no allowance was consumed.',
        applicability: input.view.applicability,
      });
    }
    if (input.result.staleEvidence === true) {
      return this.#deny({
        reasonCode: 'CONTROL_PLANE_QUOTA_ACCOUNTING_STALE',
        reason:
          'Strict governed accounting evidence is outside its permitted freshness window; the atomic transaction did not consume allowance.',
        applicability: input.view.applicability,
      });
    }
    if (input.result.admitted) return undefined;
    return this.#deny({
      reasonCode: 'CONTROL_PLANE_QUOTA_EXHAUSTED',
      reason:
        'An applicable windowed control-plane quota or ceiling is exhausted.',
      applicability: input.view.applicability,
      ...(input.result.rejection ? { rejection: input.result.rejection } : {}),
    });
  }

  async #consumeParts(input: {
    readonly prepared: PreparedAdmission;
    readonly view: ControlPlaneQuotaPolicyView;
    readonly now: string;
    readonly validBefore?: string;
  }): Promise<AtomicAdmissionResult> {
    const result = await this.#options.store.consumeAtomically(
      this.#consumptionStoreRequest(input),
    );
    const denial = this.#consumptionDenial({ result, view: input.view });
    if (denial) return { quota: denial, parts: input.prepared.parts };
    return {
      quota: this.#allow({
        reason:
          'All applicable windowed quota constraints were admitted atomically.',
        applicability: input.view.applicability,
        storeEvidence: result.evidence,
      }),
      parts: input.prepared.parts,
    };
  }

  #newReservationId(): string {
    const reservationId =
      this.#options.reservationIdFactory?.() ?? randomUUID();
    if (reservationId.trim() === '') {
      throw new Error('reservationIdFactory returned an empty id');
    }
    return reservationId;
  }

  #reservationExpiry(input: {
    readonly parts: readonly ControlPlaneQuotaReservationPart[];
    readonly admission: ControlPlaneQuotaAdmissionInput;
    readonly now: string;
  }): string {
    const ttl =
      input.admission.reservationTtlSeconds ??
      this.#options.defaultMutationReservationTtlSeconds ??
      DEFAULT_MUTATION_RESERVATION_TTL_SECONDS;
    if (!Number.isSafeInteger(ttl) || ttl < 1) {
      throw new RangeError(
        'mutation reservation TTL must be a positive safe integer',
      );
    }
    if (input.parts.length === 0) {
      throw new RangeError(
        'a mutation reservation requires at least one windowed accounting part',
      );
    }
    const windowExpiresAtMs = Math.min(
      ...input.parts.map(
        (part) => (part.windowStartSeconds + part.windowSeconds) * 1000,
      ),
    );
    const requestedExpiresAtMs =
      parseIsoTimestamp(input.now, 'quota.now') + ttl * 1000;
    return isoTimestampAtMs(Math.min(requestedExpiresAtMs, windowExpiresAtMs));
  }

  #reservationDeny(input: {
    readonly result: 'stale' | 'exhausted';
    readonly view: ControlPlaneQuotaPolicyView;
    readonly rejection?: {
      readonly dimension: ControlPlaneWindowedAccountingDimension;
      readonly profileId: string;
      readonly limit: number;
      readonly usageBefore: number;
      readonly cost: number;
    };
  }): ControlPlaneQuotaDecision {
    if (input.result === 'stale') {
      return this.#deny({
        reasonCode: 'CONTROL_PLANE_QUOTA_ACCOUNTING_STALE',
        reason:
          'Strict governed accounting evidence is outside its permitted freshness window; no reservation was created.',
        applicability: input.view.applicability,
      });
    }
    return this.#deny({
      reasonCode: 'CONTROL_PLANE_QUOTA_EXHAUSTED',
      reason:
        'An applicable mutation quota or ceiling is exhausted; no partial reservation exists.',
      applicability: input.view.applicability,
      ...(input.rejection ? { rejection: input.rejection } : {}),
    });
  }

  #strictReservationStaleness(
    parts: readonly ControlPlaneQuotaReservationPart[],
  ): number | undefined {
    if (!parts.some((part) => part.strictAccounting)) return undefined;
    return this.#options.strictAccountingMaxStalenessSeconds ?? 0;
  }

  #reservationStoreRequest(input: {
    readonly prepared: PreparedAdmission;
    readonly now: string;
    readonly reservationId: string;
    readonly expiresAt: string;
    readonly validBefore?: string;
  }): StoreReservationRequest {
    const strictMaxStaleness = this.#strictReservationStaleness(
      input.prepared.parts,
    );
    return {
      reservationId: input.reservationId,
      parts: input.prepared.parts,
      expiresAt: input.expiresAt,
      now: input.now,
      transactionNow: this.#options.clock,
      ...(input.validBefore === undefined
        ? {}
        : { validBefore: input.validBefore }),
      ...(input.prepared.evidenceRequirement
        ? { evidenceRequirement: input.prepared.evidenceRequirement }
        : {}),
      ...(strictMaxStaleness === undefined
        ? {}
        : { strictEvidenceMaxStalenessSeconds: strictMaxStaleness }),
    };
  }

  #reservationDenial(input: {
    readonly result: ControlPlaneQuotaStoreReservationResult;
    readonly view: ControlPlaneQuotaPolicyView;
  }): ControlPlaneQuotaDecision | undefined {
    if (input.result.transactionExpired === true) {
      const authorityExpired = input.result.authorityExpired === true;
      return this.#deny({
        reasonCode: authorityExpired
          ? 'CONTROL_PLANE_QUOTA_NO_CURRENT_AUTHORITY'
          : 'CONTROL_PLANE_QUOTA_ACCOUNTING_STALE',
        reason: authorityExpired
          ? 'Control-plane authority expired before the serialized reservation transaction executed; no reservation was created.'
          : 'Caller-computed fixed-window reservation input expired before the serialized reservation transaction executed; no reservation was created.',
        applicability: input.view.applicability,
      });
    }
    if (input.result.staleEvidence === true || !input.result.reserved) {
      return this.#reservationDeny({
        result: input.result.staleEvidence === true ? 'stale' : 'exhausted',
        view: input.view,
        ...(input.result.rejection
          ? { rejection: input.result.rejection }
          : {}),
      });
    }
    return undefined;
  }

  async #reserveParts(input: {
    readonly prepared: PreparedAdmission;
    readonly admission: ControlPlaneQuotaAdmissionInput;
    readonly view: ControlPlaneQuotaPolicyView;
    readonly now: string;
  }): Promise<AtomicAdmissionResult> {
    const reservationId = this.#newReservationId();
    const expiresAt = this.#reservationExpiry({
      parts: input.prepared.parts,
      admission: input.admission,
      now: input.now,
    });
    const validBefore = controlPlaneBundleAuthorityValidBefore(
      input.admission.snapshot,
    );
    const result = await this.#options.store.reserveAtomically(
      this.#reservationStoreRequest({
        prepared: input.prepared,
        now: input.now,
        reservationId,
        expiresAt,
        ...(validBefore === undefined ? {} : { validBefore }),
      }),
    );
    const denial = this.#reservationDenial({ result, view: input.view });
    if (denial) {
      return {
        quota: denial,
        parts: input.prepared.parts,
        expiresAt,
        reservationId,
      };
    }
    return {
      quota: this.#allow({
        reason:
          'All applicable mutation quota constraints were reserved atomically.',
        applicability: input.view.applicability,
        storeEvidence: result.evidence,
      }),
      parts: input.prepared.parts,
      expiresAt,
      reservationId,
    };
  }

  #storeUnavailableResult(input: {
    readonly error: unknown;
    readonly view: ControlPlaneQuotaPolicyView;
    readonly parts: readonly ControlPlaneQuotaReservationPart[];
  }): AtomicAdmissionResult {
    if (!(input.error instanceof ControlPlaneQuotaStoreUnavailableError)) {
      throw input.error;
    }
    return {
      quota: this.#deny({
        reasonCode: 'CONTROL_PLANE_QUOTA_ACCOUNTING_UNAVAILABLE',
        reason:
          'Quota accounting cannot be determined; strict v1 admission fails closed rather than treating unknown usage as zero.',
        applicability: input.view.applicability,
      }),
      parts: input.parts,
    };
  }

  async #admitOrReserve(input: {
    readonly admissionKind: ControlPlaneQuotaAdmissionKind;
    readonly admission: ControlPlaneQuotaAdmissionInput;
    readonly reserve: boolean;
    readonly validBefore?: string;
  }): Promise<AtomicAdmissionResult> {
    const now = this.#now();
    const nowMs = parseIsoTimestamp(now, 'quota.now');
    const view = this.#policyView({
      admissionKind: input.admissionKind,
      admission: input.admission,
      now,
    });
    const preflight = this.#preflightDecision({
      admissionKind: input.admissionKind,
      admission: input.admission,
      reserve: input.reserve,
      view,
    });
    if (preflight) return { quota: preflight, parts: [] };
    const prepared = this.#prepareAdmission({
      admissionKind: input.admissionKind,
      admission: input.admission,
      view,
      now,
      nowMs,
    });
    if ('quota' in prepared) return { quota: prepared.quota, parts: [] };
    try {
      return input.reserve
        ? await this.#reserveParts({
            prepared,
            admission: input.admission,
            view,
            now,
          })
        : await this.#consumeParts({
            prepared,
            view,
            now,
            ...(input.validBefore === undefined
              ? {}
              : { validBefore: input.validBefore }),
          });
    } catch (error) {
      return this.#storeUnavailableResult({
        error,
        view,
        parts: prepared.parts,
      });
    }
  }

  /** Admit exactly one cross-surface invocation dispatch. Ordinary client retries call this again. */
  async admitInvocationDispatch(
    input: ControlPlaneQuotaAdmissionInput,
  ): Promise<ControlPlaneQuotaDecision> {
    const quota = (
      await this.#admitOrReserve({
        admissionKind: 'invocation_dispatch',
        admission: input,
        reserve: false,
        validBefore: controlPlaneBundleAuthorityValidBefore(input.snapshot),
      })
    ).quota;
    return quotaAuditEvidence({
      accountantOptions: this.#options,
      admission: input,
      admissionKind: 'invocation_dispatch',
      baseAction: 'invocation_admission',
      decision: quota,
    });
  }

  /** Reserve mutation allowance only after write-safety and exact role authority establish a mutation boundary. */
  async reserveMutationDispatch(
    input: ControlPlaneQuotaAdmissionInput,
  ): Promise<ControlPlaneMutationReservationDecision> {
    const result = await this.#admitOrReserve({
      admissionKind: 'mutation_dispatch',
      admission: input,
      reserve: true,
    });
    const complete =
      result.quota.decision === 'allow' &&
      result.reservationId !== undefined &&
      result.expiresAt !== undefined &&
      result.quota.storeEvidence !== undefined;
    if (result.quota.decision === 'deny') {
      return Object.freeze({
        decision: 'deny',
        quota: quotaAuditEvidence({
          accountantOptions: this.#options,
          admission: input,
          admissionKind: 'mutation_dispatch',
          baseAction: 'mutation_reservation',
          decision: result.quota,
          ...(result.reservationId
            ? { reservationId: result.reservationId }
            : {}),
        }),
      });
    }
    if (!complete) {
      // No applicable mutation window means there is nothing to reserve; this
      // is explicit unenforced evidence, not a silent denial of an otherwise
      // authorized mutation.
      return Object.freeze({
        decision: 'allow',
        quota: quotaAuditEvidence({
          accountantOptions: this.#options,
          admission: input,
          admissionKind: 'mutation_dispatch',
          baseAction: 'mutation_reservation',
          decision: result.quota,
        }),
      });
    }
    const quota = quotaAuditEvidence({
      accountantOptions: this.#options,
      admission: input,
      admissionKind: 'mutation_dispatch',
      baseAction: 'mutation_reservation',
      decision: result.quota,
      reservationId: result.reservationId,
    });
    return Object.freeze({
      decision: 'allow',
      reservation: Object.freeze({
        reservationId: result.reservationId ?? '',
        expiresAt: result.expiresAt ?? '',
        applicability: result.quota.applicability,
        storeEvidence: result.quota.storeEvidence,
      }),
      quota,
    });
  }

  async #voidAndDeny(input: {
    readonly reservationId: string;
    readonly decision: {
      readonly reasonCode: ControlPlaneQuotaDecision['reasonCode'];
      readonly reason: string;
      readonly applicability: readonly ControlPlaneQuotaApplicabilityEvidence[];
      readonly rejection?: {
        readonly dimension: ControlPlaneWindowedAccountingDimension;
        readonly profileId: string;
        readonly limit: number;
        readonly usageBefore: number;
        readonly cost: number;
      };
    };
  }): Promise<ControlPlaneQuotaDecision> {
    let cleanup: 'voided' | 'not_voided' | 'unavailable';
    try {
      cleanup = (await this.voidMutationReservation(
        input.reservationId,
        'voided_after_denial',
      ))
        ? 'voided'
        : 'not_voided';
    } catch (error) {
      if (!(error instanceof ControlPlaneQuotaStoreUnavailableError)) {
        throw error;
      }
      cleanup = 'unavailable';
    }
    const cleanupReason =
      cleanup === 'voided'
        ? 'The reservation was voided.'
        : cleanup === 'not_voided'
          ? 'The reservation was not voided because it was already unknown or expired; reconciliation evidence remains the source of truth.'
          : 'Reservation cleanup could not be confirmed because quota accounting is unavailable; the primary denial stands and cleanup remains pending.';
    return this.#deny({
      ...input.decision,
      reason: `${input.decision.reason} ${cleanupReason}`,
    });
  }

  async #submitNetworkCommit(input: {
    readonly reservationId: string;
    readonly parts: readonly ControlPlaneQuotaReservationPart[];
    readonly now: string;
    readonly evidenceRequirement?: ControlPlaneQuotaEvidenceRequirement;
    readonly validBefore?: string;
  }) {
    return await this.#options.store.consumeAndCommitReservationAtomically({
      reservationId: input.reservationId,
      parts: input.parts,
      now: input.now,
      transactionNow: this.#options.clock,
      ...(input.evidenceRequirement
        ? { evidenceRequirement: input.evidenceRequirement }
        : {}),
      ...(input.validBefore === undefined
        ? {}
        : { validBefore: input.validBefore }),
    });
  }

  async #networkCommitFailure(input: {
    readonly result: {
      readonly committed: boolean;
      readonly staleEvidence?: boolean;
      readonly transactionExpired?: boolean;
      readonly authorityExpired?: boolean;
      readonly rejection?: {
        readonly dimension: ControlPlaneWindowedAccountingDimension;
        readonly profileId: string;
        readonly limit: number;
        readonly usageBefore: number;
        readonly cost: number;
      };
    };
    readonly reservationId: string;
    readonly view: ControlPlaneQuotaPolicyView;
  }): Promise<ControlPlaneQuotaDecision | undefined> {
    if (input.result.transactionExpired === true) {
      const authorityExpired = input.result.authorityExpired === true;
      return await this.#voidAndDeny({
        reservationId: input.reservationId,
        decision: {
          reasonCode: authorityExpired
            ? 'CONTROL_PLANE_QUOTA_NO_CURRENT_AUTHORITY'
            : 'CONTROL_PLANE_QUOTA_ACCOUNTING_STALE',
          reason: authorityExpired
            ? 'Control-plane authority expired before the serialized network-start transaction executed; neither SAP-start allowance nor the reservation was committed.'
            : 'Caller-computed fixed-window network-start input expired before the serialized transaction executed; neither SAP-start allowance nor the reservation was committed.',
          applicability: input.view.applicability,
        },
      });
    }
    if (input.result.staleEvidence === true) {
      return await this.#voidAndDeny({
        reservationId: input.reservationId,
        decision: {
          reasonCode: 'CONTROL_PLANE_QUOTA_ACCOUNTING_STALE',
          reason:
            'Strict SAP-start accounting evidence is stale; neither SAP-start allowance nor the reservation was committed.',
          applicability: input.view.applicability,
        },
      });
    }
    if (input.result.committed) return undefined;
    return await this.#voidAndDeny({
      reservationId: input.reservationId,
      decision: {
        reasonCode: input.result.rejection
          ? 'CONTROL_PLANE_QUOTA_EXHAUSTED'
          : 'CONTROL_PLANE_QUOTA_RESERVATION_INVALID',
        reason: input.result.rejection
          ? 'SAP network-start quota is exhausted; the mutation reservation was voided before dispatch.'
          : 'Mutation reservation is unknown or expired; network dispatch is denied.',
        applicability: input.view.applicability,
        ...(input.result.rejection
          ? { rejection: input.result.rejection }
          : {}),
      },
    });
  }

  #commitEvidenceRequirement(input: {
    readonly admission: ControlPlaneQuotaAdmissionInput;
    readonly view: ControlPlaneQuotaPolicyView;
    readonly now: string;
  }): ControlPlaneQuotaEvidenceRequirement | undefined {
    // Strict mutation requirements are persisted with the reservation itself
    // and reapplied by the store at commit time, even if role-selection
    // freshness expired after reservation. This caller-facing requirement only
    // covers the SAP-start constraints selected for the current network start.
    return this.#evidenceRequirement(input.view.constraints, input.now);
  }

  #networkCostResolution(input: {
    readonly admission: ControlPlaneQuotaAdmissionInput;
    readonly view: ControlPlaneQuotaPolicyView;
  }): ControlPlaneQuotaCostResolution {
    if (input.view.constraints.length === 0) return { cost: 1 };
    return this.#costFor(input.admission, input.view.constraints[0].dimension);
  }

  #indeterminateNetworkCost(input: {
    readonly reservationId: string;
    readonly view: ControlPlaneQuotaPolicyView;
    readonly costResolution: ControlPlaneQuotaCostResolution;
  }): Promise<ControlPlaneQuotaDecision> {
    return this.#voidAndDeny({
      reservationId: input.reservationId,
      decision: {
        reasonCode: 'CONTROL_PLANE_QUOTA_COST_INDETERMINATE',
        reason:
          input.costResolution.indeterminateReason ??
          'SAP network-start quota cost cannot be determined exactly.',
        applicability: costIndeterminateApplicability({
          applicability: input.view.applicability,
          admissionKind: 'sap_network_start',
        }),
      },
    });
  }

  async #commitReservedNetworkStart(input: {
    readonly admission: ControlPlaneQuotaAdmissionInput;
    readonly reservationId: string;
    readonly view: ControlPlaneQuotaPolicyView;
    readonly now: string;
    readonly nowMs: number;
  }): Promise<ControlPlaneQuotaDecision> {
    const costResolution = this.#networkCostResolution({
      admission: input.admission,
      view: input.view,
    });
    if (costResolution.cost === undefined) {
      return await this.#indeterminateNetworkCost({
        reservationId: input.reservationId,
        view: input.view,
        costResolution,
      });
    }
    const parts = this.#partsFor({
      constraints: input.view.constraints,
      admission: input.admission,
      cost: costResolution.cost,
      nowMs: input.nowMs,
    });
    try {
      const result = await this.#submitNetworkCommit({
        reservationId: input.reservationId,
        parts,
        now: input.now,
        evidenceRequirement: this.#commitEvidenceRequirement({
          admission: input.admission,
          view: input.view,
          now: input.now,
        }),
        validBefore: controlPlaneBundleAuthorityValidBefore(
          input.admission.snapshot,
        ),
      });
      const failure = await this.#networkCommitFailure({
        result,
        reservationId: input.reservationId,
        view: input.view,
      });
      if (failure) return failure;
      return this.#allow({
        reason:
          'SAP network-start quota consumed atomically and mutation reservation committed at actual network-start evidence.',
        applicability: input.view.applicability,
        storeEvidence: result.evidence,
      });
    } catch (error) {
      if (!(error instanceof ControlPlaneQuotaStoreUnavailableError)) {
        throw error;
      }
      return await this.#voidAndDeny({
        reservationId: input.reservationId,
        decision: {
          reasonCode: 'CONTROL_PLANE_QUOTA_ACCOUNTING_UNAVAILABLE',
          reason:
            'SAP-start accounting cannot be determined; network dispatch is denied fail-closed.',
          applicability: input.view.applicability,
        },
      });
    }
  }

  async #denyNetworkStartWithoutAuthority(
    input: ControlPlaneQuotaAdmissionInput,
    view: ControlPlaneQuotaPolicyView,
  ): Promise<ControlPlaneQuotaDecision> {
    if (input.reservationId) {
      const quota = await this.#voidAndDeny({
        reservationId: input.reservationId,
        decision: {
          reasonCode: 'CONTROL_PLANE_QUOTA_NO_CURRENT_AUTHORITY',
          reason:
            'Control-plane authority expired before SAP network start; network dispatch is denied.',
          applicability: view.applicability,
        },
      });
      return quotaAuditEvidence({
        accountantOptions: this.#options,
        admission: input,
        admissionKind: 'sap_network_start',
        baseAction: 'network_start_admission',
        decision: quota,
        reservationId: input.reservationId,
      });
    }
    return quotaAuditEvidence({
      accountantOptions: this.#options,
      admission: input,
      admissionKind: 'sap_network_start',
      baseAction: 'network_start_admission',
      decision: this.#deny({
        reasonCode: 'CONTROL_PLANE_QUOTA_NO_CURRENT_AUTHORITY',
        reason:
          'No current validated control-plane authority exists; network dispatch is denied and central SAP-start quota is unenforced rather than green evidence.',
        applicability: view.applicability,
      }),
    });
  }

  async #admitUnreservedNetworkStart(
    input: ControlPlaneQuotaAdmissionInput,
  ): Promise<ControlPlaneQuotaDecision> {
    const quota = (
      await this.#admitOrReserve({
        admissionKind: 'sap_network_start',
        admission: input,
        reserve: false,
        validBefore: controlPlaneBundleAuthorityValidBefore(input.snapshot),
      })
    ).quota;
    return quotaAuditEvidence({
      accountantOptions: this.#options,
      admission: input,
      admissionKind: 'sap_network_start',
      baseAction: 'network_start_admission',
      decision: quota,
    });
  }

  async #admitReservedNetworkStart(input: {
    readonly admission: ControlPlaneQuotaAdmissionInput;
    readonly view: ControlPlaneQuotaPolicyView;
    readonly now: string;
    readonly nowMs: number;
  }): Promise<ControlPlaneQuotaDecision> {
    const reservationId = input.admission.reservationId;
    if (!reservationId) {
      throw new Error(
        'reserved network-start admission requires reservationId',
      );
    }
    const quota = await this.#commitReservedNetworkStart({
      admission: input.admission,
      reservationId,
      view: input.view,
      now: input.now,
      nowMs: input.nowMs,
    });
    return quotaAuditEvidence({
      accountantOptions: this.#options,
      admission: input.admission,
      admissionKind: 'sap_network_start',
      baseAction:
        quota.decision === 'allow'
          ? 'reservation_commit'
          : 'network_start_admission',
      decision: quota,
      reservationId,
      ...(quota.decision === 'allow'
        ? { reservationOutcome: 'committed' as const }
        : {}),
    });
  }

  /**
   * Admit one actual SAP network start. When a mutation reservation is supplied,
   * SAP-start consumption and reservation commit are one atomic store transaction.
   */
  async admitSapNetworkStart(
    input: ControlPlaneQuotaAdmissionInput,
  ): Promise<ControlPlaneQuotaDecision> {
    const now = this.#now();
    const nowMs = parseIsoTimestamp(now, 'quota.now');
    const view = this.#policyView({
      admissionKind: 'sap_network_start',
      admission: input,
      now,
    });
    if (!view.authorityCurrent) {
      return await this.#denyNetworkStartWithoutAuthority(input, view);
    }
    if (!input.reservationId) {
      return await this.#admitUnreservedNetworkStart(input);
    }
    return await this.#admitReservedNetworkStart({
      admission: input,
      view,
      now,
      nowMs,
    });
  }

  /**
   * Read-only post-admission authority boundary check used immediately before
   * caller-owned network work. A denial here means the already-admitted atomic
   * accounting was conservative exposure evidence, not proof that network work
   * started; rollback is intentionally not fabricated after commit.
   */
  async revalidateSapNetworkStartAuthority(
    input: ControlPlaneQuotaAdmissionInput,
  ): Promise<ControlPlaneQuotaDecision> {
    const now = this.#now();
    const view = this.#policyView({
      admissionKind: 'sap_network_start',
      admission: input,
      now,
    });
    if (!view.authorityCurrent) {
      return quotaAuditEvidence({
        accountantOptions: this.#options,
        admission: input,
        admissionKind: 'sap_network_start',
        baseAction: 'network_start_admission',
        decision: this.#deny({
          reasonCode: 'CONTROL_PLANE_QUOTA_NO_CURRENT_AUTHORITY',
          reason:
            'Control-plane authority expired after admission but before the network-start callback. Network dispatch is denied; any already committed accounting is conservative exposure evidence, not green network-start evidence.',
          applicability: view.applicability,
        }),
        ...(input.reservationId ? { reservationId: input.reservationId } : {}),
      });
    }
    return quotaAuditEvidence({
      accountantOptions: this.#options,
      admission: input,
      admissionKind: 'sap_network_start',
      baseAction: 'network_start_admission',
      decision: this.#allow({
        reason:
          'Control-plane authority remained current at the immediate pre-network boundary.',
        applicability: view.applicability,
      }),
      ...(input.reservationId ? { reservationId: input.reservationId } : {}),
    });
  }

  /** Void an uncommitted reservation after denial, cancellation, or completion without SAP network-start evidence. */
  async voidMutationReservation(
    reservationId: string,
    reason:
      | 'voided_before_dispatch'
      | 'voided_after_denial'
      | 'voided_after_cancellation',
  ): Promise<boolean> {
    const voided = await this.#options.store.voidReservation({
      reservationId,
      reason,
      transactionNow: this.#options.clock,
    });
    this.#recordPrimitiveAuditCapture(
      captureControlPlaneRuntimeAudit({
        capture: this.#options.auditCapture,
        payload: Object.freeze({
          schemaVersion:
            CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS['quota-accounting'],
          payloadFamily: 'quota-accounting' as const,
          action: 'reservation_void' as const,
          evidenceClass:
            this.#options.store.evidenceClass === 'mock'
              ? ('mock' as const)
              : ('local_runtime' as const),
          admissionKind: 'mutation_dispatch' as const,
          reservationId,
          reservationOutcome: voided
            ? ('voided' as const)
            : ('not_voided' as const),
        }),
        correlation: { reservationId },
      }),
    );
    return voided;
  }

  async reconcileExpiredReservations() {
    const reconciliations =
      await this.#options.store.reconcileExpiredReservations({
        transactionNow: this.#options.clock,
      });
    this.#recordPrimitiveAuditCapture(
      captureControlPlaneRuntimeAudit({
        capture: this.#options.auditCapture,
        payload: controlPlaneQuotaReconciliationAuditPayload({
          reconciliations,
          storeEvidenceClass: this.#options.store.evidenceClass,
        }),
      }),
    );
    return reconciliations;
  }
}
