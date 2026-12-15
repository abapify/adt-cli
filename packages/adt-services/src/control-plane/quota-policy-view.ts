import { controlPlaneAssignmentIsCurrent } from './assignment-current';
import { controlPlaneBundleAuthorityIsCurrent } from './authority';
import type {
  ControlPlaneQuotaAdmissionKind,
  ControlPlaneQuotaApplicabilityEvidence,
  ControlPlaneWindowedAccountingDimension,
} from './quota-runtime-types';
import type { ControlPlaneAuthorizationSnapshot } from './runtime-types';
import type {
  ControlPlaneCeilingDimension,
  ControlPlaneQuotaDimension,
  ControlPlaneQuotaDimensionPolicy,
  ControlPlaneRuntimeSurface,
} from './types';
import { parseIsoTimestamp } from './validate-core';

export type ControlPlanePolicyDimension =
  ControlPlaneQuotaDimension | ControlPlaneCeilingDimension;

export interface ControlPlanePolicyDimensionRecord {
  readonly policyFamily: 'quotaPolicy' | 'serverCeilings';
  readonly dimension: ControlPlanePolicyDimension;
  readonly profileId: string;
  readonly mode?: ControlPlaneQuotaDimensionPolicy['mode'];
  readonly limit?: number;
  readonly windowSeconds?: number;
  readonly localAllocation?: number;
  readonly surfaces: readonly ControlPlaneRuntimeSurface[];
  readonly selected: boolean;
}

export interface ControlPlaneWindowedConstraint {
  readonly policyFamily: 'quotaPolicy' | 'serverCeilings';
  readonly dimension: ControlPlaneWindowedAccountingDimension;
  readonly profileId: string;
  readonly mode?: ControlPlaneQuotaDimensionPolicy['mode'];
  readonly limit: number;
  readonly windowSeconds: number;
  readonly localAllocation?: number;
  readonly principalScoped: boolean;
}

export interface ControlPlaneQuotaPolicyView {
  readonly records: readonly ControlPlanePolicyDimensionRecord[];
  readonly constraints: readonly ControlPlaneWindowedConstraint[];
  readonly applicability: readonly ControlPlaneQuotaApplicabilityEvidence[];
  readonly authorityCurrent: boolean;
}

function ceilingDimensionForAdmissionKind(
  admissionKind: ControlPlaneQuotaAdmissionKind,
): ControlPlaneWindowedAccountingDimension {
  if (admissionKind === 'sap_network_start') return 'sap_request_rate';
  if (admissionKind === 'mutation_dispatch') return 'mutation_admission';
  return 'invocation_dispatch';
}

const WINDOWED_ACCOUNTING_DIMENSIONS = new Set<ControlPlanePolicyDimension>([
  'invocation_dispatch',
  'sap_network_start',
  'mutation_dispatch',
  'sap_request_rate',
  'mutation_admission',
]);

const LEASE_DIMENSIONS = new Set<ControlPlanePolicyDimension>([
  'sap_concurrency',
  'session_concurrency',
]);

const UNSUPPORTED_DIMENSIONS = new Set<ControlPlanePolicyDimension>([
  'control_plane_api_operation',
  'edge_admission_rate',
  'queue_occupancy',
  'queue_wait',
]);

function selectedRefs(
  snapshot: ControlPlaneAuthorizationSnapshot,
  nowMs: number,
  key: 'quotaProfileRefs' | 'serverCeilingProfileRefs',
): ReadonlySet<string> {
  const refs = new Set<string>();
  for (const assignment of snapshot.quotaRoleAssignments) {
    if (!controlPlaneAssignmentIsCurrent(assignment, snapshot, nowMs)) {
      continue;
    }
    const scopedRefs =
      key === 'quotaProfileRefs'
        ? assignment.scope.quotaProfileRefs
        : assignment.scope.serverCeilingProfileRefs;
    for (const ref of scopedRefs ?? []) refs.add(ref);
  }
  return refs;
}

function ceilingRecords(
  snapshot: ControlPlaneAuthorizationSnapshot,
  refs: ReadonlySet<string>,
): ControlPlanePolicyDimensionRecord[] {
  return (snapshot.serverCeilings?.profiles ?? []).flatMap((profile) =>
    profile.ceilings.map((ceiling) =>
      Object.freeze({
        policyFamily: 'serverCeilings' as const,
        dimension: ceiling.dimension,
        profileId: profile.profileId,
        limit: ceiling.limit,
        ...(ceiling.windowSeconds === undefined
          ? {}
          : { windowSeconds: ceiling.windowSeconds }),
        surfaces: ceiling.surfaces,
        selected: refs.has(profile.profileId),
      }),
    ),
  );
}

