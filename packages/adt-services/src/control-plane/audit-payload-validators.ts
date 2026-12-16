/** Runtime validators for bounded centralized control-plane audit payload families. */

import { controlPlaneAuditPayloadSchemaVersion } from './audit-contracts';
import {
  CONTROL_PLANE_AUDIT_PAYLOAD_FAMILIES,
  CONTROL_PLANE_EVIDENCE_CLASSES,
  CONTROL_PLANE_PAYLOAD_FAMILIES,
  CONTROL_PLANE_RUNTIME_SURFACES,
  type ControlPlaneAuditPayloadFamily,
  type ControlPlanePayloadFamily,
} from './types';
import {
  CONTROL_PLANE_AUDIT_BUNDLE_ACTIONS,
  CONTROL_PLANE_AUDIT_OPERATOR_ACTIONS,
  CONTROL_PLANE_AUDIT_PRUNING_ACTIONS,
  CONTROL_PLANE_AUDIT_QUOTA_ACTIONS,
  CONTROL_PLANE_AUDIT_ROLE_ACTIONS,
  CONTROL_PLANE_AUDIT_VALIDATION_ACTIONS,
  type ControlPlaneAuditEventEvidenceClass,
  type ControlPlaneAuditPayload,
} from './audit-payloads';
import {
  assertExactKeys,
  assertPlainDataArray,
  assertRecord,
  contractError,
  requireEnumField,
  requireStringField,
} from './validate-core';
import {
  omitUndefinedProperties,
  optionalBoolean,
  optionalBoundedString,
  optionalDigest,
  optionalReasonCode,
  optionalSafeInteger,
  optionalStringArrayField,
  requireAction,
  requireBooleanField,
  requireBoundedStringField,
  requireDigestField,
} from './audit-validation-core';

function validatePayloadFamily(value: unknown): ControlPlaneAuditPayloadFamily {
  if (
    typeof value !== 'string' ||
    !CONTROL_PLANE_AUDIT_PAYLOAD_FAMILIES.includes(
      value as ControlPlaneAuditPayloadFamily,
    )
  ) {
    contractError(
      'CP_AUDIT_UNSUPPORTED_PAYLOAD_FAMILY',
      'payloadFamily is outside the control-plane audit family set.',
    );
  }
  return value as ControlPlaneAuditPayloadFamily;
}

function validatePayloadBase(
  input: Record<string, unknown>,
  path: string,
): {
  readonly family: ControlPlaneAuditPayloadFamily;
  readonly evidenceClass: ControlPlaneAuditEventEvidenceClass;
} {
  const family = validatePayloadFamily(input.payloadFamily);
  const expectedVersion = controlPlaneAuditPayloadSchemaVersion(family);
  if (input.schemaVersion !== expectedVersion) {
    contractError(
      'CP_AUDIT_UNSUPPORTED_PAYLOAD_VERSION',
      `${path}.schemaVersion does not match the supported v1 payload family contract.`,
    );
  }
  const evidenceClass = requireEnumField(input, 'evidenceClass', path, [
    ...CONTROL_PLANE_EVIDENCE_CLASSES,
    'local_runtime',
  ] as const);
  return { family, evidenceClass };
}

function validateCommonDigestFields(
  input: Record<string, unknown>,
  path: string,
): void {
  for (const key of [
    'bundleDigest',
    'reportDigest',
    'principalDigest',
    'bucketKeyDigest',
    'applicabilityDigest',
    'reconciliationDigest',
    'fingerprint',
    'projectionInputDigest',
    'staticPolicyDigest',
    'effectiveRoleFingerprint',
    'nonClaimsDigest',
    'actorDigest',
  ]) {
    optionalDigest(input, key, path);
  }
}

