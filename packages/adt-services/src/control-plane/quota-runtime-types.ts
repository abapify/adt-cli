import type { WriteSafetyOperationInvocation } from '../write-safety/policy-types';
import type { ControlPlaneAuthorizationSnapshot } from './runtime-types';
import type { ControlPlaneAuditCapture } from './audit-producer';
import type { ControlPlaneAuditCaptureEvidence } from './audit-runtime-evidence';
import type {
  ControlPlaneCeilingDimension,
  ControlPlaneDeploymentContext,
  ControlPlaneQuotaDimension,
  ControlPlaneRuntimeSurface,
} from './types';

/** Windowed admission events owned by this phase. */
export const CONTROL_PLANE_QUOTA_ADMISSION_KINDS = Object.freeze([
  'invocation_dispatch',
  'sap_network_start',
  'mutation_dispatch',
] as const);

export type ControlPlaneQuotaAdmissionKind =
  (typeof CONTROL_PLANE_QUOTA_ADMISSION_KINDS)[number];

/** Instantaneous lease dimensions are acquire/release state, never window refunds. */
export const CONTROL_PLANE_QUOTA_LEASE_KINDS = Object.freeze([
  'sap_concurrency',
  'session_concurrency',
] as const);

export type ControlPlaneQuotaLeaseKind =
  (typeof CONTROL_PLANE_QUOTA_LEASE_KINDS)[number];

export type ControlPlaneWindowedCeilingDimension = Extract<
  ControlPlaneCeilingDimension,
  'invocation_dispatch' | 'sap_request_rate' | 'mutation_admission'
>;

export type ControlPlaneWindowedQuotaDimension = Extract<
  ControlPlaneQuotaDimension,
  'invocation_dispatch' | 'sap_network_start' | 'mutation_dispatch'
>;

export type ControlPlaneWindowedAccountingDimension =
  ControlPlaneWindowedCeilingDimension | ControlPlaneWindowedQuotaDimension;

export interface ControlPlaneQuotaInvocationEvidence {
  /** Canonical write-safety invocations derived by the trusted adapter, never raw tool identity claims. */
  readonly invocations: readonly WriteSafetyOperationInvocation[];
}

export interface ControlPlaneQuotaAdmissionInput {
  readonly snapshot: ControlPlaneAuthorizationSnapshot;
  readonly runtimeSurface: ControlPlaneRuntimeSurface;
  readonly invocationEvidence: ControlPlaneQuotaInvocationEvidence;
  /**
   * Existing trusted runtime-issued reservation identity used only when
   * committing/voiding at network start. Reservation creation ignores this
   * field and always generates fresh trusted runtime state; adapters must
   * never forward caller/tool input here.
   */
  readonly reservationId?: string;
  /**
   * Explicit bounded reservation lifetime chosen by trusted runtime/operator
   * configuration; there is no silent infinite hold and tool input must not control it.
   */
  readonly reservationTtlSeconds?: number;
}

export interface ControlPlaneQuotaStoreEvidence {
  readonly storeKind: 'process-local-exact' | 'mock-distributed-reference';
  readonly evidenceClass: 'local_runtime' | 'mock';
  readonly evidenceAt: string;
}

export interface ControlPlaneQuotaEvidenceRequirement {
  /** Earliest acceptable accounting evidence instant, inclusive. */
  readonly notBefore: string;
  /** Latest acceptable accounting evidence instant, inclusive. */
  readonly notAfter: string;
}

export interface ControlPlaneQuotaConsumptionRejection {
  readonly bucketKeyDigest: string;
  readonly dimension: ControlPlaneWindowedAccountingDimension;
  readonly profileId: string;
  readonly limit: number;
  readonly usageBefore: number;
  readonly cost: number;
}

export interface ControlPlaneQuotaStoreAdmissionResult {
  readonly admitted: boolean;
  readonly evidence: ControlPlaneQuotaStoreEvidence;
  readonly rejection?: ControlPlaneQuotaConsumptionRejection;
  /** True when the atomic transaction did not mutate state because evidence freshness failed. */
  readonly staleEvidence?: boolean;
  /** True when the transaction was not executed before its exclusive validity deadline. */
  readonly transactionExpired?: boolean;
  /** True when expiry came from the deterministic authority valid-before boundary rather than fixed-window input. */
  readonly authorityExpired?: boolean;
}

export interface ControlPlaneQuotaReservationPart {
  readonly bucketKeyDigest: string;
  readonly dimension: ControlPlaneWindowedAccountingDimension;
  readonly profileId: string;
  readonly limit: number;
  readonly windowStartSeconds: number;
  readonly windowSeconds: number;
  readonly cost: number;
  /** True when this reserved part must keep strict freshness enforcement at commit even if current role selection has expired. */
  readonly strictAccounting?: boolean;
}