function quotaRecords(
  snapshot: ControlPlaneAuthorizationSnapshot,
  refs: ReadonlySet<string>,
): ControlPlanePolicyDimensionRecord[] {
  return (snapshot.quotaPolicy?.profiles ?? []).flatMap((profile) =>
    profile.dimensions.map((dimension) =>
      Object.freeze({
        policyFamily: 'quotaPolicy' as const,
        dimension: dimension.dimension,
        profileId: profile.profileId,
        mode: dimension.mode,
        ...(dimension.limit === undefined ? {} : { limit: dimension.limit }),
        ...(dimension.windowSeconds === undefined
          ? {}
          : { windowSeconds: dimension.windowSeconds }),
        ...(dimension.localAllocation === undefined
          ? {}
          : { localAllocation: dimension.localAllocation }),
        surfaces: dimension.surfaces,
        selected: refs.has(profile.profileId),
      }),
    ),
  );
}

function policyDimensionRecords(
  snapshot: ControlPlaneAuthorizationSnapshot,
  nowMs: number,
): readonly ControlPlanePolicyDimensionRecord[] {
  return Object.freeze([
    ...ceilingRecords(
      snapshot,
      selectedRefs(snapshot, nowMs, 'serverCeilingProfileRefs'),
    ),
    ...quotaRecords(
      snapshot,
      selectedRefs(snapshot, nowMs, 'quotaProfileRefs'),
    ),
  ]);
}

export function windowedDimensionRelevantForAdmissionKind(input: {
  readonly policyFamily: 'quotaPolicy' | 'serverCeilings';
  readonly dimension: ControlPlanePolicyDimension;
  readonly admissionKind: ControlPlaneQuotaAdmissionKind;
}): boolean {
  if (input.policyFamily === 'serverCeilings') {
    return (
      input.dimension === ceilingDimensionForAdmissionKind(input.admissionKind)
    );
  }
  return input.dimension === input.admissionKind;
}

export function relevantWindowedDimension(
  record: ControlPlanePolicyDimensionRecord,
  admissionKind: ControlPlaneQuotaAdmissionKind,
): boolean {
  return windowedDimensionRelevantForAdmissionKind({
    policyFamily: record.policyFamily,
    dimension: record.dimension,
    admissionKind,
  });
}

function constraintCandidate(
  record: ControlPlanePolicyDimensionRecord,
  input: {
    readonly admissionKind: ControlPlaneQuotaAdmissionKind;
    readonly runtimeSurface: ControlPlaneRuntimeSurface;
    readonly wiredSurfaces: ReadonlySet<ControlPlaneRuntimeSurface>;
  },
): boolean {
  return (
    record.selected &&
    record.surfaces.includes(input.runtimeSurface) &&
    input.wiredSurfaces.has(input.runtimeSurface) &&
    record.mode !== 'disabled' &&
    relevantWindowedDimension(record, input.admissionKind) &&
    record.limit !== undefined &&
    record.windowSeconds !== undefined
  );
}

function constraintFromRecord(
  record: ControlPlanePolicyDimensionRecord,
): ControlPlaneWindowedConstraint {
  return Object.freeze({
    policyFamily: record.policyFamily,
    dimension: record.dimension as ControlPlaneWindowedAccountingDimension,
    profileId: record.profileId,
    ...(record.mode ? { mode: record.mode } : {}),
    limit: record.limit ?? 0,
    windowSeconds: record.windowSeconds ?? 0,
    ...(record.localAllocation === undefined
      ? {}
      : { localAllocation: record.localAllocation }),
    principalScoped: record.policyFamily === 'quotaPolicy',
  });
}

function dimensionImplementedButNotForAdmission(
  record: ControlPlanePolicyDimensionRecord,
): boolean {
  return (
    LEASE_DIMENSIONS.has(record.dimension) ||
    WINDOWED_ACCOUNTING_DIMENSIONS.has(record.dimension)
  );
}