function validateBundleRuntimeTruth(input: Record<string, unknown>): void {
  const mutatedRuntime = optionalBoolean(
    input,
    'mutatedRuntime',
    'auditPayload',
  );
  const runtimeAction = [
    'activation',
    'rejection',
    'rollback_rehearsal',
  ].includes(input.action as string);
  if (!runtimeAction) return;
  requireDigestField(input, 'reportDigest', 'auditPayload');
  if (mutatedRuntime === undefined) {
    contractError(
      'CP_AUDIT_MUTATION_TRUTH_REQUIRED',
      'Runtime bundle audit evidence must explicitly state whether runtime state mutated.',
    );
  }
  if (input.action === 'activation' && mutatedRuntime !== true) {
    contractError(
      'CP_AUDIT_ACTIVATION_MUTATION_CONTRADICTION',
      'Successful activation evidence must not hide runtime mutation.',
    );
  }
  if (input.action !== 'activation' && mutatedRuntime !== false) {
    contractError(
      'CP_AUDIT_NON_ACTIVATION_MUTATION_CONTRADICTION',
      'Rejection and rollback rehearsal evidence must remain non-mutating.',
    );
  }
}

function requireRollbackRehearsalMockEvidence(
  input: Record<string, unknown>,
): void {
  if (input.action === 'rollback_rehearsal' && input.evidenceClass !== 'mock') {
    contractError(
      'CP_AUDIT_STATUS_EVIDENCE_CONTRADICTION',
      'Rollback rehearsal audit evidence requires explicit mock evidence.',
    );
  }
}

function validateBundleStatusConsistency(input: Record<string, unknown>): void {
  const rehearsalEvidence = input.status === 'mock';
  const rollbackRehearsal = input.action === 'rollback_rehearsal';
  if (rollbackRehearsal !== rehearsalEvidence) {
    contractError(
      'CP_AUDIT_STATUS_EVIDENCE_CONTRADICTION',
      'Bundle audit status must match real versus rehearsal evidence semantics.',
    );
  }
  requireRollbackRehearsalMockEvidence(input);
}

function validateBundlePayload(input: Record<string, unknown>): void {
  assertExactKeys(
    input,
    [
      'schemaVersion',
      'payloadFamily',
      'action',
      'evidenceClass',
      'status',
      'bundleId',
      'generation',
      'bundleDigest',
      'reportDigest',
      'rejectionCode',
      'mutatedRuntime',
    ],
    'auditPayload',
  );
  validatePayloadBase(input, 'auditPayload');
  requireAction(input, 'auditPayload', CONTROL_PLANE_AUDIT_BUNDLE_ACTIONS);
  requireEnumField(input, 'status', 'auditPayload', [
    'success',
    'failure',
    'mock',
  ] as const);
  optionalBoundedString(input, 'bundleId', 'auditPayload');
  optionalSafeInteger(input, 'generation', 'auditPayload', 1);
  optionalReasonCode(input, 'rejectionCode', 'auditPayload');
  validateCommonDigestFields(input, 'auditPayload');
  validateBundleRuntimeTruth(input);
  validateBundleStatusConsistency(input);
}

function validateUnwiredSemantics(
  input: Record<string, unknown>,
  wired: boolean,
  familyLabel: string,
): void {
  const validWiredEvidence = [
    wired,
    input.action !== 'unwired',
    input.outcome !== 'unwired',
  ].every(Boolean);
  const validUnwiredEvidence = [
    !wired,
    input.action === 'unwired',
    input.outcome === 'unwired',
  ].every(Boolean);
  if (![validWiredEvidence, validUnwiredEvidence].some(Boolean)) {
    contractError(
      'CP_AUDIT_UNWIRED_EVIDENCE_CONTRADICTION',
      `Unwired ${familyLabel} evidence must use explicit unwired semantics.`,
    );
  }
}

function validateRoleDecisionConsistency(input: Record<string, unknown>): void {
  if (input.action === 'use_decision' && input.decision === undefined) {
    contractError(
      'CP_AUDIT_ROLE_DECISION_REQUIRED',
      'Role use-decision audit evidence requires an explicit allow/deny decision.',
    );
  }
  if (input.action !== 'use_decision' && input.decision !== undefined) {
    contractError(
      'CP_AUDIT_ROLE_DECISION_CONTRADICTION',
      'Only role use-decision audit evidence may carry an allow/deny decision.',
    );
  }
}

