/** Quota audit payload construction from typed quota decisions and immutable snapshots. */

import { CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS } from './audit-contracts';
import type { ControlPlaneAuditCorrelation } from './audit-contracts';
import type { ControlPlaneAuditQuotaAccountingPayload } from './audit-payloads';
import { digestControlPlaneJson } from './canonical';
import { controlPlaneAuditPrincipalDigest } from './audit-runtime-evidence';
import type { ControlPlaneAuthorizationSnapshot } from './runtime-types';
import type {
  ControlPlaneQuotaAdmissionKind,
  ControlPlaneQuotaDecision,
  ControlPlaneQuotaReservationReconciliation,
} from './quota-runtime-types';

function sortedUnique(values: readonly string[]): readonly string[] {
  return Object.freeze(
    [...new Set(values)].sort((left, right) => (left < right ? -1 : 1)),
  );
}

function quotaAction(input: {
  readonly baseAction: ControlPlaneAuditQuotaAccountingPayload['action'];
  readonly decision?: ControlPlaneQuotaDecision;
}): ControlPlaneAuditQuotaAccountingPayload['action'] {
  if (
    input.decision?.reasonCode === 'CONTROL_PLANE_QUOTA_ACCOUNTING_STALE' ||
    input.decision?.reasonCode === 'CONTROL_PLANE_QUOTA_ACCOUNTING_UNAVAILABLE'
  ) {
    return 'strict_failure';
  }
  const approximate = input.decision?.applicability.some(
    (entry) =>
      entry.status === 'enforced' &&
      entry.mode === 'bounded_local_approximation',
  );
  if (input.decision?.decision === 'allow' && approximate) {
    return 'approximate_mode_usage';
  }
  return input.baseAction;
}

export function controlPlaneQuotaAuditCorrelation(input: {
  readonly snapshot: ControlPlaneAuthorizationSnapshot;
  readonly reservationId?: string;
}): ControlPlaneAuditCorrelation {
  return Object.freeze({
    ...(input.snapshot.bundleGeneration
      ? { bundleGeneration: input.snapshot.bundleGeneration }
      : {}),
    ...(input.snapshot.bundleDigest
      ? { bundleDigest: input.snapshot.bundleDigest }
      : {}),
    ...(input.snapshot.policyGenerations
      ? { policyGenerations: input.snapshot.policyGenerations }
      : {}),
    ...(input.reservationId ? { reservationId: input.reservationId } : {}),
    principalDigest: controlPlaneAuditPrincipalDigest({
      deployment: input.snapshot.deployment,
      principal: input.snapshot.principal,
    }),
  });
}

function optionalReservationFields(input: {
  readonly reservationId?: string;
  readonly reservationOutcome?: ControlPlaneAuditQuotaAccountingPayload['reservationOutcome'];
}): {
  readonly reservationId?: string;
  readonly reservationOutcome?: ControlPlaneAuditQuotaAccountingPayload['reservationOutcome'];
} {
  return {
    ...(input.reservationId ? { reservationId: input.reservationId } : {}),
    ...(input.reservationOutcome
      ? { reservationOutcome: input.reservationOutcome }
      : {}),
  };
}

function optionalDecisionFields(decision: ControlPlaneQuotaDecision): {
  readonly dimension?: string;
  readonly profileId?: string;
  readonly cost?: number;
  readonly limit?: number;
  readonly usageBefore?: number;
} {
  return {
    ...(decision.dimension ? { dimension: decision.dimension } : {}),
    ...(decision.profileId ? { profileId: decision.profileId } : {}),
    ...(decision.cost !== undefined ? { cost: decision.cost } : {}),
    ...(decision.limit !== undefined ? { limit: decision.limit } : {}),
    ...(decision.usageBefore !== undefined
      ? { usageBefore: decision.usageBefore }
      : {}),
  };
}

