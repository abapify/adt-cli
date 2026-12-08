/** Shared write-safety evaluation loop with centralized audit emission. */

import {
  recordWriteSafetyAuditDecision,
  type WriteSafetyAuditRuntimeContext,
} from './audit';
import {
  evaluateWriteSafetyPolicy,
  type WriteSafetyEvaluationOptions,
} from './policy';
import type {
  WriteSafetyOperationInvocation,
  WriteSafetyPolicy,
  WriteSafetyPolicyDecision,
} from './policy-types';

export interface WriteSafetyAuditedEvaluation {
  readonly invocation: WriteSafetyOperationInvocation;
  readonly decision: WriteSafetyPolicyDecision;
}

export interface WriteSafetyAuditedEvaluationOutcome {
  /** First evaluated invocation/decision, matching existing surface behavior. */
  readonly first?: WriteSafetyAuditedEvaluation;
  /** First denial, when one was evaluated. Evaluation stops at this point. */
  readonly denial?: WriteSafetyAuditedEvaluation;
  readonly evaluated: readonly WriteSafetyAuditedEvaluation[];
}

/**
 * Evaluate exact invocations in order, audit each decision through the shared
 * contract, and stop at the first denial. Audit allow failures propagate as
 * fail-closed `WriteSafetyAuditError`; deny audit failures do not weaken deny.
 */
export function evaluateWriteSafetyInvocationsWithAudit(input: {
  invocations: readonly WriteSafetyOperationInvocation[];
  policy: WriteSafetyPolicy;
  evaluationPoint: 'surface' | 'effective-transport';
  audit?: WriteSafetyAuditRuntimeContext;
  evaluationOptions?: WriteSafetyEvaluationOptions;
}): WriteSafetyAuditedEvaluationOutcome {
  const evaluated: WriteSafetyAuditedEvaluation[] = [];
  let first: WriteSafetyAuditedEvaluation | undefined;

  for (const invocation of input.invocations) {
    const decision = evaluateWriteSafetyPolicy(
      invocation,
      input.policy,
      input.evaluationOptions,
    );
    const current = { invocation, decision };
    first ??= current;
    evaluated.push(current);
    recordWriteSafetyAuditDecision({
      invocation,
      decision,
      evaluationPoint: input.evaluationPoint,
      ...(input.audit ? { audit: input.audit } : {}),
    });
    if (decision.decision === 'deny') {
      return { first, denial: current, evaluated };
    }
  }

  return { first, evaluated };
}
