import {
  CONTROL_PLANE_DEPLOYMENT_VALIDATION_EVIDENCE_CLASSES,
  CONTROL_PLANE_DEPLOYMENT_VALIDATION_STAGE_STATUSES,
  CONTROL_PLANE_DEPLOYMENT_VALIDATION_STAGES,
  CONTROL_PLANE_DEPLOYMENT_VALIDATION_WORKFLOW_SCHEMA_VERSION,
} from './deployment-validation-types';
import {
  CONTROL_PLANE_BUNDLE_SCHEMA_VERSION,
  CONTROL_PLANE_PAYLOAD_SCHEMA_VERSIONS,
  CONTROL_PLANE_PAYLOAD_FAMILIES,
  CONTROL_PLANE_VALIDATION_REPORT_SCHEMA_VERSION,
  CONTROL_PLANE_VALIDATION_STATUSES,
  type ControlPlanePayloadFamily,
} from './types';
import {
  assertExactKeys,
  assertPlainDataArray,
  assertRecord,
  contractError,
  ownFieldValue,
  parseIsoTimestamp,
  requireEnumField,
  requirePositiveIntegerField,
  requireTimestampField,
} from './validate-core';
import { CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS } from './audit-contracts';

const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
const MACHINE_CODE_PATTERN = /^[A-Z][A-Z0-9_]{2,127}$/;
const MAX_REPORT_ITEMS = 32;
const MAX_REPORT_STRING = 512;
const CHECK_EVIDENCE_CLASSES = Object.freeze([
  'static',
  'unit',
  'mock',
  'deployment_rehearsal',
] as const);

function workflowError(code: string, message: string): never {
  contractError(code, message);
}

function positiveSafeInteger(value: unknown): boolean {
  if (typeof value !== 'number') return false;
  if (!Number.isSafeInteger(value)) return false;
  return value >= 1;
}

function hasControlCharacters(value: string): boolean {
  return [...value].some((character) => (character.codePointAt(0) ?? 32) < 32);
}

function operatorSafeReportString(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value.trim() === '') return false;
  if (value.length > MAX_REPORT_STRING) return false;
  if (value.includes('://')) return false;
  return !hasControlCharacters(value);
}

function requireDigestValue(value: unknown, path: string): string {
  if (typeof value !== 'string' || !SHA256_HEX_PATTERN.test(value)) {
    workflowError(
      'CP_WORKFLOW_REPORT_EXPECTED_SHA256_DIGEST',
      `${path} must be a lowercase SHA-256 hex digest.`,
    );
  }
  return value;
}

function optionalDigestField(
  input: Record<string, unknown>,
  key: string,
  path: string,
): string | undefined {
  const value = ownFieldValue(input, key);
  if (value === undefined) return undefined;
  return requireDigestValue(value, `${path}.${key}`);
}

function requireMachineCode(value: unknown, path: string): string {
  if (typeof value !== 'string' || !MACHINE_CODE_PATTERN.test(value)) {
    workflowError(
      'CP_WORKFLOW_REPORT_INVALID_FAILURE_CODE',
      `${path} must be a bounded uppercase machine classification code.`,
    );
  }
  return value;
}

function requireBoundedReportString(value: unknown, path: string): string {
  if (!operatorSafeReportString(value)) {
    workflowError(
      'CP_WORKFLOW_REPORT_UNSAFE_STRING',
      `${path} must be bounded operator-safe text without URLs or control characters.`,
    );
  }
  return value;
}

function requireBooleanField(
  input: Record<string, unknown>,
  key: string,
  path: string,
): boolean {
  const value = ownFieldValue(input, key);
  if (typeof value !== 'boolean') {
    workflowError(
      'CP_WORKFLOW_REPORT_EXPECTED_BOOLEAN',
      `${path}.${key} must be a boolean.`,
    );
  }
  return value;
}

function validateStringArray(
  value: unknown,
  path: string,
  machineCodes = false,
): void {
  assertPlainDataArray(value, path);
  if (value.length > MAX_REPORT_ITEMS) {
    workflowError(
      'CP_WORKFLOW_REPORT_ARRAY_BOUND_EXCEEDED',
      `${path} exceeds the workflow report collection bound.`,
    );
  }
  for (const [index, item] of value.entries()) {
    if (machineCodes) requireMachineCode(item, `${path}/${index}`);
    else requireBoundedReportString(item, `${path}/${index}`);
  }
}

