import { deriveInputEffects } from '../write-safety/policy-input-effects';
import { findExactInventoryMatches } from '../write-safety/policy-inventory';
import { matchesWriteSafetyPackagePattern } from '../write-safety/policy-validation';
import type { WriteSafetyRiskClass } from '../write-safety/types';
import { isSafeBaselineFloorOperation } from './bundle-metadata';
import { normalizeSapIdentifier } from './payload-shared';
import type {
  ControlPlaneAuthorizationSnapshot,
  ControlPlaneAuthorityDecision,
  ControlPlaneOperationEvaluationContext,
} from './runtime-types';
import type {
  ControlPlaneExactOperationRef,
  ControlPlaneRoleAssignment,
  ControlPlaneRoleScope,
} from './types';
import { parseIsoTimestamp } from './validate-core';

/** Bounded denial raised immediately before a correlated mutation is dispatched. */
export class ControlPlaneEffectiveAuthorityDenialError extends Error {
  override readonly name = 'ControlPlaneEffectiveAuthorityDenialError';

  constructor(
    readonly operation: string,
    readonly reasonCode: string,
  ) {
    super(
      `Control-plane authority denied operation '${operation}' before mutation dispatch (${reasonCode}).`,
    );
  }
}

type PositiveConstraintAssessment =
  'unrestricted' | 'missing-context' | 'matched' | 'unmatched';

interface ScopeAssessment {
  readonly explicitlyDenied: boolean;
  readonly positive: boolean;
  readonly missingPositiveContext: boolean;
}

function exactOperationRefForInvocation(
  invocation: ControlPlaneOperationEvaluationContext['invocation'],
): ControlPlaneExactOperationRef {
  return {
    surface: invocation.surface,
    operation: invocation.operation,
    ...(invocation.action === undefined ? {} : { action: invocation.action }),
  };
}

function operationRefMatches(
  reference: ControlPlaneExactOperationRef,
  invocation: ControlPlaneOperationEvaluationContext['invocation'],
): boolean {
  return (
    reference.surface === invocation.surface &&
    reference.operation === invocation.operation &&
    reference.action === invocation.action
  );
}

function exactNormalizedMatches(
  candidates: readonly string[],
  value: string | undefined,
): boolean {
  if (value === undefined || value.trim() === '') return false;
  const normalized = normalizeSapIdentifier(value);
  return candidates.some(
    (candidate) => normalizeSapIdentifier(candidate) === normalized,
  );
}

function packageMatches(
  candidates: readonly string[],
  value: string | undefined,
): boolean {
  if (value === undefined || value.trim() === '') return false;
  return candidates.some((candidate) =>
    matchesWriteSafetyPackagePattern(candidate, value),
  );
}

function assessExactPositiveList(
  values: readonly string[] | undefined,
  actual: string | undefined,
): PositiveConstraintAssessment {
  if (values === undefined || values.length === 0) return 'unrestricted';
  if (actual === undefined || actual.trim() === '') return 'missing-context';
  return exactNormalizedMatches(values, actual) ? 'matched' : 'unmatched';
}

function assessPackagePositiveList(
  values: readonly string[] | undefined,
  actual: string | undefined,
): PositiveConstraintAssessment {
  if (values === undefined || values.length === 0) return 'unrestricted';
  if (actual === undefined || actual.trim() === '') return 'missing-context';
  return packageMatches(values, actual) ? 'matched' : 'unmatched';
}

function invocationPackageValue(
  invocation: ControlPlaneOperationEvaluationContext['invocation'],
): string | undefined {
  return normalizeSapIdentifier(invocation.objectType ?? '') === 'DEVC'
    ? (invocation.objectName ?? invocation.packageName)
    : invocation.packageName;
}

function riskClassesForInvocation(
  invocation: ControlPlaneOperationEvaluationContext['invocation'],
): readonly WriteSafetyRiskClass[] {
  const risks = new Set<WriteSafetyRiskClass>();
  for (const match of findExactInventoryMatches(invocation)) {
    const effects = deriveInputEffects(match.entry, invocation.input, [
      match.entry.riskClass,
      ...(match.binding.additionalRiskClasses ?? []),
    ]);
    for (const riskClass of effects.riskClasses) {
      risks.add(riskClass);
    }
  }
  return [...risks];
}

function riskConstraintMatches(
  scope: ControlPlaneRoleScope,
  risks: readonly WriteSafetyRiskClass[],
): boolean {
  if (scope.riskClasses === undefined || scope.riskClasses.length === 0) {
    return true;
  }
  return (
    risks.length > 0 &&
    risks.every((riskClass) => scope.riskClasses?.includes(riskClass))
  );
}

interface PositiveConstraintOutcome {
  readonly positive: boolean;
  readonly missingContext: boolean;
}

