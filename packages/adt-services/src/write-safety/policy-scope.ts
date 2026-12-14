import { deny, type DecisionFacts } from './policy-decision';
import type {
  ResolvedWriteSafetyPolicy,
  WriteSafetyOperationInvocation,
  WriteSafetyPolicyDecision,
  WriteSafetyPolicyReasonCode,
} from './policy-types';
import {
  matchesExactNormalizedValue,
  matchesWriteSafetyPackagePattern,
  normalizeSapIdentifier,
} from './policy-validation';
import type { WriteSafetyInventoryEntry } from './types';

type ScopeDimension = 'object type' | 'package' | 'transport';
type ScopeMatcher = (pattern: string, value: string) => boolean;
type ScopeAssessment =
  'unrestricted' | 'missing-context' | 'matched' | 'unmatched';

interface ScopeCheck {
  readonly dimension: ScopeDimension;
  readonly relevance: string;
  readonly value: string | undefined;
  readonly denyValues: readonly string[];
  readonly allowValues: readonly string[];
  readonly matches: ScopeMatcher;
  readonly deniedReasonCode: WriteSafetyPolicyReasonCode;
  readonly notAllowedReasonCode: WriteSafetyPolicyReasonCode;
  readonly requiredReasonCode: WriteSafetyPolicyReasonCode;
}

interface ScopeDecisionSeed {
  readonly reasonCode: WriteSafetyPolicyReasonCode;
  readonly reason: string;
}

type ScopeDecisionFactory = (check: ScopeCheck) => ScopeDecisionSeed;

interface ScopePhase {
  readonly restrictions: (check: ScopeCheck) => readonly string[];
  readonly outcomes: Partial<Record<ScopeAssessment, ScopeDecisionFactory>>;
}

interface ScopeDefinition {
  readonly dimension: ScopeDimension;
  readonly relevance: (entry: WriteSafetyInventoryEntry) => string;
  readonly value: (
    invocation: WriteSafetyOperationInvocation,
  ) => string | undefined;
  readonly denyValues: (policy: ResolvedWriteSafetyPolicy) => readonly string[];
  readonly allowValues: (
    policy: ResolvedWriteSafetyPolicy,
  ) => readonly string[];
  readonly matches: ScopeMatcher;
  readonly deniedReasonCode: WriteSafetyPolicyReasonCode;
  readonly notAllowedReasonCode: WriteSafetyPolicyReasonCode;
  readonly requiredReasonCode: WriteSafetyPolicyReasonCode;
}

const SCOPE_DEFINITIONS: readonly ScopeDefinition[] = [
  {
    dimension: 'object type',
    relevance: (entry) => entry.objectRelevance,
    value: (invocation) => invocation.objectType,
    denyValues: (policy) => policy.denyObjectTypes,
    allowValues: (policy) => policy.allowObjectTypes,
    matches: matchesExactNormalizedValue,
    deniedReasonCode: 'WRITE_SAFETY_OBJECT_TYPE_DENIED',
    notAllowedReasonCode: 'WRITE_SAFETY_OBJECT_TYPE_NOT_ALLOWED',
    requiredReasonCode: 'WRITE_SAFETY_OBJECT_TYPE_REQUIRED',
  },
  {
    dimension: 'package',
    relevance: (entry) => entry.packageRelevance,
    value: (invocation) =>
      normalizeSapIdentifier(invocation.objectType ?? '') === 'DEVC'
        ? (invocation.objectName ?? invocation.packageName)
        : invocation.packageName,
    denyValues: (policy) => policy.denyPackagePatterns,
    allowValues: (policy) => policy.allowPackagePatterns,
    matches: matchesWriteSafetyPackagePattern,
    deniedReasonCode: 'WRITE_SAFETY_PACKAGE_DENIED',
    notAllowedReasonCode: 'WRITE_SAFETY_PACKAGE_NOT_ALLOWED',
    requiredReasonCode: 'WRITE_SAFETY_PACKAGE_REQUIRED',
  },
  {
    dimension: 'transport',
    relevance: (entry) => entry.transportRelevance,
    value: (invocation) => invocation.transportRequest,
    denyValues: (policy) => policy.denyTransports,
    allowValues: (policy) => policy.allowTransports,
    matches: matchesExactNormalizedValue,
    deniedReasonCode: 'WRITE_SAFETY_TRANSPORT_DENIED',
    notAllowedReasonCode: 'WRITE_SAFETY_TRANSPORT_NOT_ALLOWED',
    requiredReasonCode: 'WRITE_SAFETY_TRANSPORT_REQUIRED',
  },
];