export function validateExactFixedStrings(
  value: unknown,
  expected: readonly string[],
  path: string,
): void {
  validateStringArray(value, path);
  const items = value as readonly unknown[];
  if (
    items.length !== expected.length ||
    expected.some((item, index) => items.at(index) !== item)
  ) {
    workflowError(
      'CP_WORKFLOW_REPORT_FIXED_TEXT_MISMATCH',
      `${path} must exactly match the fixed v1 caveats/non-claims evidence text.`,
    );
  }
}

function validateArtifact(input: unknown, path: string): void {
  assertRecord(input, path);
  assertExactKeys(
    input,
    ['artifactType', 'generation', 'digest', 'schemaVersion'],
    path,
  );
  const artifactType = requireEnumField(input, 'artifactType', path, [
    'bundle',
    ...CONTROL_PLANE_PAYLOAD_FAMILIES,
  ] as const);
  requirePositiveIntegerField(input, 'generation', path);
  requireDigestValue(ownFieldValue(input, 'digest'), `${path}.digest`);
  const schemaVersion = ownFieldValue(input, 'schemaVersion');
  const expected =
    artifactType === 'bundle'
      ? CONTROL_PLANE_BUNDLE_SCHEMA_VERSION
      : CONTROL_PLANE_PAYLOAD_SCHEMA_VERSIONS[
          artifactType as ControlPlanePayloadFamily
        ];
  if (schemaVersion !== expected) {
    workflowError(
      'CP_WORKFLOW_REPORT_ARTIFACT_SCHEMA_MISMATCH',
      `${path}.schemaVersion does not match the strict artifact contract version.`,
    );
  }
}

function validateArtifacts(value: unknown, path: string): void {
  assertPlainDataArray(value, path);
  if (value.length > 16) {
    workflowError(
      'CP_WORKFLOW_REPORT_ARRAY_BOUND_EXCEEDED',
      `${path} exceeds the artifact evidence bound.`,
    );
  }
  for (const [index, artifact] of value.entries()) {
    validateArtifact(artifact, `${path}/${index}`);
  }
}

function validateCheck(input: unknown, path: string): void {
  assertRecord(input, path);
  assertExactKeys(input, ['code', 'status', 'message', 'evidenceClass'], path);
  requireMachineCode(ownFieldValue(input, 'code'), `${path}.code`);
  requireEnumField(input, 'status', path, CONTROL_PLANE_VALIDATION_STATUSES);
  requireEnumField(input, 'evidenceClass', path, CHECK_EVIDENCE_CLASSES);
  requireBoundedReportString(
    ownFieldValue(input, 'message'),
    `${path}.message`,
  );
}

function validateChecks(value: unknown, path: string): void {
  assertPlainDataArray(value, path);
  if (value.length > MAX_REPORT_ITEMS) {
    workflowError(
      'CP_WORKFLOW_REPORT_ARRAY_BOUND_EXCEEDED',
      `${path} exceeds the workflow check bound.`,
    );
  }
  for (const [index, check] of value.entries()) {
    validateCheck(check, `${path}/${index}`);
  }
}

function validateAuditErrorCode(
  input: Record<string, unknown>,
  path: string,
): void {
  if (ownFieldValue(input, 'errorCode') === undefined) return;
  requireEnumField(input, 'errorCode', path, [
    'CP_AUDIT_LOCAL_CAPTURE_FAILED',
    'CP_AUDIT_CAPTURE_EXCEPTION',
  ] as const);
}

function validateAuditCaptureConsistency(
  input: Record<string, unknown>,
  path: string,
): void {
  if (input.status !== 'captured') return;
  if (ownFieldValue(input, 'errorCode') === undefined) return;
  workflowError(
    'CP_WORKFLOW_REPORT_AUDIT_CAPTURE_CONTRADICTION',
    `${path} cannot be captured while carrying capture failure evidence.`,
  );
}

function validateAuditCapture(input: unknown, path: string): void {
  assertRecord(input, path);
  assertExactKeys(input, ['status', 'errorCode'], path);
  requireEnumField(input, 'status', path, [
    'captured',
    'capture-failed',
  ] as const);
  validateAuditErrorCode(input, path);
  validateAuditCaptureConsistency(input, path);
}

function validateStageAuditCapture(value: unknown, path: string): void {
  if (value === undefined) return;
  assertPlainDataArray(value, `${path}.auditCapture`);
  if (value.length > 8) {
    workflowError(
      'CP_WORKFLOW_REPORT_ARRAY_BOUND_EXCEEDED',
      `${path}.auditCapture exceeds the workflow audit evidence bound.`,
    );
  }
  for (const [index, item] of value.entries()) {
    validateAuditCapture(item, `${path}.auditCapture/${index}`);
  }
}