function positiveListConstraintOutcome(
  assessments: readonly PositiveConstraintAssessment[],
): PositiveConstraintOutcome {
  if (assessments.includes('missing-context')) {
    return { positive: false, missingContext: true };
  }
  if (assessments.includes('unmatched')) {
    return { positive: false, missingContext: false };
  }
  return { positive: true, missingContext: false };
}

function positiveMembershipOutcome(
  values: readonly string[] | undefined,
  actual: string | undefined,
): PositiveConstraintOutcome {
  if (values === undefined || values.length === 0) {
    return { positive: true, missingContext: false };
  }
  if (actual === undefined || actual === '') {
    return { positive: false, missingContext: true };
  }
  return { positive: values.includes(actual), missingContext: false };
}

function positiveRiskOutcome(
  scope: ControlPlaneRoleScope,
  risks: readonly WriteSafetyRiskClass[],
): PositiveConstraintOutcome {
  return {
    positive: riskConstraintMatches(scope, risks),
    missingContext: false,
  };
}

function combinePositiveOutcomes(
  outcomes: readonly PositiveConstraintOutcome[],
): PositiveConstraintOutcome {
  return {
    positive: outcomes.every((outcome) => outcome.positive),
    missingContext: outcomes.some((outcome) => outcome.missingContext),
  };
}

function assessPositiveConstraints(input: {
  readonly scope: ControlPlaneRoleScope;
  readonly context: ControlPlaneOperationEvaluationContext;
  readonly snapshot: ControlPlaneAuthorizationSnapshot;
  readonly risks: readonly WriteSafetyRiskClass[];
}): PositiveConstraintOutcome {
  const { scope, context, snapshot, risks } = input;
  const invocationContext = positiveListConstraintOutcome([
    assessExactPositiveList(
      scope.allowObjectTypes,
      context.invocation.objectType,
    ),
    assessPackagePositiveList(
      scope.allowPackagePatterns,
      invocationPackageValue(context.invocation),
    ),
    assessExactPositiveList(
      scope.allowTransports,
      context.invocation.transportRequest,
    ),
  ]);
  return combinePositiveOutcomes([
    invocationContext,
    positiveMembershipOutcome(scope.destinationRefs, context.destinationRef),
    positiveMembershipOutcome(
      scope.deploymentClasses,
      snapshot.deployment.deploymentClass,
    ),
    positiveMembershipOutcome(
      scope.environmentClasses,
      snapshot.deployment.environmentClass,
    ),
    positiveRiskOutcome(scope, risks),
  ]);
}

function scopeExplicitlyDenies(
  scope: ControlPlaneRoleScope,
  context: ControlPlaneOperationEvaluationContext,
): boolean {
  if (
    scope.denyOperations?.some((operation) =>
      operationRefMatches(operation, context.invocation),
    )
  ) {
    return true;
  }
  if (
    scope.denyObjectTypes !== undefined &&
    exactNormalizedMatches(scope.denyObjectTypes, context.invocation.objectType)
  ) {
    return true;
  }
  if (
    scope.denyPackagePatterns !== undefined &&
    packageMatches(
      scope.denyPackagePatterns,
      invocationPackageValue(context.invocation),
    )
  ) {
    return true;
  }
  return (
    scope.denyTransports !== undefined &&
    exactNormalizedMatches(
      scope.denyTransports,
      context.invocation.transportRequest,
    )
  );
}

function assessRoleScope(input: {
  readonly scope: ControlPlaneRoleScope;
  readonly context: ControlPlaneOperationEvaluationContext;
  readonly snapshot: ControlPlaneAuthorizationSnapshot;
  readonly risks: readonly WriteSafetyRiskClass[];
}): ScopeAssessment {
  if (scopeExplicitlyDenies(input.scope, input.context)) {
    return {
      explicitlyDenied: true,
      positive: false,
      missingPositiveContext: false,
    };
  }
  const operationAllowed = input.scope.allowOperations?.some((operation) =>
    operationRefMatches(operation, input.context.invocation),
  );
  if (operationAllowed !== true) {
    return {
      explicitlyDenied: false,
      positive: false,
      missingPositiveContext: false,
    };
  }
  const positive = assessPositiveConstraints(input);
  return {
    explicitlyDenied: false,
    positive: positive.positive,
    missingPositiveContext: positive.missingContext,
  };
}

function timeIsWithinWindow(input: {
  readonly nowMs: number;
  readonly notBefore: string;
  readonly expiresAt: string;
}): boolean {
  const notBeforeMs = parseIsoTimestamp(
    input.notBefore,
    'assignment.notBefore',
  );
  const expiresAtMs = parseIsoTimestamp(
    input.expiresAt,
    'assignment.expiresAt',
  );
  return input.nowMs >= notBeforeMs && input.nowMs < expiresAtMs;
}