function inactiveEvidence(entry: {
  readonly record: ControlPlanePolicyDimensionRecord;
  readonly surface: ControlPlaneRuntimeSurface;
  readonly authorityCurrent: boolean;
}): ControlPlaneQuotaApplicabilityEvidence | undefined {
  if (!entry.authorityCurrent) {
    return evidence(entry.record, entry.surface, {
      status: 'unenforced',
      reasonCode: 'CONTROL_PLANE_QUOTA_NO_CURRENT_AUTHORITY',
    });
  }
  if (!entry.record.selected) {
    return evidence(entry.record, entry.surface, {
      status: 'unenforced',
      reasonCode: 'CONTROL_PLANE_QUOTA_POLICY_INACTIVE',
    });
  }
  if (!entry.record.surfaces.includes(entry.surface)) {
    return evidence(entry.record, entry.surface, {
      status: 'not_applicable',
      reasonCode: 'CONTROL_PLANE_QUOTA_SURFACE_NOT_APPLICABLE',
    });
  }
  if (entry.record.mode === 'disabled') {
    return evidence(entry.record, entry.surface, {
      status: 'unenforced',
      reasonCode: 'CONTROL_PLANE_QUOTA_OPERATOR_DISABLED',
    });
  }
  return undefined;
}

function evidence(
  record: ControlPlanePolicyDimensionRecord,
  surface: ControlPlaneRuntimeSurface,
  entry: Omit<
    ControlPlaneQuotaApplicabilityEvidence,
    'policyFamily' | 'dimension' | 'profileId' | 'mode' | 'surface'
  >,
): ControlPlaneQuotaApplicabilityEvidence {
  return Object.freeze({
    policyFamily: record.policyFamily,
    dimension: record.dimension,
    profileId: record.profileId,
    ...(record.mode ? { mode: record.mode } : {}),
    surface,
    ...entry,
  });
}

function dimensionEvidence(input: {
  readonly record: ControlPlanePolicyDimensionRecord;
  readonly surface: ControlPlaneRuntimeSurface;
  readonly admissionKind: ControlPlaneQuotaAdmissionKind;
  readonly wiredSurfaces: ReadonlySet<ControlPlaneRuntimeSurface>;
}): ControlPlaneQuotaApplicabilityEvidence | undefined {
  if (UNSUPPORTED_DIMENSIONS.has(input.record.dimension)) {
    return evidence(input.record, input.surface, {
      status: 'unenforced',
      reasonCode: 'CONTROL_PLANE_QUOTA_DIMENSION_UNSUPPORTED',
    });
  }
  if (!input.wiredSurfaces.has(input.surface)) {
    return evidence(input.record, input.surface, {
      status: 'unenforced',
      reasonCode: 'CONTROL_PLANE_QUOTA_SURFACE_UNWIRED',
    });
  }
  if (relevantWindowedDimension(input.record, input.admissionKind)) {
    return undefined;
  }
  const implemented = dimensionImplementedButNotForAdmission(input.record);
  return evidence(input.record, input.surface, {
    status: implemented ? 'not_applicable' : 'unenforced',
    reasonCode: implemented
      ? 'CONTROL_PLANE_QUOTA_ADMISSION_KIND_NOT_APPLICABLE'
      : 'CONTROL_PLANE_QUOTA_DIMENSION_UNSUPPORTED',
  });
}

function enforcementEvidence(
  approximate: boolean,
  storeEvidenceKind: 'process-local-exact' | 'mock-distributed-reference',
):
  | 'bounded_local_approximation'
  | 'mock_distributed_reference'
  | 'process_local_exact' {
  if (approximate) return 'bounded_local_approximation';
  return storeEvidenceKind === 'mock-distributed-reference'
    ? 'mock_distributed_reference'
    : 'process_local_exact';
}

function aggregateExposure(input: {
  readonly approximate: boolean;
  readonly allocation: number;
  readonly storeEvidenceKind:
    'process-local-exact' | 'mock-distributed-reference';
}): string {
  if (input.approximate) {
    return `bounded local allocation ${input.allocation} per instance; aggregate exposure is approximately N × local allocation and requires explicit reconciliation evidence`;
  }
  if (input.storeEvidenceKind === 'mock-distributed-reference') {
    return 'mock distributed reference evidence only; not production distributed enforcement proof';
  }
  return `process-local exact accounting only; aggregate exposure is approximately N × local limit ${input.allocation} until distributed enforcement exists`;
}