function optionalStoreFields(decision: ControlPlaneQuotaDecision): {
  readonly storeEvidenceKind?: ControlPlaneAuditQuotaAccountingPayload['storeEvidenceKind'];
  readonly storeEvidenceClass?: ControlPlaneAuditQuotaAccountingPayload['storeEvidenceClass'];
} {
  if (!decision.storeEvidence) return {};
  return {
    storeEvidenceKind: decision.storeEvidence.storeKind,
    storeEvidenceClass: decision.storeEvidence.evidenceClass,
  };
}

function optionalModeFields(input: {
  readonly accountingModes: ControlPlaneAuditQuotaAccountingPayload['accountingModes'];
  readonly enforcementEvidence: ControlPlaneAuditQuotaAccountingPayload['enforcementEvidence'];
}): {
  readonly accountingModes?: ControlPlaneAuditQuotaAccountingPayload['accountingModes'];
  readonly enforcementEvidence?: ControlPlaneAuditQuotaAccountingPayload['enforcementEvidence'];
} {
  return {
    ...(input.accountingModes && input.accountingModes.length > 0
      ? { accountingModes: input.accountingModes }
      : {}),
    ...(input.enforcementEvidence && input.enforcementEvidence.length > 0
      ? { enforcementEvidence: input.enforcementEvidence }
      : {}),
  };
}

/** Build minimized typed quota evidence. Invocation evidence and tool input are intentionally absent. */
export function controlPlaneQuotaDecisionAuditPayload(input: {
  readonly baseAction:
    | 'invocation_admission'
    | 'mutation_reservation'
    | 'reservation_commit'
    | 'reservation_void'
    | 'network_start_admission';
  readonly admissionKind: ControlPlaneQuotaAdmissionKind;
  readonly decision: ControlPlaneQuotaDecision;
  readonly reservationId?: string;
  readonly reservationOutcome?: ControlPlaneAuditQuotaAccountingPayload['reservationOutcome'];
}): ControlPlaneAuditQuotaAccountingPayload {
  const applicabilityDigest = digestControlPlaneJson(
    input.decision.applicability,
  );
  const accountingModes = sortedUnique(
    input.decision.applicability.flatMap((entry) =>
      entry.mode === undefined ? [] : [entry.mode],
    ),
  ) as ControlPlaneAuditQuotaAccountingPayload['accountingModes'];
  const enforcementEvidence = sortedUnique(
    input.decision.applicability.flatMap((entry) =>
      entry.enforcementEvidence === undefined
        ? []
        : [entry.enforcementEvidence],
    ),
  ) as ControlPlaneAuditQuotaAccountingPayload['enforcementEvidence'];
  return Object.freeze({
    schemaVersion:
      CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS['quota-accounting'],
    payloadFamily: 'quota-accounting',
    action: quotaAction({
      baseAction: input.baseAction,
      decision: input.decision,
    }),
    evidenceClass:
      input.decision.storeEvidence?.evidenceClass === 'mock'
        ? 'mock'
        : 'local_runtime',
    admissionKind: input.admissionKind,
    decision: input.decision.decision,
    reasonCode: input.decision.reasonCode,
    ...optionalReservationFields(input),
    ...optionalDecisionFields(input.decision),
    ...optionalStoreFields(input.decision),
    ...optionalModeFields({ accountingModes, enforcementEvidence }),
    applicabilityDigest,
  });
}

export function controlPlaneQuotaReconciliationAuditPayload(input: {
  readonly reconciliations: readonly ControlPlaneQuotaReservationReconciliation[];
  readonly storeEvidenceClass?: 'local_runtime' | 'mock';
}): ControlPlaneAuditQuotaAccountingPayload {
  return Object.freeze({
    schemaVersion:
      CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS['quota-accounting'],
    payloadFamily: 'quota-accounting',
    action: 'reservation_reconciliation',
    evidenceClass:
      input.storeEvidenceClass === 'mock' ? 'mock' : 'local_runtime',
    reconciliationCount: input.reconciliations.length,
    reconciliationDigest: digestControlPlaneJson(input.reconciliations),
  });
}
