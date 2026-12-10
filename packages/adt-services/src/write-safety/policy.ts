import { allow, deny, type DecisionFacts } from './policy-decision';
import { deriveInputEffects, type InputEffects } from './policy-input-effects';
import {
  findExactInventoryMatches,
  type ExactInventoryMatch,
} from './policy-inventory';
import {
  createScopeChecks,
  evaluateExplicitDenyScopes,
  evaluatePositiveAllowScopes,
} from './policy-scope';
import {
  type ResolvedWriteSafetyPolicy,
  type WriteSafetyOperationInvocation,
  type WriteSafetyPolicy,
  type WriteSafetyPolicyDecision,
  type WriteSafetyPolicyReasonCode,
} from './policy-types';
import { hasPositiveReadShape } from './policy-unknown-operation';
import {
  matchesWriteSafetyDenyAction,
  parseWriteSafetyDenyAction,
} from './policy-deny-actions';
import { resolveWriteSafetyPolicy } from './policy-validation';
import type { WriteSafetyRiskClass } from './types';

export {
  matchesWriteSafetyDenyAction,
  parseWriteSafetyDenyAction,
  type WriteSafetyDenyActionInvocation,
  type WriteSafetyDenyActionMatcher,
} from './policy-deny-actions';
export {
  matchesWriteSafetyPackagePattern,
  resolveWriteSafetyPolicy,
} from './policy-validation';

const RISK_CONTROLS = [
  {
    riskClass: 'activation',
    policyKey: 'allowActivation',
    reasonCode: 'WRITE_SAFETY_ACTIVATION_NOT_ENABLED',
    label: 'Activation',
  },
  {
    riskClass: 'transport_mutation',
    policyKey: 'allowTransportMutation',
    reasonCode: 'WRITE_SAFETY_TRANSPORT_MUTATION_NOT_ENABLED',
    label: 'Transport mutation',
  },
  {
    riskClass: 'destructive_delete',
    policyKey: 'allowDestructiveDelete',
    reasonCode: 'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
    label: 'Destructive delete',
  },
  {
    riskClass: 'external_side_effects',
    policyKey: 'allowExternalSideEffects',
    reasonCode: 'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
    label: 'External side effects',
  },
] as const;

type RiskControl = (typeof RISK_CONTROLS)[number];

interface InventoriedEvaluationContext {
  readonly invocation: WriteSafetyOperationInvocation;
  readonly policy: ResolvedWriteSafetyPolicy;
  readonly match: ExactInventoryMatch;
  readonly inputEffects: InputEffects;
  readonly facts: DecisionFacts;
  readonly scopeChecks: ReturnType<typeof createScopeChecks>;
}

type InventoriedDecisionStage = (
  context: InventoriedEvaluationContext,
) => WriteSafetyPolicyDecision | undefined;

interface BooleanPolicyGate {
  readonly denies: (policy: ResolvedWriteSafetyPolicy) => boolean;
  readonly reasonCode: WriteSafetyPolicyReasonCode;
  readonly reason: string;
}

const READ_ONLY_GATE: BooleanPolicyGate = {
  denies: (policy) => policy.readOnly,
  reasonCode: 'WRITE_SAFETY_READ_ONLY_MODE',
  reason: 'Write-safety policy is in read-only mode.',
};

const WRITE_OPT_IN_GATE: BooleanPolicyGate = {
  denies: (policy) => !policy.allowWrites,
  reasonCode: 'WRITE_SAFETY_WRITES_NOT_ENABLED',
  reason: 'Write operations require the general write opt-in.',
};

const booleanGateStage = (
  gate: BooleanPolicyGate,
): InventoriedDecisionStage => {
  return (context) => {
    if (!gate.denies(context.policy)) return undefined;
    return deny(gate.reasonCode, gate.reason, context.facts);
  };
};

const mutatingRiskClasses = (
  riskClasses: readonly WriteSafetyRiskClass[],
): readonly WriteSafetyRiskClass[] =>
  riskClasses.filter((riskClass) => riskClass !== 'read');

function createInventoriedFacts(
  match: ExactInventoryMatch,
  inputEffects: InputEffects,
): DecisionFacts {
  return {
    matchedEntry: match.entry,
    matchedBinding: match.binding,
    effectiveRiskClasses: inputEffects.riskClasses,
    unknownOperation: false,
    inputDependent: match.entry.inputDependent !== undefined,
    mutationSuppressed: inputEffects.mutationSuppressed,
  };
}

export interface WriteSafetyEvaluationOptions {
  /**
   * Evaluate a mutation-shaped request that is actually about to dispatch.
   * Input flags such as dry-run remain risk evidence, but their mutation-
   * suppression branch no longer applies because the wire request exists.
   */
  readonly mutationMaterialized?: boolean;
  /**
   * Trusted surface-specific evidence that an uninventoryed operation is a
   * read. This supplements the conservative lexical fallback; it never makes
   * strict unknown-operation deny mode allow the operation.
   */
  readonly positiveReadShape?: boolean;
}