function validateStageShape(input: unknown, path: string): void {
  assertRecord(input, path);
  assertExactKeys(
    input,
    [
      'stage',
      'status',
      'evidenceClass',
      'validationReportDigest',
      'validationReportStatus',
      'artifacts',
      'checks',
      'failureCodes',
      'auditCapture',
    ],
    path,
  );
  requireEnumField(
    input,
    'stage',
    path,
    CONTROL_PLANE_DEPLOYMENT_VALIDATION_STAGES,
  );
  requireEnumField(
    input,
    'status',
    path,
    CONTROL_PLANE_DEPLOYMENT_VALIDATION_STAGE_STATUSES,
  );
  requireEnumField(
    input,
    'evidenceClass',
    path,
    CONTROL_PLANE_DEPLOYMENT_VALIDATION_EVIDENCE_CLASSES,
  );
  optionalDigestField(input, 'validationReportDigest', path);
  if (ownFieldValue(input, 'validationReportStatus') !== undefined) {
    requireEnumField(input, 'validationReportStatus', path, [
      'pass',
      'fail',
    ] as const);
  }
  validateArtifacts(ownFieldValue(input, 'artifacts'), `${path}.artifacts`);
  validateChecks(ownFieldValue(input, 'checks'), `${path}.checks`);
  validateStringArray(
    ownFieldValue(input, 'failureCodes'),
    `${path}.failureCodes`,
    true,
  );
  validateStageAuditCapture(ownFieldValue(input, 'auditCapture'), path);
}

function stageCheckRecords(
  input: Record<string, unknown>,
): readonly Record<string, unknown>[] {
  return ownFieldValue(input, 'checks') as readonly Record<string, unknown>[];
}

function stageFailureCodes(input: Record<string, unknown>): readonly string[] {
  return ownFieldValue(input, 'failureCodes') as readonly string[];
}

function stageFailedCheckCodes(
  input: Record<string, unknown>,
): readonly string[] {
  return stageCheckRecords(input)
    .filter((check) => check.status === 'fail')
    .map((check) => check.code as string);
}

function validateUniqueFailureCodes(
  failureCodes: readonly string[],
  path: string,
): void {
  if (new Set(failureCodes).size === failureCodes.length) return;
  workflowError(
    'CP_WORKFLOW_REPORT_STAGE_CONTRADICTION',
    `${path}.failureCodes must not contain duplicate classifications.`,
  );
}

function validateFailureCodesComplete(input: {
  readonly failureCodes: readonly string[];
  readonly failedCheckCodes: readonly string[];
  readonly path: string;
}): void {
  const missing = input.failedCheckCodes.some(
    (code) => !input.failureCodes.includes(code),
  );
  if (!missing) return;
  workflowError(
    'CP_WORKFLOW_REPORT_STAGE_CONTRADICTION',
    `${input.path}.failureCodes must include every failed check classification.`,
  );
}

const OPTIONAL_AUDIT_UNENFORCED_CODES = Object.freeze([
  'CP_WORKFLOW_AUDIT_CAPTURE_NOT_CONFIGURED',
  'CP_WORKFLOW_AUDIT_CAPTURE_FAILED',
] as const);

function invalidUnenforcedPassEvidence(
  input: Record<string, unknown>,
  status: string,
): boolean {
  if (status !== 'pass') return false;
  return stageCheckRecords(input).some(
    (check) =>
      check.status === 'unenforced' &&
      !OPTIONAL_AUDIT_UNENFORCED_CODES.includes(
        check.code as (typeof OPTIONAL_AUDIT_UNENFORCED_CODES)[number],
      ),
  );
}

function validateNonFailureStageEvidence(input: {
  readonly stage: Record<string, unknown>;
  readonly status: string;
  readonly failureCodes: readonly string[];
  readonly failedCheckCodes: readonly string[];
  readonly path: string;
}): void {
  if (input.status === 'fail') return;
  if (invalidUnenforcedPassEvidence(input.stage, input.status)) {
    workflowError(
      'CP_WORKFLOW_REPORT_STAGE_CONTRADICTION',
      `${input.path} cannot pass while required evidence is unenforced.`,
    );
  }
  if (input.failedCheckCodes.length > 0) {
    workflowError(
      'CP_WORKFLOW_REPORT_STAGE_CONTRADICTION',
      `${input.path} cannot be pass/unenforced while carrying failed checks.`,
    );
  }
  if (input.failureCodes.length === 0) return;
  workflowError(
    'CP_WORKFLOW_REPORT_STAGE_CONTRADICTION',
    `${input.path} cannot be pass/unenforced/not_run while carrying failure classifications.`,
  );
}