export interface ControlPlaneQuotaStoreReservationResult {
  readonly reserved: boolean;
  readonly evidence: ControlPlaneQuotaStoreEvidence;
  readonly rejection?: ControlPlaneQuotaConsumptionRejection;
  readonly staleEvidence?: boolean;
  /** True when the reservation transaction was not executed before fixed-window, reservation, or authority validity expired. */
  readonly transactionExpired?: boolean;
  /** True when expiry came from the deterministic authority valid-before boundary rather than fixed-window input. */
  readonly authorityExpired?: boolean;
}

export type ControlPlaneQuotaReservationTerminalReason =
  | 'committed_at_sap_network_start'
  | 'voided_before_dispatch'
  | 'voided_after_denial'
  | 'voided_after_cancellation'
  | 'expired_unreconciled';

export interface ControlPlaneQuotaReservationReconciliation {
  readonly reservationId: string;
  readonly reason: ControlPlaneQuotaReservationTerminalReason;
  readonly at: string;
}

export interface ControlPlaneQuotaReservationCommitResult {
  readonly committed: boolean;
  readonly evidence: ControlPlaneQuotaStoreEvidence;
  readonly reasonCode?:
    | 'CONTROL_PLANE_QUOTA_RESERVATION_UNKNOWN'
    | 'CONTROL_PLANE_QUOTA_RESERVATION_EXPIRED';
  readonly staleEvidence?: boolean;
}

export interface ControlPlaneQuotaConsumptionInput {
  readonly parts: readonly ControlPlaneQuotaReservationPart[];
  readonly now: string;
  readonly evidenceRequirement?: ControlPlaneQuotaEvidenceRequirement;
  /** Optional trusted clock evaluated inside the serialized transaction rather than at caller submission time. */
  readonly transactionNow?: () => string;
  /** Exclusive instant before which the transaction must execute, such as deterministic authority expiry. */
  readonly validBefore?: string;
}

export interface ControlPlaneQuotaWindowedStore {
  readonly evidenceKind: ControlPlaneQuotaStoreEvidence['storeKind'];
  readonly evidenceClass: ControlPlaneQuotaStoreEvidence['evidenceClass'];
  consumeAtomically(
    input: ControlPlaneQuotaConsumptionInput,
  ): Promise<ControlPlaneQuotaStoreAdmissionResult>;
  reserveAtomically(input: {
    readonly reservationId: string;
    readonly parts: readonly ControlPlaneQuotaReservationPart[];
    readonly expiresAt: string;
    readonly now: string;
    readonly evidenceRequirement?: ControlPlaneQuotaEvidenceRequirement;
    /** Persisted strict-evidence horizon for the reserved constraints, reapplied at commit time. */
    readonly strictEvidenceMaxStalenessSeconds?: number;
    /** Optional trusted clock evaluated inside the serialized transaction rather than at caller submission time. */
    readonly transactionNow?: () => string;
    /** Exclusive instant before which the reservation transaction must execute, such as deterministic authority expiry. */
    readonly validBefore?: string;
  }): Promise<ControlPlaneQuotaStoreReservationResult>;
  /** Atomically consume SAP-start windows and commit an existing mutation reservation. */
  consumeAndCommitReservationAtomically(input: {
    readonly reservationId: string;
    readonly parts: readonly ControlPlaneQuotaReservationPart[];
    readonly now: string;
    readonly evidenceRequirement?: ControlPlaneQuotaEvidenceRequirement;
    /** Optional trusted clock evaluated inside the serialized transaction rather than at caller submission time. */
    readonly transactionNow?: () => string;
    /** Exclusive instant before which the transaction must execute, such as deterministic authority expiry. */
    readonly validBefore?: string;
  }): Promise<
    ControlPlaneQuotaReservationCommitResult & {
      readonly rejection?: ControlPlaneQuotaConsumptionRejection;
      readonly transactionExpired?: boolean;
      readonly authorityExpired?: boolean;
    }
  >;
  voidReservation(input: {
    readonly reservationId: string;
    readonly reason: ControlPlaneQuotaReservationTerminalReason;
    /** Trusted clock evaluated inside the serialized transaction. */
    readonly transactionNow: () => string;
  }): Promise<boolean>;
  reconcileExpiredReservations(input: {
    /** Trusted clock evaluated inside the serialized transaction. */
    readonly transactionNow: () => string;
  }): Promise<readonly ControlPlaneQuotaReservationReconciliation[]>;
}

