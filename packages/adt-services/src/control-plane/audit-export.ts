import {
  CONTROL_PLANE_AUDIT_EXPORT_SCHEMA_VERSION,
  CONTROL_PLANE_AUDIT_PAYLOAD_FAMILIES,
  CONTROL_PLANE_PROHIBITED_AUDIT_FIELDS,
  type ControlPlaneAuditExportPayload,
  type ControlPlaneAuditPayloadFamily,
} from './types';
import { validateEnumArray } from './payload-shared';
import {
  assertExactKeys,
  assertRecord,
  contractError,
  optionalStringField,
  requireArrayField,
  requireEnumField,
  requireStringField,
} from './validate-core';

function validateEndpointConfiguration(
  exportMode: ControlPlaneAuditExportPayload['exportMode'],
  endpointRef: string | undefined,
): void {
  if (exportMode === 'operator_configured' && endpointRef === undefined) {
    contractError(
      'CP_CONTRACT_MISSING_ENDPOINT_REF',
      'auditExport.endpointRef is required for operator_configured mode.',
    );
  }
  if (exportMode !== 'operator_configured' && endpointRef !== undefined) {
    contractError(
      'CP_CONTRACT_UNEXPECTED_ENDPOINT_REF',
      'auditExport.endpointRef is valid only for operator_configured mode.',
    );
  }
}

function validatePayloadFamiliesForExportMode(
  payloadFamilies: readonly ControlPlaneAuditPayloadFamily[],
  exportMode: ControlPlaneAuditExportPayload['exportMode'],
): void {
  if (exportMode !== 'disabled' && payloadFamilies.length === 0) {
    contractError(
      'CP_CONTRACT_EMPTY_AUDIT_PAYLOAD_FAMILIES',
      'auditExport.payloadFamilies must not be empty when export is enabled.',
    );
  }
}

function incompleteAuditMinimization(): never {
  contractError(
    'CP_CONTRACT_AUDIT_MINIMIZATION_INCOMPLETE',
    'auditExport.prohibitedFields must contain exactly the canonical minimum prohibited field classes.',
  );
}

function validateCanonicalMinimumProhibitedFields(
  input: Record<string, unknown>,
): ControlPlaneAuditExportPayload['prohibitedFields'] {
  const prohibitedFields = validateEnumArray(
    requireArrayField(input, 'prohibitedFields', 'auditExport'),
    'auditExport.prohibitedFields',
    CONTROL_PLANE_PROHIBITED_AUDIT_FIELDS,
  );
  const missingMinimum = CONTROL_PLANE_PROHIBITED_AUDIT_FIELDS.some(
    (field) => !prohibitedFields.includes(field),
  );
  if (
    prohibitedFields.length !== CONTROL_PLANE_PROHIBITED_AUDIT_FIELDS.length
  ) {
    incompleteAuditMinimization();
  }
  if (missingMinimum) incompleteAuditMinimization();
  return prohibitedFields;
}

export function validateAuditExportPayload(
  input: unknown,
): ControlPlaneAuditExportPayload {
  assertRecord(input, 'auditExport');
  assertExactKeys(
    input,
    [
      'schemaVersion',
      'envelopeLineage',
      'payloadFamilies',
      'exportMode',
      'endpointRef',
      'sequenceGapMode',
      'prohibitedFields',
    ],
    'auditExport',
  );
  const schemaVersion = requireStringField(
    input,
    'schemaVersion',
    'auditExport',
  );
  if (schemaVersion !== CONTROL_PLANE_AUDIT_EXPORT_SCHEMA_VERSION) {
    contractError(
      'CP_CONTRACT_UNSUPPORTED_MAJOR_VERSION',
      'auditExport schemaVersion is not a supported v1 contract.',
    );
  }
  const envelopeLineage = requireEnumField(
    input,
    'envelopeLineage',
    'auditExport',
    ['centralized-audit-envelope/v1'] as const,
  );
  const payloadFamilies = validateEnumArray(
    requireArrayField(input, 'payloadFamilies', 'auditExport'),
    'auditExport.payloadFamilies',
    CONTROL_PLANE_AUDIT_PAYLOAD_FAMILIES,
  );
  const exportMode = requireEnumField(input, 'exportMode', 'auditExport', [
    'disabled',
    'local_spool',
    'operator_configured',
  ] as const);
  const endpointRef = optionalStringField(input, 'endpointRef', 'auditExport');
  validateEndpointConfiguration(exportMode, endpointRef);
  validatePayloadFamiliesForExportMode(payloadFamilies, exportMode);
  const prohibitedFields = validateCanonicalMinimumProhibitedFields(input);
  return Object.freeze({
    schemaVersion: CONTROL_PLANE_AUDIT_EXPORT_SCHEMA_VERSION,
    envelopeLineage,
    payloadFamilies,
    exportMode,
    ...(endpointRef === undefined ? {} : { endpointRef }),
    sequenceGapMode: requireEnumField(input, 'sequenceGapMode', 'auditExport', [
      'marker_required',
    ] as const),
    prohibitedFields,
  });
}