function validateFailedStageEvidence(input: {
  readonly status: string;
  readonly failedCheckCodes: readonly string[];
  readonly path: string;
}): void {
  if (input.status !== 'fail') return;
  if (input.failedCheckCodes.length > 0) return;
  workflowError(
    'CP_WORKFLOW_REPORT_STAGE_CONTRADICTION',
    `${input.path} cannot fail without a failed check classification.`,
  );
}

function notRunCarriesEvidence(input: Record<string, unknown>): boolean {
  if (stageCheckRecords(input).length > 0) return true;
  const artifacts = ownFieldValue(input, 'artifacts') as readonly unknown[];
  if (artifacts.length > 0) return true;
  if (ownFieldValue(input, 'validationReportDigest') !== undefined) return true;
  const capture = ownFieldValue(input, 'auditCapture');
  if (!Array.isArray(capture)) return false;
  return capture.length > 0;
}

function validateNotRunStageEvidence(
  input: Record<string, unknown>,
  status: string,
  path: string,
): void {
  if (status !== 'not_run') return;
  if (!notRunCarriesEvidence(input)) return;
  workflowError(
    'CP_WORKFLOW_REPORT_STAGE_CONTRADICTION',
    `${path} cannot be not_run while carrying validation, artifact, check, or capture evidence.`,
  );
}

function validateWrappedReportConsistency(
  input: Record<string, unknown>,
  status: string,
  path: string,
): void {
  const digest = ownFieldValue(input, 'validationReportDigest');
  const wrappedStatus = ownFieldValue(input, 'validationReportStatus');
  if ((digest === undefined) !== (wrappedStatus === undefined)) {
    workflowError(
      'CP_WORKFLOW_REPORT_STAGE_CONTRADICTION',
      `${path} wrapped validation report digest/status must be present or absent together.`,
    );
  }
  if (wrappedStatus !== 'fail') return;
  if (status === 'fail') return;
  workflowError(
    'CP_WORKFLOW_REPORT_STAGE_CONTRADICTION',
    `${path} cannot wrap a failed validation report without failing the stage.`,
  );
}

const AUDIT_CAPTURE_CHECK_CODES = Object.freeze([
  'CP_WORKFLOW_AUDIT_CAPTURE_CAPTURED',
  'CP_WORKFLOW_AUDIT_CAPTURE_FAILED',
  'CP_WORKFLOW_AUDIT_CAPTURE_NOT_CONFIGURED',
] as const);

function stageAuditCaptureRecords(
  input: Record<string, unknown>,
): readonly Record<string, unknown>[] {
  const capture = ownFieldValue(input, 'auditCapture');
  if (!Array.isArray(capture)) return Object.freeze([]);
  return capture as readonly Record<string, unknown>[];
}

function auditCaptureEvidenceMatchesCheck(input: {
  readonly code: string;
  readonly checkStatus: unknown;
  readonly capture: readonly Record<string, unknown>[];
}): boolean {
  if (input.code === 'CP_WORKFLOW_AUDIT_CAPTURE_CAPTURED') {
    return (
      input.checkStatus === 'pass' &&
      input.capture.length > 0 &&
      input.capture.every((item) => item.status === 'captured')
    );
  }
  if (input.code === 'CP_WORKFLOW_AUDIT_CAPTURE_FAILED') {
    return (
      input.checkStatus === 'unenforced' &&
      input.capture.some((item) => item.status === 'capture-failed')
    );
  }
  return input.checkStatus === 'unenforced' && input.capture.length === 0;
}

function validateAuditStateEvidence(
  input: Record<string, unknown>,
  status: string,
  path: string,
): void {
  if (status === 'not_run') return;
  const auditChecks = stageCheckRecords(input).filter((check) =>
    AUDIT_CAPTURE_CHECK_CODES.includes(
      check.code as (typeof AUDIT_CAPTURE_CHECK_CODES)[number],
    ),
  );
  if (input.stage === 'activation_gate') {
    if (
      auditChecks.length === 0 &&
      stageAuditCaptureRecords(input).length === 0
    )
      return;
    workflowError(
      'CP_WORKFLOW_REPORT_STAGE_CONTRADICTION',
      `${path} cannot carry audit capture evidence because activation-gate evaluation has no deployment-validation audit action.`,
    );
  }
  if (auditChecks.length !== 1) {
    workflowError(
      'CP_WORKFLOW_REPORT_STAGE_CONTRADICTION',
      `${path} must carry exactly one explicit workflow audit capture state check.`,
    );
  }
  const check = auditChecks[0] as Record<string, unknown>;
  if (
    auditCaptureEvidenceMatchesCheck({
      code: check.code as string,
      checkStatus: check.status,
      capture: stageAuditCaptureRecords(input),
    })
  ) {
    return;
  }
  workflowError(
    'CP_WORKFLOW_REPORT_STAGE_CONTRADICTION',
    `${path} audit capture state contradicts its capture evidence.`,
  );
}