function createInventoriedContext(
  invocation: WriteSafetyOperationInvocation,
  policy: ResolvedWriteSafetyPolicy,
  match: ExactInventoryMatch,
  evaluationOptions: WriteSafetyEvaluationOptions = {},
): InventoriedEvaluationContext {
  const baseRiskClasses = [
    match.entry.riskClass,
    ...(match.binding.additionalRiskClasses ?? []),
  ];
  const inputEffects = deriveInputEffects(
    match.entry,
    invocation.input,
    baseRiskClasses,
    { honorMutationSuppression: !evaluationOptions.mutationMaterialized },
  );
  const scopedInvocation = inputEffects.transportContextExact
    ? invocation
    : { ...invocation, transportRequest: undefined };
  return {
    invocation,
    policy,
    match,
    inputEffects,
    facts: createInventoriedFacts(match, inputEffects),
    scopeChecks: createScopeChecks(scopedInvocation, match.entry, policy),
  };
}

function evaluateReadBehavior(
  context: InventoriedEvaluationContext,
): WriteSafetyPolicyDecision | undefined {
  if (context.inputEffects.mutationSuppressed) {
    return allow(
      'WRITE_SAFETY_ALLOWED_READ',
      'Documented input flags suppress mutation for this invocation.',
      context.facts,
    );
  }
  if (mutatingRiskClasses(context.inputEffects.riskClasses).length === 0) {
    return allow(
      'WRITE_SAFETY_ALLOWED_READ',
      'The operation is read-only according to the write-safety inventory.',
      context.facts,
    );
  }
  return undefined;
}

function evaluateExplicitScopeRestrictions(
  context: InventoriedEvaluationContext,
): WriteSafetyPolicyDecision | undefined {
  return evaluateExplicitDenyScopes(context.scopeChecks, context.facts);
}

const riskControlApplies = (
  control: RiskControl,
  context: InventoriedEvaluationContext,
): boolean =>
  context.inputEffects.riskClasses.includes(control.riskClass) &&
  !context.policy[control.policyKey];

function evaluateRiskControls(
  context: InventoriedEvaluationContext,
): WriteSafetyPolicyDecision | undefined {
  const control = RISK_CONTROLS.find((candidate) =>
    riskControlApplies(candidate, context),
  );
  if (!control) return undefined;
  return deny(
    control.reasonCode,
    `${control.label} operations are not enabled by write-safety policy.`,
    context.facts,
  );
}

function evaluatePositiveScopeRestrictions(
  context: InventoriedEvaluationContext,
): WriteSafetyPolicyDecision | undefined {
  return evaluatePositiveAllowScopes(context.scopeChecks, context.facts);
}

/**
 * Ordered mutation pipeline. The order is semantic: read-only behavior first,
 * then the hard kill switch, explicit denies, general write opt-in, granular
 * risk gates, and finally positive scope restrictions.
 */
const INVENTORIED_DECISION_STAGES: readonly InventoriedDecisionStage[] = [
  evaluateReadBehavior,
  booleanGateStage(READ_ONLY_GATE),
  evaluateExplicitScopeRestrictions,
  booleanGateStage(WRITE_OPT_IN_GATE),
  evaluateRiskControls,
  evaluatePositiveScopeRestrictions,
];

function evaluateInventoriedOperation(
  invocation: WriteSafetyOperationInvocation,
  policy: ResolvedWriteSafetyPolicy,
  match: ExactInventoryMatch,
  evaluationOptions: WriteSafetyEvaluationOptions,
): WriteSafetyPolicyDecision {
  const context = createInventoriedContext(
    invocation,
    policy,
    match,
    evaluationOptions,
  );

  for (const stage of INVENTORIED_DECISION_STAGES) {
    const decision = stage(context);
    if (decision) return decision;
  }

  return allow(
    'WRITE_SAFETY_ALLOWED',
    'The operation is allowed by write-safety policy.',
    context.facts,
  );
}

function matchingExplicitDenyRule(
  invocation: WriteSafetyOperationInvocation,
  policy: ResolvedWriteSafetyPolicy,
): string | undefined {
  for (const rule of policy.denyActions) {
    const matcher = parseWriteSafetyDenyAction(rule);
    if (matchesWriteSafetyDenyAction(matcher, invocation)) return rule;
  }
  return undefined;
}

function explicitDenialInputEffects(
  match: ExactInventoryMatch | undefined,
  invocation: WriteSafetyOperationInvocation,
  evaluationOptions: WriteSafetyEvaluationOptions,
): InputEffects | undefined {
  if (!match) return undefined;
  return deriveInputEffects(
    match.entry,
    invocation.input,
    [match.entry.riskClass, ...(match.binding.additionalRiskClasses ?? [])],
    { honorMutationSuppression: !evaluationOptions.mutationMaterialized },
  );
}

