/** Internal pure accounting helpers shared by the central quota accountant. */

import {
  windowedDimensionRelevantForAdmissionKind,
  type ControlPlaneWindowedConstraint,
} from './quota-policy-view';
import type {
  ControlPlaneQuotaAccountantOptions,
  ControlPlaneQuotaAdmissionInput,
  ControlPlaneQuotaAdmissionKind,
  ControlPlaneQuotaApplicabilityEvidence,
  ControlPlaneQuotaDecision,
} from './quota-runtime-types';
import { isoTimestampAtMs } from './iso-timestamp';
import { parseIsoTimestamp } from './validate-core';
import {
  controlPlaneQuotaAuditCorrelation,
  controlPlaneQuotaDecisionAuditPayload,
} from './audit-quota-evidence';
import {
  captureControlPlaneRuntimeAudit,
  type ControlPlaneAuditCaptureEvidence,
} from './audit-runtime-evidence';

export function constraintRequiresStrictAccounting(
  constraint: ControlPlaneWindowedConstraint,
): boolean {
  return (
    constraint.policyFamily === 'serverCeilings' ||
    constraint.mode === 'strict_governed'
  );
}

export function costIndeterminateApplicability(input: {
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

export function positiveWindowStart(
  nowMs: number,
  windowSeconds: number,
): number {
  return Math.floor(nowMs / 1000 / windowSeconds) * windowSeconds;
}

export function isoAfterSeconds(now: string, seconds: number): string {
  return isoTimestampAtMs(parseIsoTimestamp(now, 'quota.now') + seconds * 1000);
}

export function quotaAuditEvidence(input: {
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
  readonly priorAuditCapture?: readonly ControlPlaneAuditCaptureEvidence[];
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
  const prior = input.priorAuditCapture ?? [];
  if (!capture) {
    if (prior.length === 0) return input.decision;
    return Object.freeze({
      ...input.decision,
      auditCapture: Object.freeze([...prior]),
    });
  }
  return Object.freeze({
    ...input.decision,
    auditCapture: Object.freeze([...prior, capture]),
  });
}