function validateStageConsistency(
  input: Record<string, unknown>,
  path: string,
): void {
  const status = ownFieldValue(input, 'status') as string;
  const failureCodes = stageFailureCodes(input);
  const failedCheckCodes = stageFailedCheckCodes(input);
  validateUniqueFailureCodes(failureCodes, path);
  validateFailureCodesComplete({ failureCodes, failedCheckCodes, path });
  validateNonFailureStageEvidence({
    stage: input,
    status,
    failureCodes,
    failedCheckCodes,
    path,
  });
  validateFailedStageEvidence({ status, failedCheckCodes, path });
  validateNotRunStageEvidence(input, status, path);
  validateAuditStateEvidence(input, status, path);
  validateWrappedReportConsistency(input, status, path);
}

export function validateStage(input: unknown, path: string): void {
  validateStageShape(input, path);
  validateStageConsistency(input as Record<string, unknown>, path);
}

function validateActivationArtifact(
  input: Record<string, unknown>,
  path: string,
): void {
  const artifact = ownFieldValue(input, 'artifact');
  if (artifact === undefined) return;
  assertRecord(artifact, `${path}.artifact`);
  assertExactKeys(
    artifact,
    ['generation', 'digest', 'activatedAt', 'expiresAt'],
    `${path}.artifact`,
  );
  requirePositiveIntegerField(artifact, 'generation', `${path}.artifact`);
  requireDigestValue(
    ownFieldValue(artifact, 'digest'),
    `${path}.artifact.digest`,
  );
  const activatedAt = requireTimestampField(
    artifact,
    'activatedAt',
    `${path}.artifact`,
  );
  const expiresAt = requireTimestampField(
    artifact,
    'expiresAt',
    `${path}.artifact`,
  );
  if (
    parseIsoTimestamp(activatedAt, `${path}.artifact.activatedAt`) >=
    parseIsoTimestamp(expiresAt, `${path}.artifact.expiresAt`)
  ) {
    workflowError(
      'CP_WORKFLOW_REPORT_ACTIVATION_CONTRADICTION',
      `${path}.artifact.activatedAt must be before expiresAt for successful activation evidence.`,
    );
  }
}

function validateAtomicityValue(
  input: Record<string, unknown>,
  path: string,
): void {
  if (
    input.atomicity ===
    'existing_control_plane_bundle_runtime_atomic_activation'
  ) {
    return;
  }
  workflowError(
    'CP_WORKFLOW_REPORT_ATOMICITY_CONTRADICTION',
    `${path}.atomicity must identify the existing atomic runtime activation behavior.`,
  );
}

function successfulActivationEvidenceMissing(input: {
  readonly attempted: boolean;
  readonly admitted: boolean;
  readonly activated: boolean;
  readonly mutated: boolean;
  readonly artifact: unknown;
}): boolean {
  if (!input.activated) return false;
  if (!input.attempted) return true;
  if (!input.admitted) return true;
  if (!input.mutated) return true;
  return input.artifact === undefined;
}

function rejectedActivationMutationClaimed(input: {
  readonly activated: boolean;
  readonly mutated: boolean;
}): boolean {
  if (input.activated) return false;
  return input.mutated;
}

function rejectedActivationArtifactPresent(input: {
  readonly activated: boolean;
  readonly artifact: unknown;
}): boolean {
  if (input.activated) return false;
  return input.artifact !== undefined;
}

function successfulActivationRejectionClaimed(input: {
  readonly activated: boolean;
  readonly rejectionCode: unknown;
}): boolean {
  if (!input.activated) return false;
  return input.rejectionCode !== undefined;
}

function unattemptedActivationEvidencePresent(input: {
  readonly attempted: boolean;
  readonly admitted: boolean;
  readonly artifact: unknown;
  readonly rejectionCode: unknown;
}): boolean {
  if (input.attempted) return false;
  if (input.admitted) return true;
  if (input.rejectionCode !== undefined) return true;
  return input.artifact !== undefined;
}

