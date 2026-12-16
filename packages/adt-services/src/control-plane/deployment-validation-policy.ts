import { workflowCheck } from './deployment-validation-check';
import type { ControlPlaneCandidateValidationResult } from './runtime-types';
import type { ControlPlaneValidationCheck } from './types';
import type { ControlPlaneDeploymentValidationOperation } from './deployment-validation-types';

export function validationPolicyAllows(
  validation: ControlPlaneCandidateValidationResult,
  evidenceClass: 'static' | 'mock',
): boolean {
  const candidate = validation.validatedCandidate;
  if (!candidate) return false;
  return candidate.allowedEvidenceClasses.includes(evidenceClass);
}

const OPERATION_SUPPORTED_REQUIRED_GATES: ReadonlyMap<
  ControlPlaneDeploymentValidationOperation,
  ReadonlySet<string>
> = new Map([
  [
    'deployment_activation',
    new Set(['preflight', 'canary', 'activation', 'postflight']),
  ],
  [
    'rollback_activation',
    new Set(['preflight', 'rollback', 'activation', 'postflight']),
  ],
]);

function operationSupportsGate(
  operation: ControlPlaneDeploymentValidationOperation,
  gate: string,
): boolean {
  return OPERATION_SUPPORTED_REQUIRED_GATES.get(operation)?.has(gate) === true;
}

function unsupportedRequiredGate(
  validation: ControlPlaneCandidateValidationResult,
  operation: ControlPlaneDeploymentValidationOperation,
): boolean {
  const candidate = validation.validatedCandidate;
  if (!candidate) return false;
  return candidate.requiredGates.some(
    (gate) => !operationSupportsGate(operation, gate),
  );
}

export function preflightValidationPolicyChecks(input: {
  readonly operation: ControlPlaneDeploymentValidationOperation;
  readonly validation: ControlPlaneCandidateValidationResult;
}): readonly ControlPlaneValidationCheck[] {
  if (input.validation.report.status !== 'pass') return Object.freeze([]);
  const checks: ControlPlaneValidationCheck[] = [];
  if (!validationPolicyAllows(input.validation, 'static')) {
    checks.push(
      workflowCheck(
        'CP_WORKFLOW_VALIDATION_POLICY_EVIDENCE_CLASS_FORBIDDEN',
        'fail',
        'Signed validation policy does not allow the static evidence class required for preflight.',
      ),
    );
  }
  if (unsupportedRequiredGate(input.validation, input.operation)) {
    checks.push(
      workflowCheck(
        'CP_WORKFLOW_VALIDATION_POLICY_REQUIRED_GATE_UNSUPPORTED',
        'fail',
        'Signed validation policy requires a gate that the selected operation cannot produce.',
      ),
    );
  }
  if (
    input.operation === 'deployment_activation' &&
    input.validation.validatedCandidate?.hasRollbackPins
  ) {
    checks.push(
      workflowCheck(
        'CP_WORKFLOW_ROLLBACK_METADATA_FORBIDDEN',
        'fail',
        'Deployment activation rejects rollback-target metadata; rollback candidates require the rollback workflow.',
      ),
    );
  }
  return Object.freeze(checks);
}
