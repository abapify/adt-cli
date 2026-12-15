import {
  CONTROL_PLANE_EVIDENCE_CLASSES,
  CONTROL_PLANE_VALIDATION_POLICY_SCHEMA_VERSION,
  type ControlPlaneValidationPolicyPayload,
} from './types';
import { validateEnumArray } from './payload-shared';
import {
  assertExactKeys,
  assertRecord,
  contractError,
  requireArrayField,
  requireStringField,
} from './validate-core';

function requireNonEmptyArrayField(
  input: Record<string, unknown>,
  key: string,
  path: string,
): unknown[] {
  const items = requireArrayField(input, key, path);
  if (items.length === 0) {
    contractError(
      'CP_CONTRACT_EMPTY_VALIDATION_POLICY_SET',
      `${path}.${key} must declare at least one validation policy value.`,
    );
  }
  return items;
}

export function validateValidationPolicyPayload(
  input: unknown,
): ControlPlaneValidationPolicyPayload {
  assertRecord(input, 'validationPolicy');
  assertExactKeys(
    input,
    ['schemaVersion', 'requiredGates', 'allowedEvidenceClasses'],
    'validationPolicy',
  );
  const schemaVersion = requireStringField(
    input,
    'schemaVersion',
    'validationPolicy',
  );
  if (schemaVersion !== CONTROL_PLANE_VALIDATION_POLICY_SCHEMA_VERSION) {
    contractError(
      'CP_CONTRACT_UNSUPPORTED_MAJOR_VERSION',
      'validationPolicy schemaVersion is not a supported v1 contract.',
    );
  }
  return Object.freeze({
    schemaVersion: CONTROL_PLANE_VALIDATION_POLICY_SCHEMA_VERSION,
    requiredGates: validateEnumArray(
      requireNonEmptyArrayField(input, 'requiredGates', 'validationPolicy'),
      'validationPolicy.requiredGates',
      ['preflight', 'canary', 'activation', 'postflight', 'rollback'] as const,
    ),
    allowedEvidenceClasses: validateEnumArray(
      requireNonEmptyArrayField(
        input,
        'allowedEvidenceClasses',
        'validationPolicy',
      ),
      'validationPolicy.allowedEvidenceClasses',
      CONTROL_PLANE_EVIDENCE_CLASSES,
    ),
  });
}