function validateActivationConsistency(input: {
  readonly attempted: boolean;
  readonly admitted: boolean;
  readonly activated: boolean;
  readonly mutated: boolean;
  readonly artifact: unknown;
  readonly rejectionCode: unknown;
  readonly path: string;
}): void {
  if (successfulActivationEvidenceMissing(input)) {
    workflowError(
      'CP_WORKFLOW_REPORT_ACTIVATION_CONTRADICTION',
      `${input.path} successful activation requires gate admission, mutation evidence, and artifact metadata.`,
    );
  }
  if (rejectedActivationMutationClaimed(input)) {
    workflowError(
      'CP_WORKFLOW_REPORT_ACTIVATION_CONTRADICTION',
      `${input.path} rejected or unattempted activation cannot claim runtime mutation.`,
    );
  }
  if (rejectedActivationArtifactPresent(input)) {
    workflowError(
      'CP_WORKFLOW_REPORT_ACTIVATION_CONTRADICTION',
      `${input.path} rejected or unattempted activation cannot carry activated artifact metadata.`,
    );
  }
  if (successfulActivationRejectionClaimed(input)) {
    workflowError(
      'CP_WORKFLOW_REPORT_ACTIVATION_CONTRADICTION',
      `${input.path} successful activation cannot carry rejection evidence.`,
    );
  }
  if (!unattemptedActivationEvidencePresent(input)) return;
  workflowError(
    'CP_WORKFLOW_REPORT_ACTIVATION_CONTRADICTION',
    `${input.path} unattempted activation cannot carry admission, rejection, or artifact evidence.`,
  );
}

export function validateActivationReceipt(input: unknown, path: string): void {
  assertRecord(input, path);
  assertExactKeys(
    input,
    [
      'attempted',
      'admittedByGate',
      'activated',
      'mutatedRuntime',
      'atomicity',
      'rejectionCode',
      'artifact',
    ],
    path,
  );
  const attempted = requireBooleanField(input, 'attempted', path);
  const admitted = requireBooleanField(input, 'admittedByGate', path);
  const activated = requireBooleanField(input, 'activated', path);
  const mutated = requireBooleanField(input, 'mutatedRuntime', path);
  validateAtomicityValue(input, path);
  const rejectionCode = ownFieldValue(input, 'rejectionCode');
  if (rejectionCode !== undefined) {
    requireMachineCode(rejectionCode, `${path}.rejectionCode`);
  }
  validateActivationArtifact(input, path);
  validateActivationConsistency({
    attempted,
    admitted,
    activated,
    mutated,
    artifact: ownFieldValue(input, 'artifact'),
    rejectionCode,
    path,
  });
}

function validateOptionalPositiveInteger(
  value: unknown,
  path: string,
  code: string,
): void {
  if (value === undefined) return;
  if (positiveSafeInteger(value)) return;
  workflowError(code, `${path} must be a positive safe integer.`);
}

function validateFailureBoundary(value: unknown, path: string): void {
  if (value === undefined) return;
  if (value === 'activation_already_mutated_no_undo_fabricated') return;
  workflowError(
    'CP_WORKFLOW_REPORT_UNSUPPORTED_FAILURE_BOUNDARY',
    `${path}.failureBoundary is outside the v1 contract.`,
  );
}

function partialArtifactFieldsPresent(fields: readonly unknown[]): boolean {
  const anyPresent = fields.some((value) => value !== undefined);
  if (!anyPresent) return false;
  return fields.some((value) => value === undefined);
}

function validatePostflightArtifactFields(
  input: Record<string, unknown>,
  path: string,
): void {
  const artifactFields = [
    ownFieldValue(input, 'activationTime'),
    ownFieldValue(input, 'bundleGeneration'),
    ownFieldValue(input, 'bundleDigest'),
  ];
  if (!partialArtifactFieldsPresent(artifactFields)) return;
  workflowError(
    'CP_WORKFLOW_REPORT_POSTFLIGHT_CONTRADICTION',
    `${path} activated artifact receipt fields must be present or absent together.`,
  );
}

function validatePostflightEnums(
  input: Record<string, unknown>,
  path: string,
): void {
  requireEnumField(input, 'authorityState', path, [
    'current_bundle_authority',
    'safe_baseline',
    'unavailable',
  ] as const);
  requireEnumField(input, 'authorityEvidenceStatus', path, [
    'pass',
    'fail',
    'unenforced',
  ] as const);
  requireEnumField(input, 'auditCaptureState', path, [
    'not_configured',
    'captured',
    'capture_failed',
  ] as const);
  requireEnumField(input, 'rollbackAvailability', path, [
    'pinned_target_validated',
    'unenforced',
    'unavailable',
  ] as const);
}

