/**
 * Explicit opt-in write-safety enforcement for trusted programmatic callers.
 *
 * This helper is a boundary only for work invoked through it. It does not make
 * direct SDK use, arbitrary plugin code, embedding-supplied transports, or
 * non-HTTP in-process mutations ambiently safe. The caller owns the truthfulness
 * of the exact operation invocation metadata supplied here.
 */

import type { WriteSafetyAuditRuntimeContext } from './audit';
import { evaluateWriteSafetyInvocationsWithAudit } from './audit-evaluate';
import type { WriteSafetyEvaluationOptions } from './policy';
import type {
  WriteSafetyOperationInvocation,
  WriteSafetyPolicy,
  WriteSafetyPolicyDecision,
} from './policy-types';
import {
  createWriteSafetyRuntimeScope,
  currentWriteSafetyRuntimeContext,
  runWithWriteSafetyRuntimeScope,
  setCurrentWriteSafetyRuntimeContext,
} from './runtime';

export interface WriteSafetySdkOperationEnforcement {
  readonly policy: WriteSafetyPolicy;
  /** Exact public SDK/service operation identities for the protected work. */
  readonly invocations: readonly WriteSafetyOperationInvocation[];
  readonly audit?: WriteSafetyAuditRuntimeContext;
  readonly evaluationOptions?: WriteSafetyEvaluationOptions;
}

/**
 * Bounded fail-loud activation error. It intentionally carries no invocation
 * object metadata, transport value, policy text, or callback input.
 */
export class WriteSafetySdkActivationError extends Error {
  override readonly name = 'WriteSafetySdkActivationError';
}

/** Denial produced before an explicit SDK/service operation is invoked. */
export class WriteSafetySdkOperationDeniedError extends Error {
  override readonly name = 'WriteSafetySdkOperationDeniedError';

  constructor(
    readonly operation: string,
    readonly decision: WriteSafetyPolicyDecision,
  ) {
    super(
      `Write-safety policy denied SDK operation '${operation}' before invocation (${decision.reasonCode}). ${decision.reason}`,
    );
  }
}

function validateSdkOperationEnforcement(
  enforcement: WriteSafetySdkOperationEnforcement,
): void {
  if (currentWriteSafetyRuntimeContext() !== undefined) {
    throw new WriteSafetySdkActivationError(
      'Write-safety runtime enforcement is already active; nested SDK activation would replace the outer policy boundary and is rejected.',
    );
  }
  if (enforcement.invocations.length === 0) {
    throw new WriteSafetySdkActivationError(
      'Write-safety SDK enforcement requires at least one exact operation invocation.',
    );
  }
  if (
    enforcement.invocations.some((invocation) => invocation.surface !== 'sdk')
  ) {
    throw new WriteSafetySdkActivationError(
      "Write-safety SDK enforcement requires every invocation to use the exact 'sdk' surface identity.",
    );
  }
}

/**
 * Evaluate and invoke one trusted programmatic operation inside an explicit
 * write-safety boundary.
 *
 * Initial evaluation and audit happen before the callback is invoked. Allowed
 * work runs in a fresh async scope so the shared effective-transport request
 * hook can re-evaluate materialized mutation `corrNr` values. A nested call
 * while another write-safety context is active is rejected rather than allowed
 * to replace that outer policy.
 */
export function runWriteSafetySdkOperation<T>(
  enforcement: WriteSafetySdkOperationEnforcement,
  operation: () => T,
): T {
  validateSdkOperationEnforcement(enforcement);

  const outcome = evaluateWriteSafetyInvocationsWithAudit({
    invocations: enforcement.invocations,
    policy: enforcement.policy,
    evaluationPoint: 'surface',
    ...(enforcement.audit ? { audit: enforcement.audit } : {}),
    ...(enforcement.evaluationOptions
      ? { evaluationOptions: enforcement.evaluationOptions }
      : {}),
  });
  if (outcome.denial) {
    throw new WriteSafetySdkOperationDeniedError(
      outcome.denial.invocation.operation,
      outcome.denial.decision,
    );
  }

  return runWithWriteSafetyRuntimeScope(createWriteSafetyRuntimeScope(), () => {
    setCurrentWriteSafetyRuntimeContext({
      policy: enforcement.policy,
      invocations: enforcement.invocations,
      ...(enforcement.audit ? { audit: enforcement.audit } : {}),
    });
    return operation();
  });
}