function explicitDenialFacts(
  match: ExactInventoryMatch | undefined,
  inputEffects: InputEffects | undefined,
): DecisionFacts {
  return {
    ...(match?.entry ? { matchedEntry: match.entry } : {}),
    ...(match?.binding ? { matchedBinding: match.binding } : {}),
    effectiveRiskClasses: inputEffects?.riskClasses ?? [],
    unknownOperation: match === undefined,
    inputDependent: match?.entry.inputDependent !== undefined,
    mutationSuppressed: inputEffects?.mutationSuppressed === true,
  };
}

function explicitActionDenial(
  invocation: WriteSafetyOperationInvocation,
  policy: ResolvedWriteSafetyPolicy,
  evaluationOptions: WriteSafetyEvaluationOptions = {},
): WriteSafetyPolicyDecision | undefined {
  const rule = matchingExplicitDenyRule(invocation, policy);
  if (rule === undefined) return undefined;

  // The deny outcome is inventory-independent. Inventory metadata is attached
  // only as truthful evidence when an exact binding happens to exist.
  const match = findExactInventoryMatches(invocation)[0];
  return deny(
    'WRITE_SAFETY_ACTION_DENIED',
    `Explicit write-safety deny rule ${JSON.stringify(rule)} denies this operation/action before any allow decision.`,
    explicitDenialFacts(
      match,
      explicitDenialInputEffects(match, invocation, evaluationOptions),
    ),
  );
}

/**
 * Evaluate only the explicit operation/action deny list. MCP uses this shared
 * seam before its transport-control lifecycle carveout; ordinary evaluation
 * already applies the same check before every allow path.
 */
export function evaluateWriteSafetyActionDenial(
  invocation: WriteSafetyOperationInvocation,
  policy: WriteSafetyPolicy = {},
  evaluationOptions: WriteSafetyEvaluationOptions = {},
): WriteSafetyPolicyDecision | undefined {
  return explicitActionDenial(
    invocation,
    resolveWriteSafetyPolicy(policy),
    evaluationOptions,
  );
}

function createUnknownFacts(readShaped: boolean): DecisionFacts {
  return {
    effectiveRiskClasses: readShaped ? ['read'] : [],
    unknownOperation: true,
    inputDependent: false,
    mutationSuppressed: false,
  };
}

function evaluateUnknownOperation(
  invocation: WriteSafetyOperationInvocation,
  policy: ResolvedWriteSafetyPolicy,
  evaluationOptions: WriteSafetyEvaluationOptions,
): WriteSafetyPolicyDecision {
  const readShaped =
    evaluationOptions.positiveReadShape === true ||
    hasPositiveReadShape(invocation);
  const facts = createUnknownFacts(readShaped);

  if (policy.unknownOperations === 'deny' || !readShaped) {
    return deny(
      'WRITE_SAFETY_UNKNOWN_OPERATION_DENIED',
      'The operation is not present in the write-safety inventory and is not allowed by the unknown-operation policy.',
      facts,
    );
  }

  return allow(
    'WRITE_SAFETY_ALLOWED_UNKNOWN_READ_SHAPED',
    'The operation is uninventoryed but has a positive read-shaped name; this is not proof of read-only behavior.',
    facts,
  );
}

/**
 * Evaluate one invocation against the shared write-safety policy.
 *
 * This function is pure. It does not enforce the decision, authenticate the
 * operator, prove SAP permissions, perform I/O, or classify arbitrary dynamic
 * REST/plugin behavior beyond the inventory metadata.
 */
export function evaluateWriteSafetyPolicy(
  invocation: WriteSafetyOperationInvocation,
  policy: WriteSafetyPolicy = {},
  evaluationOptions: WriteSafetyEvaluationOptions = {},
): WriteSafetyPolicyDecision {
  const resolvedPolicy = resolveWriteSafetyPolicy(policy);
  const actionDenial = explicitActionDenial(
    invocation,
    resolvedPolicy,
    evaluationOptions,
  );
  if (actionDenial) return actionDenial;
  const matches = findExactInventoryMatches(invocation);
  if (matches.length === 0) {
    return evaluateUnknownOperation(
      invocation,
      resolvedPolicy,
      evaluationOptions,
    );
  }

  // A small number of truthful composite surfaces perform multiple canonical
  // mutations in one dispatch (notably transport request creation with its
  // initial task). Evaluate every exact identity conjunctively: any denial
  // wins, while an allow is reported only when all matched identities allow.
  let firstAllow: WriteSafetyPolicyDecision | undefined;
  for (const match of matches) {
    const decision = evaluateInventoriedOperation(
      invocation,
      resolvedPolicy,
      match,
      evaluationOptions,
    );
    if (decision.decision === 'deny') return decision;
    firstAllow ??= decision;
  }
  return (
    firstAllow ??
    evaluateUnknownOperation(invocation, resolvedPolicy, evaluationOptions)
  );
}