function validateRolePayload(input: Record<string, unknown>): void {
  assertExactKeys(
    input,
    [
      'schemaVersion',
      'payloadFamily',
      'action',
      'evidenceClass',
      'wired',
      'outcome',
      'assignmentId',
      'operationId',
      'generation',
      'roleId',
      'principalDigest',
      'decision',
      'reasonCode',
    ],
    'auditPayload',
  );
  validatePayloadBase(input, 'auditPayload');
  requireAction(input, 'auditPayload', CONTROL_PLANE_AUDIT_ROLE_ACTIONS);
  const wired = requireBooleanField(input, 'wired', 'auditPayload');
  optionalEnumFieldOutcome(input, ['success', 'failure', 'unwired'] as const);
  optionalEnumFieldOutcome(input, ['allow', 'deny'] as const, 'decision');
  optionalBoundedString(input, 'assignmentId', 'auditPayload');
  optionalBoundedString(input, 'operationId', 'auditPayload');
  optionalBoundedString(input, 'roleId', 'auditPayload');
  optionalSafeInteger(input, 'generation', 'auditPayload', 1);
  optionalReasonCode(input, 'reasonCode', 'auditPayload');
  validateCommonDigestFields(input, 'auditPayload');
  validateUnwiredSemantics(input, wired, 'role-assignment');
  if (wired && input.outcome === undefined) {
    contractError(
      'CP_AUDIT_OUTCOME_REQUIRED',
      'Wired role-assignment evidence requires an explicit outcome.',
    );
  }
  validateRoleDecisionConsistency(input);
}

function optionalEnumFieldOutcome(
  input: Record<string, unknown>,
  allowed: readonly string[],
  key = 'outcome',
): void {
  const value = Object.getOwnPropertyDescriptor(input, key)?.value;
  if (value === undefined) return;
  if (typeof value !== 'string' || !allowed.includes(value)) {
    contractError(
      'CP_AUDIT_UNSUPPORTED_ENUM_VALUE',
      `auditPayload.${key} is outside the supported v1 value set.`,
    );
  }
}

function validateQuotaEnumFields(input: Record<string, unknown>): void {
  optionalEnumFieldOutcome(
    input,
    ['invocation_dispatch', 'sap_network_start', 'mutation_dispatch'] as const,
    'admissionKind',
  );
  optionalEnumFieldOutcome(input, ['allow', 'deny'] as const, 'decision');
  optionalEnumFieldOutcome(
    input,
    [
      'committed',
      'voided',
      'not_voided',
      'unavailable',
      'expired_unreconciled',
    ] as const,
    'reservationOutcome',
  );
  optionalEnumFieldOutcome(
    input,
    ['process-local-exact', 'mock-distributed-reference'] as const,
    'storeEvidenceKind',
  );
  optionalEnumFieldOutcome(
    input,
    ['local_runtime', 'mock'] as const,
    'storeEvidenceClass',
  );
}

function validateQuotaScalarFields(input: Record<string, unknown>): void {
  optionalReasonCode(input, 'reasonCode', 'auditPayload');
  optionalBoundedString(input, 'reservationId', 'auditPayload');
  optionalBoundedString(input, 'dimension', 'auditPayload');
  optionalBoundedString(input, 'profileId', 'auditPayload');
  optionalSafeInteger(input, 'cost', 'auditPayload', 1);
  optionalSafeInteger(input, 'limit', 'auditPayload', 1);
  optionalSafeInteger(input, 'usageBefore', 'auditPayload', 0);
  optionalSafeInteger(input, 'reconciliationCount', 'auditPayload', 0);
}