export function validatePostflight(input: unknown, path: string): void {
  assertRecord(input, path);
  assertExactKeys(
    input,
    [
      'activationTime',
      'bundleGeneration',
      'bundleDigest',
      'activationValidationReportDigest',
      'authorityState',
      'authorityEvidenceStatus',
      'authorityObservedAt',
      'auditCaptureState',
      'rollbackAvailability',
      'failureBoundary',
    ],
    path,
  );
  if (ownFieldValue(input, 'activationTime') !== undefined) {
    requireTimestampField(input, 'activationTime', path);
  }
  validateOptionalPositiveInteger(
    ownFieldValue(input, 'bundleGeneration'),
    `${path}.bundleGeneration`,
    'CP_WORKFLOW_REPORT_INVALID_GENERATION',
  );
  optionalDigestField(input, 'bundleDigest', path);
  optionalDigestField(input, 'activationValidationReportDigest', path);
  if (ownFieldValue(input, 'authorityObservedAt') !== undefined) {
    requireTimestampField(input, 'authorityObservedAt', path);
  }
  validatePostflightEnums(input, path);
  validateFailureBoundary(ownFieldValue(input, 'failureBoundary'), path);
  validatePostflightArtifactFields(input, path);
}

function rollbackProgressWithoutRehearsal(input: {
  readonly attempted: boolean;
  readonly passed: boolean;
  readonly activated: boolean;
}): boolean {
  if (input.attempted) return false;
  if (input.passed) return true;
  return input.activated;
}

function rollbackSafetyViolation(input: {
  readonly superseded: boolean;
  readonly resurrected: boolean;
}): boolean {
  if (input.superseded) return true;
  return input.resurrected;
}

function rollbackRequiresExternalPins(input: {
  readonly passed: boolean;
  readonly activated: boolean;
  readonly status: string;
}): boolean {
  if (input.passed) return true;
  if (input.activated) return true;
  return input.status === 'pass';
}

function validateRollbackExternalPins(input: {
  readonly passed: boolean;
  readonly activated: boolean;
  readonly externalPinsSupplied: boolean;
  readonly status: string;
  readonly path: string;
}): void {
  if (input.externalPinsSupplied) return;
  if (!rollbackRequiresExternalPins(input)) return;
  workflowError(
    'CP_WORKFLOW_REPORT_ROLLBACK_CONTRADICTION',
    `${input.path} cannot pass or activate rollback validation without external pinned last-known-good evidence.`,
  );
}

function validateRollbackConsistency(input: {
  readonly attempted: boolean;
  readonly passed: boolean;
  readonly activated: boolean;
  readonly superseded: boolean;
  readonly resurrected: boolean;
  readonly externalPinsSupplied: boolean;
  readonly status: string;
  readonly path: string;
}): void {
  if (rollbackProgressWithoutRehearsal(input)) {
    workflowError(
      'CP_WORKFLOW_REPORT_ROLLBACK_CONTRADICTION',
      `${input.path} cannot pass or activate rollback without rehearsal.`,
    );
  }
  if (input.activated && !input.passed) {
    workflowError(
      'CP_WORKFLOW_REPORT_ROLLBACK_CONTRADICTION',
      `${input.path} cannot activate rollback after failed rehearsal.`,
    );
  }
  validateRollbackExternalPins(input);
  if (!rollbackSafetyViolation(input)) return;
  if (input.status === 'fail') return;
  workflowError(
    'CP_WORKFLOW_REPORT_ROLLBACK_SAFETY_CONTRADICTION',
    `${input.path} rollback safety violations must make the workflow report fail.`,
  );
}

export function validateRollback(
  input: unknown,
  path: string,
  status: string,
): void {
  assertRecord(input, path);
  assertExactKeys(
    input,
    [
      'rehearsalRequired',
      'rehearsalAttempted',
      'rehearsalPassed',
      'activatedAfterRehearsal',
      'externalPinsSupplied',
      'supersededGenerationReactivated',
      'expiredLastKnownGoodResurrected',
    ],
    path,
  );
  if (input.rehearsalRequired !== true) {
    workflowError(
      'CP_WORKFLOW_REPORT_ROLLBACK_CONTRADICTION',
      `${path}.rehearsalRequired must remain true in v1.`,
    );
  }
  const externalPinsSupplied = requireBooleanField(
    input,
    'externalPinsSupplied',
    path,
  );
  validateRollbackConsistency({
    attempted: requireBooleanField(input, 'rehearsalAttempted', path),
    passed: requireBooleanField(input, 'rehearsalPassed', path),
    activated: requireBooleanField(input, 'activatedAfterRehearsal', path),
    superseded: requireBooleanField(
      input,
      'supersededGenerationReactivated',
      path,
    ),
    resurrected: requireBooleanField(
      input,
      'expiredLastKnownGoodResurrected',
      path,
    ),
    externalPinsSupplied,
    status,
    path,
  });
}

