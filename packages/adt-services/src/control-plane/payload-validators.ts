import { findExactWriteSafetyBinding } from './payload-shared';
import type { WriteSafetyRiskClass } from '../write-safety/types';
import type { ControlPlaneExactOperationRef } from './types';

export { validateServerCeilingsPayload } from './server-ceilings';
export { validateIdentityRolesPayload } from './identity-roles';
export { validateQuotaPayload } from './quota';
export { validatePruningPayload } from './pruning';
export { validateAuditExportPayload } from './audit-export';
export { validateValidationPolicyPayload } from './validation-policy';

export function controlPlaneRiskRequiresPositiveRoleEvidence(
  riskClass: WriteSafetyRiskClass,
): boolean {
  return riskClass !== 'read';
}

export function controlPlaneOperationRequiresPositiveRoleEvidence(
  operation: ControlPlaneExactOperationRef,
): boolean {
  const entry = findExactWriteSafetyBinding(
    operation.surface,
    operation.operation,
    operation.action,
  );
  return entry === undefined
    ? true
    : controlPlaneRiskRequiresPositiveRoleEvidence(entry.riskClass);
}