function enforcedEvidence(input: {
  readonly record: ControlPlanePolicyDimensionRecord;
  readonly surface: ControlPlaneRuntimeSurface;
  readonly storeEvidenceKind:
    'process-local-exact' | 'mock-distributed-reference';
}): ControlPlaneQuotaApplicabilityEvidence {
  const approximate = input.record.mode === 'bounded_local_approximation';
  const allocation = input.record.localAllocation ?? input.record.limit ?? 0;
  return evidence(input.record, input.surface, {
    status: 'enforced',
    reasonCode: 'CONTROL_PLANE_QUOTA_ENFORCED',
    enforcementEvidence: enforcementEvidence(
      approximate,
      input.storeEvidenceKind,
    ),
    aggregateExposure: aggregateExposure({
      approximate,
      allocation,
      storeEvidenceKind: input.storeEvidenceKind,
    }),
  });
}

function applicabilityEntry(input: {
  readonly record: ControlPlanePolicyDimensionRecord;
  readonly surface: ControlPlaneRuntimeSurface;
  readonly admissionKind: ControlPlaneQuotaAdmissionKind;
  readonly authorityCurrent: boolean;
  readonly wiredSurfaces: ReadonlySet<ControlPlaneRuntimeSurface>;
  readonly storeEvidenceKind:
    'process-local-exact' | 'mock-distributed-reference';
}): ControlPlaneQuotaApplicabilityEvidence {
  return (
    inactiveEvidence(input) ??
    dimensionEvidence(input) ??
    enforcedEvidence(input)
  );
}

function surfacesForEvidence(
  record: ControlPlanePolicyDimensionRecord,
  runtimeSurface: ControlPlaneRuntimeSurface,
): readonly ControlPlaneRuntimeSurface[] {
  return record.surfaces.includes(runtimeSurface)
    ? record.surfaces
    : [...record.surfaces, runtimeSurface];
}

function applicabilityEvidence(input: {
  readonly records: readonly ControlPlanePolicyDimensionRecord[];
  readonly admissionKind: ControlPlaneQuotaAdmissionKind;
  readonly runtimeSurface: ControlPlaneRuntimeSurface;
  readonly authorityCurrent: boolean;
  readonly wiredSurfaces: readonly ControlPlaneRuntimeSurface[];
  readonly storeEvidenceKind:
    'process-local-exact' | 'mock-distributed-reference';
}): readonly ControlPlaneQuotaApplicabilityEvidence[] {
  const wired = new Set(input.wiredSurfaces);
  return Object.freeze(
    input.records.flatMap((record) =>
      surfacesForEvidence(record, input.runtimeSurface).map((surface) =>
        applicabilityEntry({
          record,
          surface,
          admissionKind: input.admissionKind,
          authorityCurrent: input.authorityCurrent,
          wiredSurfaces: wired,
          storeEvidenceKind: input.storeEvidenceKind,
        }),
      ),
    ),
  );
}

/** Select role-referenced profiles and derive truthful enforcement/applicability evidence. */
export function controlPlaneQuotaPolicyView(input: {
  readonly snapshot: ControlPlaneAuthorizationSnapshot;
  readonly runtimeSurface: ControlPlaneRuntimeSurface;
  readonly admissionKind: ControlPlaneQuotaAdmissionKind;
  readonly wiredSurfaces: readonly ControlPlaneRuntimeSurface[];
  readonly storeEvidenceKind:
    'process-local-exact' | 'mock-distributed-reference';
  readonly now: string;
}): ControlPlaneQuotaPolicyView {
  const nowMs = parseIsoTimestamp(input.now, 'quota.now');
  const records = policyDimensionRecords(input.snapshot, nowMs);
  const authorityCurrent = controlPlaneBundleAuthorityIsCurrent(
    input.snapshot,
    input.now,
  );
  const wired = new Set(input.wiredSurfaces);
  const constraints = authorityCurrent
    ? records
        .filter((record) =>
          constraintCandidate(record, {
            admissionKind: input.admissionKind,
            runtimeSurface: input.runtimeSurface,
            wiredSurfaces: wired,
          }),
        )
        .map(constraintFromRecord)
    : [];
  return Object.freeze({
    records,
    constraints: Object.freeze(constraints),
    applicability: applicabilityEvidence({
      records,
      admissionKind: input.admissionKind,
      runtimeSurface: input.runtimeSurface,
      authorityCurrent,
      wiredSurfaces: input.wiredSurfaces,
      storeEvidenceKind: input.storeEvidenceKind,
    }),
    authorityCurrent,
  });
}