function assignmentOfflineEvidenceIsFresh(
  assignment: ControlPlaneRoleAssignment,
  snapshot: ControlPlaneAuthorizationSnapshot,
  nowMs: number,
): boolean {
  if (snapshot.lastSuccessfulSyncAt === undefined) return false;
  const syncedAtMs = parseIsoTimestamp(
    snapshot.lastSuccessfulSyncAt,
    'snapshot.lastSuccessfulSyncAt',
  );
  if (syncedAtMs > nowMs) return false;
  return (nowMs - syncedAtMs) / 1000 <= assignment.maxOfflineUseSeconds;
}

function assignmentIsRevoked(
  assignment: ControlPlaneRoleAssignment,
  snapshot: ControlPlaneAuthorizationSnapshot,
): boolean {
  if (assignment.revocationGeneration === undefined) return false;
  if (snapshot.identityRoleScopesGeneration === undefined) return false;
  return (
    snapshot.identityRoleScopesGeneration >= assignment.revocationGeneration
  );
}

function assignmentIsCurrent(
  assignment: ControlPlaneRoleAssignment,
  snapshot: ControlPlaneAuthorizationSnapshot,
  nowMs: number,
): boolean {
  if (
    !timeIsWithinWindow({
      nowMs,
      notBefore: assignment.notBefore,
      expiresAt: assignment.expiresAt,
    })
  ) {
    return false;
  }
  if (!assignmentOfflineEvidenceIsFresh(assignment, snapshot, nowMs)) {
    return false;
  }
  return !assignmentIsRevoked(assignment, snapshot);
}

type SnapshotWithBundleTemporalEvidence = ControlPlaneAuthorizationSnapshot & {
  readonly bundleActivationAt: string;
  readonly bundleExpiresAt: string;
  readonly bundleMaxOfflineUseSeconds: number;
  readonly lastSuccessfulSyncAt: string;
};

function hasCompleteBundleTemporalEvidence(
  snapshot: ControlPlaneAuthorizationSnapshot,
): snapshot is SnapshotWithBundleTemporalEvidence {
  if (snapshot.bundleActivationAt === undefined) return false;
  if (snapshot.bundleExpiresAt === undefined) return false;
  if (snapshot.bundleMaxOfflineUseSeconds === undefined) return false;
  return snapshot.lastSuccessfulSyncAt !== undefined;
}

function authorityTimeWindowIsCurrent(input: {
  readonly nowMs: number;
  readonly activationMs: number;
  readonly expiryMs: number;
  readonly syncedAtMs: number;
}): boolean {
  if (input.nowMs < input.activationMs) return false;
  if (input.nowMs >= input.expiryMs) return false;
  return input.syncedAtMs <= input.nowMs;
}

export function controlPlaneBundleAuthorityIsCurrent(
  snapshot: ControlPlaneAuthorizationSnapshot,
  now: string,
): boolean {
  if (!hasCompleteBundleTemporalEvidence(snapshot)) return false;
  const nowMs = parseIsoTimestamp(now, 'runtime.now');
  const activationMs = parseIsoTimestamp(
    snapshot.bundleActivationAt,
    'snapshot.bundleActivationAt',
  );
  const expiryMs = parseIsoTimestamp(
    snapshot.bundleExpiresAt,
    'snapshot.bundleExpiresAt',
  );
  const syncedAtMs = parseIsoTimestamp(
    snapshot.lastSuccessfulSyncAt,
    'snapshot.lastSuccessfulSyncAt',
  );
  if (
    !authorityTimeWindowIsCurrent({ nowMs, activationMs, expiryMs, syncedAtMs })
  ) {
    return false;
  }
  return (nowMs - syncedAtMs) / 1000 <= snapshot.bundleMaxOfflineUseSeconds;
}

function baselineOperationAllowed(
  context: ControlPlaneOperationEvaluationContext,
): boolean {
  const reference = exactOperationRefForInvocation(context.invocation);
  // Safe baseline is a deterministic built-in floor. Overlay material is
  // carried in snapshots as evidence, but it is never evaluated after bundle
  // authority has become unavailable or expired; stale restrictions must not
  // resurrect or reshape privilege.
  return isSafeBaselineFloorOperation(reference);
}

function validOverlayPermitsBaselineOperation(
  context: ControlPlaneOperationEvaluationContext,
  snapshot: ControlPlaneAuthorizationSnapshot,
): boolean {
  if (
    !isSafeBaselineFloorOperation(
      exactOperationRefForInvocation(context.invocation),
    )
  ) {
    return false;
  }
  if (snapshot.safeBaselineOverlay === undefined) return true;
  return snapshot.safeBaselineOverlay.allowedOperations.some((operation) =>
    operationRefMatches(operation, context.invocation),
  );
}

