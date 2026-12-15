/** Truthful audit-export mode composition for the current implementation slice. */

import type { ControlPlaneAuditExportPayload } from './types';
import { validateAuditExportPayload } from './audit-export';
import { ControlPlaneContractError } from './types';

export class ControlPlaneAuditExportConfigurationError extends ControlPlaneContractError {}

export interface ControlPlaneAuditExportCompositionEvidence {
  readonly mode: ControlPlaneAuditExportPayload['exportMode'];
  readonly enforced: boolean;
  readonly evidenceClass: 'static';
  readonly reasonCode:
    | 'CP_AUDIT_EXPORT_DISABLED_BY_OPERATOR'
    | 'CP_AUDIT_EXPORT_LOCAL_SPOOL_ONLY'
    | 'CP_AUDIT_EXPORT_OPERATOR_ENDPOINT_UNWIRED';
  readonly message: string;
}

/**
 * Resolve export-mode truthfully. `operator_configured` intentionally fails
 * fast because this slice has no remote endpoint/exporter implementation.
 */
export function composeControlPlaneAuditExportMode(
  payloadInput: ControlPlaneAuditExportPayload,
): ControlPlaneAuditExportCompositionEvidence {
  const payload = validateAuditExportPayload(payloadInput);
  if (payload.exportMode === 'operator_configured') {
    throw new ControlPlaneAuditExportConfigurationError(
      'CP_AUDIT_EXPORT_OPERATOR_ENDPOINT_UNWIRED',
      'operator_configured audit export has no remote endpoint implementation in this slice; central export is not available',
    );
  }
  if (payload.exportMode === 'disabled') {
    return Object.freeze({
      mode: 'disabled',
      enforced: false,
      evidenceClass: 'static',
      reasonCode: 'CP_AUDIT_EXPORT_DISABLED_BY_OPERATOR',
      message:
        'Audit export is explicitly disabled by operator configuration; this is unenforced evidence, not green central-audit coverage.',
    });
  }
  return Object.freeze({
    mode: 'local_spool',
    enforced: false,
    evidenceClass: 'static',
    reasonCode: 'CP_AUDIT_EXPORT_LOCAL_SPOOL_ONLY',
    message:
      'Only the bounded local spool primitive exists in this slice; no central export, immutable storage, retention, or collector availability is claimed.',
  });
}