function validateEnumArrayField(
  input: Record<string, unknown>,
  key: 'accountingModes' | 'enforcementEvidence',
  allowed: readonly string[],
): void {
  const values = optionalStringArrayField(input, key, 'auditPayload');
  if (!values) return;
  if (values.some((value) => !allowed.includes(value))) {
    contractError(
      'CP_AUDIT_UNSUPPORTED_ENUM_VALUE',
      `auditPayload.${key} is outside the supported v1 value set.`,
    );
  }
}

function validateQuotaEnumArrayFields(input: Record<string, unknown>): void {
  validateEnumArrayField(input, 'accountingModes', [
    'strict_governed',
    'bounded_local_approximation',
    'disabled',
  ]);
  validateEnumArrayField(input, 'enforcementEvidence', [
    'process_local_exact',
    'bounded_local_approximation',
    'mock_distributed_reference',
  ]);
}

function requireQuotaFieldsPresent(input: {
  readonly missing: readonly boolean[];
  readonly code: string;
  readonly message: string;
}): void {
  if (input.missing.some(Boolean)) {
    contractError(input.code, input.message);
  }
}

function validateQuotaActionConsistency(input: Record<string, unknown>): void {
  const action = input.action as string;
  const admissionDecisionAction = [
    'invocation_admission',
    'mutation_reservation',
    'network_start_admission',
    'strict_failure',
    'approximate_mode_usage',
    'overage',
  ].includes(action);
  if (admissionDecisionAction) {
    requireQuotaFieldsPresent({
      missing: [
        input.admissionKind === undefined,
        input.decision === undefined,
      ],
      code: 'CP_AUDIT_QUOTA_DECISION_REQUIRED',
      message:
        'Quota admission audit evidence requires explicit admission kind and decision.',
    });
  }
  const reservationAction = ['reservation_commit', 'reservation_void'].includes(
    action,
  );
  if (reservationAction) {
    requireQuotaFieldsPresent({
      missing: [
        input.reservationId === undefined,
        input.reservationOutcome === undefined,
      ],
      code: 'CP_AUDIT_QUOTA_RESERVATION_REQUIRED',
      message:
        'Quota reservation audit evidence requires reservation identity and outcome.',
    });
  }
  if (action === 'reservation_reconciliation') {
    requireQuotaFieldsPresent({
      missing: [
        input.reconciliationCount === undefined,
        input.reconciliationDigest === undefined,
      ],
      code: 'CP_AUDIT_QUOTA_RECONCILIATION_REQUIRED',
      message:
        'Quota reconciliation audit evidence requires bounded count and digest evidence.',
    });
  }
}

function validateQuotaPayload(input: Record<string, unknown>): void {
  assertExactKeys(
    input,
    [
      'schemaVersion',
      'payloadFamily',
      'action',
      'evidenceClass',
      'admissionKind',
      'decision',
      'reasonCode',
      'reservationId',
      'reservationOutcome',
      'dimension',
      'profileId',
      'cost',
      'limit',
      'usageBefore',
      'bucketKeyDigest',
      'storeEvidenceKind',
      'storeEvidenceClass',
      'accountingModes',
      'enforcementEvidence',
      'applicabilityDigest',
      'reconciliationCount',
      'reconciliationDigest',
    ],
    'auditPayload',
  );
  validatePayloadBase(input, 'auditPayload');
  requireAction(input, 'auditPayload', CONTROL_PLANE_AUDIT_QUOTA_ACTIONS);
  validateQuotaEnumFields(input);
  validateQuotaScalarFields(input);
  validateQuotaEnumArrayFields(input);
  validateQuotaActionConsistency(input);
  validateCommonDigestFields(input, 'auditPayload');
}