function decision(
  outcome: ControlPlaneAuthorityDecision['decision'],
  reasonCode: ControlPlaneAuthorityDecision['reasonCode'],
  reason: string,
  snapshot: ControlPlaneAuthorizationSnapshot,
): ControlPlaneAuthorityDecision {
  return Object.freeze({
    decision: outcome,
    reasonCode,
    reason,
    ...(snapshot.bundleGeneration === undefined
      ? {}
      : { bundleGeneration: snapshot.bundleGeneration }),
    effectiveRoleFingerprint: snapshot.effectiveRoleFingerprint,
  });
}

/**
 * Compose control-plane authority with an already established local
 * write-safety/scope enforcement outcome. This function never re-evaluates or
 * replaces that local outcome.
 */
export function evaluateControlPlaneOperationAuthority(input: {
  readonly context: ControlPlaneOperationEvaluationContext;
  readonly localDecision: { readonly decision: 'allow' | 'deny' };
  readonly snapshot: ControlPlaneAuthorizationSnapshot;
  readonly now: string;
}): ControlPlaneAuthorityDecision {
  const { context, localDecision, snapshot, now } = input;
  if (localDecision.decision === 'deny') {
    return decision(
      'deny',
      'CONTROL_PLANE_LOCAL_POLICY_DENIED',
      'Existing local write-safety or scoped enforcement already denies this invocation.',
      snapshot,
    );
  }

  const nowMs = parseIsoTimestamp(now, 'runtime.now');
  const inventoryMatches = findExactInventoryMatches(context.invocation);

  if (!controlPlaneBundleAuthorityIsCurrent(snapshot, now)) {
    if (baselineOperationAllowed(context)) {
      return decision(
        'allow',
        'CONTROL_PLANE_SAFE_BASELINE_ALLOWED',
        'Only deterministic safe-baseline authority is available.',
        snapshot,
      );
    }
    return decision(
      'deny',
      'CONTROL_PLANE_SAFE_BASELINE_DENIED',
      'No currently valid control-plane authority exists and the exact inventory operation is outside safe baseline.',
      snapshot,
    );
  }

  if (inventoryMatches.length === 0) {
    return decision(
      'allow',
      'CONTROL_PLANE_UNKNOWN_OPERATION_LOCAL_GOVERNANCE',
      'The operation has no exact inventory binding; while bundle authority is valid it remains governed by existing local write-safety unknown-operation handling.',
      snapshot,
    );
  }

  const risks = riskClassesForInvocation(context.invocation);
  const currentAssignments = snapshot.roleAssignments.filter((assignment) =>
    assignmentIsCurrent(assignment, snapshot, nowMs),
  );
  const assessments = currentAssignments.map((assignment) =>
    assessRoleScope({
      scope: assignment.scope,
      context,
      snapshot,
      risks,
    }),
  );
  if (assessments.some((assessment) => assessment.explicitlyDenied)) {
    return decision(
      'deny',
      'CONTROL_PLANE_ROLE_EXPLICITLY_DENIED',
      'An explicit current control-plane role-scope deny applies to this exact invocation.',
      snapshot,
    );
  }

  if (
    isSafeBaselineFloorOperation(
      exactOperationRefForInvocation(context.invocation),
    )
  ) {
    if (validOverlayPermitsBaselineOperation(context, snapshot)) {
      return decision(
        'allow',
        'CONTROL_PLANE_SAFE_BASELINE_ALLOWED',
        'Exact inventory behavior is inside the built-in safe-baseline floor permitted by the valid overlay.',
        snapshot,
      );
    }
    return decision(
      'deny',
      'CONTROL_PLANE_SAFE_BASELINE_DENIED',
      'A valid safe-baseline overlay removes this exact inventory operation from the built-in floor.',
      snapshot,
    );
  }

  const requiresPositiveRole = risks.some((riskClass) => riskClass !== 'read');
  if (!requiresPositiveRole) {
    return decision(
      'allow',
      'CONTROL_PLANE_AUTHORITY_ALLOWED',
      'Exact inventory read behavior remains locally governed with no positive role requirement.',
      snapshot,
    );
  }
  if (assessments.some((assessment) => assessment.positive)) {
    return decision(
      'allow',
      'CONTROL_PLANE_AUTHORITY_ALLOWED',
      'A current positive matching control-plane role scope supplies privileged evidence.',
      snapshot,
    );
  }
  return decision(
    'deny',
    assessments.some((assessment) => assessment.missingPositiveContext)
      ? 'CONTROL_PLANE_SCOPE_CONTEXT_MISSING'
      : 'CONTROL_PLANE_POSITIVE_ROLE_REQUIRED',
    'A mutation-risk operation lacks positive current matching control-plane role evidence.',
    snapshot,
  );
}