export function validateSubject(input: unknown, path: string): void {
  assertRecord(input, path);
  assertExactKeys(
    input,
    ['artifactType', 'schemaVersion', 'generation', 'digest'],
    path,
  );
  if (input.artifactType !== 'control-plane-bundle') {
    workflowError(
      'CP_WORKFLOW_REPORT_SUBJECT_CONTRADICTION',
      `${path}.artifactType must be control-plane-bundle.`,
    );
  }
  if (input.schemaVersion !== CONTROL_PLANE_BUNDLE_SCHEMA_VERSION) {
    workflowError(
      'CP_WORKFLOW_REPORT_SUBJECT_CONTRADICTION',
      `${path}.schemaVersion must be control-plane-bundle/v1.`,
    );
  }
  validateOptionalPositiveInteger(
    ownFieldValue(input, 'generation'),
    `${path}.generation`,
    'CP_WORKFLOW_REPORT_INVALID_GENERATION',
  );
  const generation = ownFieldValue(input, 'generation');
  optionalDigestField(input, 'digest', path);
  if (
    (generation === undefined) !==
    (ownFieldValue(input, 'digest') === undefined)
  ) {
    workflowError(
      'CP_WORKFLOW_REPORT_SUBJECT_CONTRADICTION',
      `${path} subject generation and digest must be present or absent together.`,
    );
  }
}

export function validateContractVersions(input: unknown, path: string): void {
  assertRecord(input, path);
  assertExactKeys(
    input,
    [
      'workflowReport',
      'bundle',
      'validationReport',
      'deploymentValidationAuditPayload',
    ],
    path,
  );
  if (
    input.workflowReport !==
    CONTROL_PLANE_DEPLOYMENT_VALIDATION_WORKFLOW_SCHEMA_VERSION
  ) {
    workflowError(
      'CP_WORKFLOW_REPORT_UNSUPPORTED_MAJOR_VERSION',
      `${path}.workflowReport is not control-plane-deployment-validation-workflow/v1.`,
    );
  }
  if (input.bundle !== CONTROL_PLANE_BUNDLE_SCHEMA_VERSION) {
    workflowError(
      'CP_WORKFLOW_REPORT_UNSUPPORTED_MAJOR_VERSION',
      `${path}.bundle is not control-plane-bundle/v1.`,
    );
  }
  if (
    input.validationReport !== CONTROL_PLANE_VALIDATION_REPORT_SCHEMA_VERSION
  ) {
    workflowError(
      'CP_WORKFLOW_REPORT_UNSUPPORTED_MAJOR_VERSION',
      `${path}.validationReport is not control-plane-validation/v1.`,
    );
  }
  if (
    input.deploymentValidationAuditPayload !==
    CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS['deployment-validation']
  ) {
    workflowError(
      'CP_WORKFLOW_REPORT_UNSUPPORTED_MAJOR_VERSION',
      `${path}.deploymentValidationAuditPayload is not control-plane-audit-deployment-validation/v1.`,
    );
  }
}

export function validateExpiry(input: unknown, path: string): void {
  assertRecord(input, path);
  assertExactKeys(
    input,
    [
      'evaluatedAt',
      'candidateExpiresAt',
      'maxOfflineUseSeconds',
      'repeatability',
    ],
    path,
  );
  requireTimestampField(input, 'evaluatedAt', path);
  const expiresAt = ownFieldValue(input, 'candidateExpiresAt');
  if (expiresAt !== undefined)
    requireTimestampField(input, 'candidateExpiresAt', path);
  validateOptionalPositiveInteger(
    ownFieldValue(input, 'maxOfflineUseSeconds'),
    `${path}.maxOfflineUseSeconds`,
    'CP_WORKFLOW_REPORT_INVALID_OFFLINE_WINDOW',
  );
  if (input.repeatability !== 'process_local_time_and_chain_state_dependent') {
    workflowError(
      'CP_WORKFLOW_REPORT_REPEATABILITY_CONTRADICTION',
      `${path}.repeatability must state process-local time/chain dependence.`,
    );
  }
}