export class ControlPlaneQuotaStoreUnavailableError extends Error {
  override readonly name = 'ControlPlaneQuotaStoreUnavailableError';

  constructor(message = 'Quota accounting store is unavailable.') {
    super(message);
  }
}

export type ControlPlaneQuotaApplicabilityStatus =
  'enforced' | 'unenforced' | 'not_applicable';

export interface ControlPlaneQuotaApplicabilityEvidence {
  readonly status: ControlPlaneQuotaApplicabilityStatus;
  readonly policyFamily: 'quotaPolicy' | 'serverCeilings';
  readonly dimension: ControlPlaneQuotaDimension | ControlPlaneCeilingDimension;
  readonly profileId: string;
  readonly surface: ControlPlaneRuntimeSurface;
  readonly mode?:
    'strict_governed' | 'bounded_local_approximation' | 'disabled';
  readonly reasonCode:
    | 'CONTROL_PLANE_QUOTA_ENFORCED'
    | 'CONTROL_PLANE_QUOTA_SURFACE_NOT_APPLICABLE'
    | 'CONTROL_PLANE_QUOTA_SURFACE_UNWIRED'
    | 'CONTROL_PLANE_QUOTA_DIMENSION_UNSUPPORTED'
    | 'CONTROL_PLANE_QUOTA_OPERATOR_DISABLED'
    | 'CONTROL_PLANE_QUOTA_POLICY_INACTIVE'
    | 'CONTROL_PLANE_QUOTA_NO_CURRENT_AUTHORITY'
    | 'CONTROL_PLANE_QUOTA_ADMISSION_KIND_NOT_APPLICABLE'
    | 'CONTROL_PLANE_QUOTA_COST_INDETERMINATE';
  readonly enforcementEvidence?:
    | 'process_local_exact'
    | 'bounded_local_approximation'
    | 'mock_distributed_reference';
  readonly aggregateExposure?: string;
}

export interface ControlPlaneQuotaDecision {
  readonly decision: 'allow' | 'deny';
  readonly reasonCode:
    | 'CONTROL_PLANE_QUOTA_ALLOWED'
    | 'CONTROL_PLANE_QUOTA_EXHAUSTED'
    | 'CONTROL_PLANE_QUOTA_ACCOUNTING_UNAVAILABLE'
    | 'CONTROL_PLANE_QUOTA_ACCOUNTING_STALE'
    | 'CONTROL_PLANE_QUOTA_COST_INDETERMINATE'
    | 'CONTROL_PLANE_QUOTA_NO_CURRENT_AUTHORITY'
    | 'CONTROL_PLANE_QUOTA_RESERVATION_INVALID';
  readonly reason: string;
  readonly dimension?: ControlPlaneWindowedAccountingDimension;
  readonly profileId?: string;
  readonly limit?: number;
  readonly usageBefore?: number;
  readonly cost?: number;
  readonly applicability: readonly ControlPlaneQuotaApplicabilityEvidence[];
  readonly storeEvidence?: ControlPlaneQuotaStoreEvidence;
  /** Best-effort centralized-audit capture evidence when an audit seam is configured. */
  readonly auditCapture?: readonly ControlPlaneAuditCaptureEvidence[];
}

export interface ControlPlaneMutationReservation {
  readonly reservationId: string;
  readonly expiresAt: string;
  readonly applicability: readonly ControlPlaneQuotaApplicabilityEvidence[];
  readonly storeEvidence: ControlPlaneQuotaStoreEvidence;
}

export interface ControlPlaneMutationReservationDecision {
  readonly decision: 'allow' | 'deny';
  readonly reservation?: ControlPlaneMutationReservation;
  readonly quota: ControlPlaneQuotaDecision;
}

export interface ControlPlaneQuotaAccountantOptions {
  readonly store: ControlPlaneQuotaWindowedStore;
  readonly deployment: ControlPlaneDeploymentContext;
  /** Injectable deterministic runtime clock. */
  readonly clock: () => string;
  /** Stable non-secret instance identity used only for explicit local-allocation buckets. */
  readonly runtimeInstanceId: string;
  /** Surfaces actually wired through this adapter instance. */
  readonly wiredSurfaces: readonly ControlPlaneRuntimeSurface[];
  /** Maximum age of strict accounting evidence; zero means the transaction itself must be current. */
  readonly strictAccountingMaxStalenessSeconds?: number;
  readonly defaultMutationReservationTtlSeconds?: number;
  /** Trusted runtime-owned reservation id factory; never fed from invocation/tool input. */
  readonly reservationIdFactory?: () => string;
  /** Optional best-effort centralized-audit capture seam. Capture failure never changes quota admission. */
  readonly auditCapture?: ControlPlaneAuditCapture;
}