const requiredContextDecision: ScopeDecisionFactory = (check) => ({
  reasonCode: check.requiredReasonCode,
  reason: `The write-safety policy requires ${check.dimension} context before this mutation can be allowed.`,
});

const explicitDenyDecision: ScopeDecisionFactory = (check) => ({
  reasonCode: check.deniedReasonCode,
  reason: `The ${check.dimension} is explicitly denied by write-safety policy.`,
});

const outsideAllowListDecision: ScopeDecisionFactory = (check) => ({
  reasonCode: check.notAllowedReasonCode,
  reason: `The ${check.dimension} is outside the write-safety allow list.`,
});

const EXPLICIT_DENY_PHASE: ScopePhase = {
  restrictions: (check) => check.denyValues,
  outcomes: {
    'missing-context': requiredContextDecision,
    matched: explicitDenyDecision,
  },
};

const POSITIVE_ALLOW_PHASE: ScopePhase = {
  restrictions: (check) => check.allowValues,
  outcomes: {
    'missing-context': requiredContextDecision,
    unmatched: outsideAllowListDecision,
  },
};

const scopeIsRelevant = (relevance: string): boolean => relevance !== 'none';

const scopeContextMissing = (value: string | undefined): boolean =>
  value === undefined || value.trim() === '';

function assessScopeRestriction(
  check: ScopeCheck,
  restrictions: readonly string[],
): ScopeAssessment {
  if (restrictions.length === 0) return 'unrestricted';
  if (scopeContextMissing(check.value)) return 'missing-context';

  const value = normalizeSapIdentifier(check.value ?? '');
  return restrictions.some((pattern) => check.matches(pattern, value))
    ? 'matched'
    : 'unmatched';
}

function evaluateScopePhase(
  checks: readonly ScopeCheck[],
  facts: DecisionFacts,
  phase: ScopePhase,
): WriteSafetyPolicyDecision | undefined {
  for (const check of checks) {
    if (!scopeIsRelevant(check.relevance)) continue;

    const assessment = assessScopeRestriction(check, phase.restrictions(check));
    const createDecision = phase.outcomes[assessment];
    if (!createDecision) continue;

    const seed = createDecision(check);
    return deny(seed.reasonCode, seed.reason, facts);
  }
  return undefined;
}

/** Build object/package/transport scope checks from inventory relevance metadata. */
export function createScopeChecks(
  invocation: WriteSafetyOperationInvocation,
  entry: WriteSafetyInventoryEntry,
  policy: ResolvedWriteSafetyPolicy,
): readonly ScopeCheck[] {
  return SCOPE_DEFINITIONS.map((definition) => ({
    dimension: definition.dimension,
    relevance: definition.relevance(entry),
    value: definition.value(invocation),
    denyValues: definition.denyValues(policy),
    allowValues: definition.allowValues(policy),
    matches: definition.matches,
    deniedReasonCode: definition.deniedReasonCode,
    notAllowedReasonCode: definition.notAllowedReasonCode,
    requiredReasonCode: definition.requiredReasonCode,
  }));
}

/** Evaluate explicit deny scopes before the general write opt-in. */
export function evaluateExplicitDenyScopes(
  checks: readonly ScopeCheck[],
  facts: DecisionFacts,
): WriteSafetyPolicyDecision | undefined {
  return evaluateScopePhase(checks, facts, EXPLICIT_DENY_PHASE);
}

/** Evaluate positive allow scopes after the risk-class gates. */
export function evaluatePositiveAllowScopes(
  checks: readonly ScopeCheck[],
  facts: DecisionFacts,
): WriteSafetyPolicyDecision | undefined {
  return evaluateScopePhase(checks, facts, POSITIVE_ALLOW_PHASE);
}