function validatePruningPayload(input: Record<string, unknown>): void {
  assertExactKeys(
    input,
    [
      'schemaVersion',
      'payloadFamily',
      'action',
      'evidenceClass',
      'fingerprint',
      'runtimeSurface',
      'authorityStatus',
      'projectionInputDigest',
      'staticPolicyDigest',
      'effectiveRoleFingerprint',
    ],
    'auditPayload',
  );
  validatePayloadBase(input, 'auditPayload');
  requireAction(input, 'auditPayload', CONTROL_PLANE_AUDIT_PRUNING_ACTIONS);
  requireEnumField(
    input,
    'runtimeSurface',
    'auditPayload',
    CONTROL_PLANE_RUNTIME_SURFACES,
  );
  requireEnumField(input, 'authorityStatus', 'auditPayload', [
    'current',
    'expired_or_missing',
    'safe_baseline',
  ] as const);
  requireDigestField(input, 'fingerprint', 'auditPayload');
  requireDigestField(input, 'projectionInputDigest', 'auditPayload');
  validateCommonDigestFields(input, 'auditPayload');
}

function validateArtifactEvidence(value: unknown, path: string): void {
  assertRecord(value, path);
  assertExactKeys(
    value,
    ['artifactType', 'generation', 'digest', 'schemaVersion'],
    path,
  );
  const artifactType = requireStringField(value, 'artifactType', path);
  const validArtifactType = [
    artifactType === 'bundle',
    CONTROL_PLANE_PAYLOAD_FAMILIES.includes(
      artifactType as ControlPlanePayloadFamily,
    ),
  ].some(Boolean);
  if (!validArtifactType) {
    contractError(
      'CP_AUDIT_UNSUPPORTED_ARTIFACT_TYPE',
      `${path}.artifactType is outside the control-plane artifact set.`,
    );
  }
  const generation = optionalSafeInteger(value, 'generation', path, 1);
  if (generation === undefined) {
    contractError(
      'CP_AUDIT_EXPECTED_SAFE_INTEGER',
      `${path}.generation is required.`,
    );
  }
  requireDigestField(value, 'digest', path);
  requireBoundedStringField(value, 'schemaVersion', path);
}

function validateValidationArtifacts(input: Record<string, unknown>): void {
  const artifacts = Object.getOwnPropertyDescriptor(
    input,
    'artifactEvidence',
  )?.value;
  if (!Array.isArray(artifacts) || artifacts.length > 16) {
    contractError(
      'CP_AUDIT_ARRAY_BOUND_EXCEEDED',
      'auditPayload.artifactEvidence must be a bounded array.',
    );
  }
  assertPlainDataArray(artifacts, 'auditPayload.artifactEvidence');
  artifacts.forEach((artifact, index) => {
    validateArtifactEvidence(
      artifact,
      `auditPayload.artifactEvidence/${index}`,
    );
  });
}

function validateFailedCheckCodes(input: Record<string, unknown>): void {
  const failed = optionalStringArrayField(
    input,
    'failedCheckCodes',
    'auditPayload',
  );
  if (failed === undefined) {
    contractError(
      'CP_AUDIT_EXPECTED_ARRAY',
      'auditPayload.failedCheckCodes is required.',
    );
  }
}

function validationFailureEvidencePresent(
  input: Record<string, unknown>,
): boolean {
  const counts = Object.getOwnPropertyDescriptor(input, 'checkStatusCounts')
    ?.value as { readonly fail?: unknown } | undefined;
  const failedCheckCodes = Object.getOwnPropertyDescriptor(
    input,
    'failedCheckCodes',
  )?.value;
  const failureCount = typeof counts?.fail === 'number' ? counts.fail : 0;
  const failureCodeCount = Array.isArray(failedCheckCodes)
    ? failedCheckCodes.length
    : 0;
  return failureCount > 0 || failureCodeCount > 0;
}

function requirePassingValidationWithoutFailureEvidence(
  input: Record<string, unknown>,
): void {
  if (input.status !== 'pass') return;
  if (!validationFailureEvidencePresent(input)) return;
  contractError(
    'CP_AUDIT_STATUS_EVIDENCE_CONTRADICTION',
    'Passing deployment-validation evidence must not contain contradictory failure evidence.',
  );
}

