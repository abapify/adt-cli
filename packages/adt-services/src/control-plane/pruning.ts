import {
  CONTROL_PLANE_PRUNING_FINGERPRINT_INPUTS,
  CONTROL_PLANE_PRUNING_SCHEMA_VERSION,
  CONTROL_PLANE_RUNTIME_SURFACES,
  type ControlPlanePruningPayload,
} from './types';
import { validateEnumArray, validateExactOperationRef } from './payload-shared';
import {
  assertExactKeys,
  assertNoDuplicateValues,
  assertRecord,
  contractError,
  requireArrayField,
  requireEnumField,
  requireStringField,
} from './validate-core';

function validateFingerprintInputs(
  input: Record<string, unknown>,
): ControlPlanePruningPayload['fingerprintInputs'] {
  const fingerprintInputs = validateEnumArray(
    requireArrayField(input, 'fingerprintInputs', 'pruningPolicy'),
    'pruningPolicy.fingerprintInputs',
    CONTROL_PLANE_PRUNING_FINGERPRINT_INPUTS,
  );
  const expected = CONTROL_PLANE_PRUNING_FINGERPRINT_INPUTS;
  const canonical =
    JSON.stringify(fingerprintInputs) === JSON.stringify(expected);
  if (!canonical) {
    contractError(
      'CP_CONTRACT_INVALID_PRUNING_FINGERPRINT_INPUTS',
      'pruningPolicy.fingerprintInputs must be the canonical identity-bound input tuple in contract order.',
    );
  }
  return fingerprintInputs;
}

function validatePruningSurfaces(
  input: Record<string, unknown>,
): ControlPlanePruningPayload['surfaces'] {
  const surfaces = validateEnumArray(
    requireArrayField(input, 'surfaces', 'pruningPolicy'),
    'pruningPolicy.surfaces',
    CONTROL_PLANE_RUNTIME_SURFACES,
  );
  if (surfaces.length === 0) {
    contractError(
      'CP_CONTRACT_EMPTY_SURFACE_APPLICABILITY',
      'pruningPolicy.surfaces must declare at least one applicable MCP surface.',
    );
  }
  for (const surface of surfaces) {
    if (surface !== 'mcp_stdio' && surface !== 'mcp_http') {
      contractError(
        'CP_CONTRACT_INAPPLICABLE_SURFACE_DIMENSION',
        'pruningPolicy applies only to MCP tools/list surfaces in v1.',
      );
    }
  }
  return surfaces;
}

function validatePruningRule(
  ruleValue: unknown,
  ruleIndex: number,
): ControlPlanePruningPayload['rules'][number] {
  const path = `pruningPolicy.rules/${ruleIndex}`;
  assertRecord(ruleValue, path);
  assertExactKeys(ruleValue, ['ruleId', 'operations', 'visibility'], path);
  const operations = requireArrayField(ruleValue, 'operations', path).map(
    (operation, operationIndex) => {
      const parsed = validateExactOperationRef(
        operation,
        `${path}.operations/${operationIndex}`,
      );
      if (parsed.surface !== 'mcp') {
        contractError(
          'CP_CONTRACT_INAPPLICABLE_PRUNING_OPERATION',
          `${path}.operations/${operationIndex} must reference an exact MCP operation because pruningPolicy governs MCP tools/list surfaces.`,
        );
      }
      return parsed;
    },
  );
  if (operations.length === 0) {
    contractError(
      'CP_CONTRACT_EMPTY_OPERATIONS',
      `${path}.operations must not be empty.`,
    );
  }
  return Object.freeze({
    ruleId: requireStringField(ruleValue, 'ruleId', path),
    operations: Object.freeze(operations),
    visibility: requireEnumField(ruleValue, 'visibility', path, [
      'hide_when_scope_evidence_missing',
      'hide_when_role_denied',
      'show_when_statically_served',
    ] as const),
  });
}

export function validatePruningPayload(
  input: unknown,
): ControlPlanePruningPayload {
  assertRecord(input, 'pruningPolicy');
  assertExactKeys(
    input,
    [
      'schemaVersion',
      'fingerprintInputs',
      'identityBinding',
      'surfaces',
      'rules',
    ],
    'pruningPolicy',
  );
  const schemaVersion = requireStringField(
    input,
    'schemaVersion',
    'pruningPolicy',
  );
  if (schemaVersion !== CONTROL_PLANE_PRUNING_SCHEMA_VERSION) {
    contractError(
      'CP_CONTRACT_UNSUPPORTED_MAJOR_VERSION',
      'pruningPolicy schemaVersion is not a supported v1 contract.',
    );
  }
  const fingerprintInputs = validateFingerprintInputs(input);
  const identityBinding = requireEnumField(
    input,
    'identityBinding',
    'pruningPolicy',
    ['effective-role-fingerprint'] as const,
  );
  const surfaces = validatePruningSurfaces(input);
  const rules = requireArrayField(input, 'rules', 'pruningPolicy').map(
    (ruleValue, ruleIndex) => validatePruningRule(ruleValue, ruleIndex),
  );
  assertNoDuplicateValues(
    rules.map((rule) => rule.ruleId),
    'pruningPolicy.rules',
  );
  assertNoDuplicateValues(
    rules.flatMap((rule) =>
      rule.operations.map((operation) =>
        JSON.stringify([
          operation.surface,
          operation.operation,
          operation.action ?? '',
        ]),
      ),
    ),
    'pruningPolicy.rules.operations',
  );
  return Object.freeze({
    schemaVersion: CONTROL_PLANE_PRUNING_SCHEMA_VERSION,
    fingerprintInputs,
    identityBinding,
    surfaces,
    rules: Object.freeze(rules),
  });
}