function validateCheckStatusCounts(input: Record<string, unknown>): void {
  const counts = Object.getOwnPropertyDescriptor(
    input,
    'checkStatusCounts',
  )?.value;
  assertRecord(counts, 'auditPayload.checkStatusCounts');
  assertExactKeys(
    counts,
    ['pass', 'fail', 'unenforced'],
    'auditPayload.checkStatusCounts',
  );
  for (const key of ['pass', 'fail', 'unenforced']) {
    if (
      optionalSafeInteger(counts, key, 'auditPayload.checkStatusCounts', 0) ===
      undefined
    ) {
      contractError(
        'CP_AUDIT_EXPECTED_SAFE_INTEGER',
        `auditPayload.checkStatusCounts.${key} is required.`,
      );
    }
  }
}

function validateValidationPayload(input: Record<string, unknown>): void {
  assertExactKeys(
    input,
    [
      'schemaVersion',
      'payloadFamily',
      'action',
      'evidenceClass',
      'status',
      'reportDigest',
      'artifactEvidence',
      'failedCheckCodes',
      'checkStatusCounts',
      'nonClaimsDigest',
      'environmentFingerprint',
    ],
    'auditPayload',
  );
  validatePayloadBase(input, 'auditPayload');
  requireAction(input, 'auditPayload', CONTROL_PLANE_AUDIT_VALIDATION_ACTIONS);
  requireEnumField(input, 'status', 'auditPayload', [
    'pass',
    'fail',
    'unenforced',
  ] as const);
  requireRollbackRehearsalMockEvidence(input);
  requireDigestField(input, 'reportDigest', 'auditPayload');
  requireDigestField(input, 'nonClaimsDigest', 'auditPayload');
  validateValidationArtifacts(input);
  validateFailedCheckCodes(input);
  validateCheckStatusCounts(input);
  requirePassingValidationWithoutFailureEvidence(input);
  optionalBoundedString(input, 'environmentFingerprint', 'auditPayload');
}

function validateOperatorPayload(input: Record<string, unknown>): void {
  assertExactKeys(
    input,
    [
      'schemaVersion',
      'payloadFamily',
      'action',
      'evidenceClass',
      'wired',
      'outcome',
      'actorDigest',
      'operationId',
      'reasonCode',
    ],
    'auditPayload',
  );
  validatePayloadBase(input, 'auditPayload');
  requireAction(input, 'auditPayload', CONTROL_PLANE_AUDIT_OPERATOR_ACTIONS);
  const wired = requireBooleanField(input, 'wired', 'auditPayload');
  if (Object.getOwnPropertyDescriptor(input, 'outcome')?.value === undefined) {
    contractError(
      'CP_AUDIT_UNSUPPORTED_ENUM_VALUE',
      'auditPayload.outcome is required.',
    );
  }
  optionalEnumFieldOutcome(input, ['success', 'failure', 'unwired'] as const);
  optionalBoundedString(input, 'operationId', 'auditPayload');
  optionalReasonCode(input, 'reasonCode', 'auditPayload');
  validateCommonDigestFields(input, 'auditPayload');
  validateUnwiredSemantics(input, wired, 'operator-administration');
}

/** Strictly validate one bounded control-plane audit payload. */
export function validateControlPlaneAuditPayload(
  input: unknown,
): ControlPlaneAuditPayload {
  assertRecord(input, 'auditPayload');
  const family = validatePayloadFamily(input.payloadFamily);
  if (family === 'bundle-lifecycle') validateBundlePayload(input);
  if (family === 'role-assignment') validateRolePayload(input);
  if (family === 'quota-accounting') validateQuotaPayload(input);
  if (family === 'dynamic-pruning') validatePruningPayload(input);
  if (family === 'deployment-validation') validateValidationPayload(input);
  if (family === 'operator-administration') validateOperatorPayload(input);
  return Object.freeze(
    omitUndefinedProperties(input),
  ) as unknown as ControlPlaneAuditPayload;
}
