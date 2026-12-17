import {
  canonicalizeControlPlaneJson,
  digestControlPlaneJson,
} from './canonical';
import {
  CONTROL_PLANE_DEPLOYMENT_VALIDATION_OPERATIONS,
  CONTROL_PLANE_DEPLOYMENT_VALIDATION_WORKFLOW_SCHEMA_VERSION,
  type ControlPlaneDeploymentValidationActivationReceipt,
  type ControlPlaneDeploymentValidationEvidenceClass,
  type ControlPlaneDeploymentValidationOperation,
  type ControlPlaneDeploymentValidationPostflightReceipt,
  type ControlPlaneDeploymentValidationRollbackEvidence,
  type ControlPlaneDeploymentValidationStageEvidence,
  type ControlPlaneDeploymentValidationWorkflowReport,
} from './deployment-validation-types';
import {
  CONTROL_PLANE_BUNDLE_SCHEMA_VERSION,
  CONTROL_PLANE_VALIDATION_REPORT_SCHEMA_VERSION,
  type ControlPlaneValidationArtifact,
} from './types';
import {
  assertExactKeys,
  assertPlainDataArray,
  assertRecord,
  contractError,
  ownFieldValue,
  requireEnumField,
  requireTimestampField,
} from './validate-core';
import { CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS } from './audit-contracts';
import { freezeControlPlaneData } from './runtime-freeze';
import {
  validateActivationReceipt,
  validateContractVersions,
  validateExactFixedStrings,
  validateExpiry,
  validatePostflight,
  validateRollback,
  validateStage,
  validateSubject,
} from './deployment-validation-report-fields';

const ENVIRONMENT_FINGERPRINT_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;

function workflowError(code: string, message: string): never {
  contractError(code, message);
}

function workflowReportInputError(code: string, path: string): never {
  workflowError(code, `${path} exceeds the bounded workflow-report input.`);
}

function ownDataEntries(
  value: object,
): readonly (readonly [PropertyKey, unknown])[] {
  const keys = Array.isArray(value)
    ? Array.from({ length: value.length }, (_, index) => String(index))
    : [
        ...Object.getOwnPropertyNames(value),
        ...Object.getOwnPropertySymbols(value),
      ];
  const entries: (readonly [PropertyKey, unknown])[] = [];
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && 'value' in descriptor) {
      entries.push([key, descriptor.value] as const);
    }
  }
  return entries;
}

function assertBoundedWorkflowReportData(
  value: unknown,
  path: string,
  depth: number,
): void {
  if (depth > 32) {
    workflowReportInputError('CP_WORKFLOW_REPORT_UNBOUNDED_INPUT', path);
  }
  if (!Array.isArray(value)) return;
  if (value.length <= 32) return;
  workflowReportInputError('CP_WORKFLOW_REPORT_UNBOUNDED_INPUT', path);
}

function assertNoExplicitUndefined(
  value: unknown,
  path: string,
  depth = 0,
  state = { seen: new Set<object>(), remaining: 2048 },
): void {
  state.remaining -= 1;
  if (state.remaining < 0) {
    workflowReportInputError('CP_WORKFLOW_REPORT_UNBOUNDED_INPUT', path);
  }
  if (value === undefined) {
    workflowError(
      'CP_WORKFLOW_REPORT_UNDEFINED_VALUE',
      `${path} must omit optional values rather than carry explicit undefined.`,
    );
  }
  assertBoundedWorkflowReportData(value, path, depth);
  if (typeof value !== 'object' || value === null) return;
  if (state.seen.has(value)) return;
  state.seen.add(value);
  for (const [key, item] of ownDataEntries(value)) {
    const separator = Array.isArray(value) ? '/' : '.';
    assertNoExplicitUndefined(
      item,
      `${path}${separator}${String(key)}`,
      depth + 1,
      state,
    );
  }
}

export const CONTROL_PLANE_DEPLOYMENT_VALIDATION_CAVEATS = Object.freeze([
  'Workflow evidence is process-local and depends on the injected clock, external synchronization evidence, and chain state at evaluation time.',
  'A passing preflight or rehearsal is not repeatable proof after bundle expiry, offline-window exhaustion, chain-state change, or runtime restart.',
  'Isolated clone evidence is mock/deployment-rehearsal evidence only and is not live SAP or hosted-service health evidence.',
  'Audit capture evidence is best-effort local evidence and is not centralized, immutable, WORM, SIEM, or compliance evidence.',
]);

export const CONTROL_PLANE_DEPLOYMENT_VALIDATION_NON_CLAIMS = Object.freeze([
  'No live SAP system validation or SAP system health claim is made.',
  'No SAP BTP, Destination Service, Cloud Connector, XSUAA, or principal-propagation validation is claimed.',
  'No hosted control-plane collector, enrollment/distribution service, operator UI, production operations, HA/DR, certification, compliance, or production-readiness outcome is claimed.',
  'Mock and deployment-rehearsal evidence never upgrades into live-service evidence.',
  'Activation and rollback affect future control-plane admissions only; they do not undo SAP mutations, transport changes, object writes, or external side effects.',
  'No centralized production audit, immutable/WORM storage, or SIEM compliance evidence is claimed.',
]);

function expectedStages(
  operation: ControlPlaneDeploymentValidationOperation,
): readonly string[] {
  return Object.freeze([
    'preflight',
    operation === 'rollback_activation' ? 'rollback_rehearsal' : 'canary',
    'activation_gate',
    'activation',
    'postflight',
  ]);
}

function validateStageSequence(
  stages: readonly Record<string, unknown>[],
  operation: ControlPlaneDeploymentValidationOperation,
): void {
  const expected = expectedStages(operation);
  if (
    stages.length !== expected.length ||
    expected.some((stage, index) => stages.at(index)?.stage !== stage)
  ) {
    workflowError(
      'CP_WORKFLOW_REPORT_STAGE_SEQUENCE_INVALID',
      'workflow report stages must exactly match the operation-specific v1 stage sequence.',
    );
  }
}

function validateWorkflowStages(
  input: Record<string, unknown>,
  operation: ControlPlaneDeploymentValidationOperation,
): readonly Record<string, unknown>[] {
  const stagesValue = ownFieldValue(input, 'stages');
  assertPlainDataArray(stagesValue, 'workflowReport.stages');
  for (const [index, stage] of stagesValue.entries()) {
    validateStage(stage, `workflowReport.stages/${index}`);
  }
  const stages = stagesValue as readonly Record<string, unknown>[];
  validateStageSequence(stages, operation);
  for (const [index, stage] of stages.entries()) {
    validateStageEvidenceClass(stage, index);
  }
  return stages;
}

function expectedStageEvidenceClass(stage: unknown): string {
  if (stage === 'canary' || stage === 'rollback_rehearsal') return 'mock';
  if (stage === 'activation' || stage === 'postflight') return 'local_runtime';
  return 'static';
}

function validateStageEvidenceClass(
  stage: Record<string, unknown>,
  index: number,
): void {
  const expectedEvidenceClass = expectedStageEvidenceClass(stage.stage);
  if (stage.evidenceClass === expectedEvidenceClass) return;
  workflowError(
    'CP_WORKFLOW_REPORT_STAGE_CONTRADICTION',
    `workflowReport.stages/${index}.evidenceClass does not match the strict v1 stage evidence boundary.`,
  );
}

function validateFailedStageStatus(
  stages: readonly Record<string, unknown>[],
  status: string,
): void {
  if (stages.some((stage) => stage.status === 'fail') && status !== 'fail') {
    workflowError(
      'CP_WORKFLOW_REPORT_STATUS_CONTRADICTION',
      'workflow report cannot pass when any stage failed.',
    );
  }
  if (status === 'pass' && stages.some((stage) => stage.status !== 'pass')) {
    workflowError(
      'CP_WORKFLOW_REPORT_STATUS_CONTRADICTION',
      'workflow report cannot pass when any stage is unenforced or not run.',
    );
  }
}

function expectedActivationStageStatus(
  activation: ControlPlaneDeploymentValidationActivationReceipt,
): string {
  if (!activation.attempted) return 'not_run';
  return activation.activated ? 'pass' : 'fail';
}

function validateActivationStageConsistency(
  stages: readonly Record<string, unknown>[],
  activation: ControlPlaneDeploymentValidationActivationReceipt,
): void {
  const gateStage = stages[2];
  const activationStage = stages[3];
  if (
    activation.admittedByGate &&
    (stages[0].status !== 'pass' || stages[1].status !== 'pass')
  ) {
    workflowError(
      'CP_WORKFLOW_REPORT_ACTIVATION_CONTRADICTION',
      'workflowReport cannot admit activation without passing preflight and rehearsal evidence.',
    );
  }
  if (activation.admittedByGate !== (gateStage.status === 'pass')) {
    workflowError(
      'CP_WORKFLOW_REPORT_ACTIVATION_CONTRADICTION',
      'workflowReport.activation.admittedByGate must match activation-gate stage evidence.',
    );
  }
  if (activation.admittedByGate !== activation.attempted) {
    workflowError(
      'CP_WORKFLOW_REPORT_ACTIVATION_CONTRADICTION',
      'v1 activation must be attempted exactly when admitted by the fail-closed gate.',
    );
  }
  if (activationStage.status === expectedActivationStageStatus(activation)) {
    return;
  }
  workflowError(
    'CP_WORKFLOW_REPORT_ACTIVATION_CONTRADICTION',
    'workflowReport activation stage status contradicts the activation receipt.',
  );
}

function invalidPostflightReceiptPresence(
  activated: boolean,
  postflight: unknown,
): boolean {
  if (activated) return postflight === undefined;
  return postflight !== undefined;
}

function invalidPostflightStagePresence(
  activated: boolean,
  postflightStage: Record<string, unknown> | undefined,
): boolean {
  if (activated) return postflightStage?.status === 'not_run';
  return postflightStage?.status !== 'not_run';
}

function postflightPresenceError(
  activated: boolean,
  postflight: unknown,
): void {
  if (!invalidPostflightReceiptPresence(activated, postflight)) return;
  if (activated) {
    workflowError(
      'CP_WORKFLOW_REPORT_POSTFLIGHT_REQUIRED',
      'successful activation requires explicit postflight receipt evidence.',
    );
  }
  workflowError(
    'CP_WORKFLOW_REPORT_POSTFLIGHT_CONTRADICTION',
    'postflight receipt evidence cannot exist without successful activation.',
  );
}

function postflightStagePresenceError(
  activated: boolean,
  postflightStage: Record<string, unknown> | undefined,
): void {
  if (!invalidPostflightStagePresence(activated, postflightStage)) return;
  if (activated) {
    workflowError(
      'CP_WORKFLOW_REPORT_POSTFLIGHT_CONTRADICTION',
      'postflight stage cannot be not_run after successful activation.',
    );
  }
  workflowError(
    'CP_WORKFLOW_REPORT_POSTFLIGHT_CONTRADICTION',
    'postflight stage must be not_run when activation did not mutate runtime state.',
  );
}

function validatePostflightPresence(
  activation: ControlPlaneDeploymentValidationActivationReceipt,
  postflight: unknown,
  postflightStage: Record<string, unknown> | undefined,
): void {
  postflightPresenceError(activation.activated, postflight);
  postflightStagePresenceError(activation.activated, postflightStage);
}

function postflightArtifactMismatch(
  receipt: ControlPlaneDeploymentValidationPostflightReceipt,
  artifact:
    ControlPlaneDeploymentValidationActivationReceipt['artifact'] | undefined,
): boolean {
  if (artifact === undefined) return true;
  if (receipt.activationTime !== artifact.activatedAt) return true;
  if (receipt.bundleGeneration !== artifact.generation) return true;
  if (receipt.bundleDigest !== artifact.digest) return true;
  return false;
}

function workflowAuditCaptureStateFromStages(
  stages: readonly Record<string, unknown>[],
): string {
  const codes = stages.flatMap((stage) =>
    (stage.checks as readonly Record<string, unknown>[]).map(
      (check) => check.code,
    ),
  );
  if (codes.includes('CP_WORKFLOW_AUDIT_CAPTURE_FAILED')) {
    return 'capture_failed';
  }
  if (codes.includes('CP_WORKFLOW_AUDIT_CAPTURE_CAPTURED')) return 'captured';
  return 'not_configured';
}

const POSTFLIGHT_AUTHORITY_EXPECTATIONS: ReadonlyMap<
  ControlPlaneDeploymentValidationPostflightReceipt['authorityEvidenceStatus'],
  {
    readonly code: string;
    readonly status: string;
    readonly authorityState: string;
  }
> = new Map([
  [
    'pass',
    {
      code: 'CP_WORKFLOW_POSTFLIGHT_AUTHORITY_CURRENT',
      status: 'pass',
      authorityState: 'current_bundle_authority',
    },
  ],
  [
    'unenforced',
    {
      code: 'CP_WORKFLOW_POSTFLIGHT_AUTHORITY_UNENFORCED',
      status: 'unenforced',
      authorityState: 'safe_baseline',
    },
  ],
  [
    'fail',
    {
      code: 'CP_WORKFLOW_POSTFLIGHT_AUTHORITY_MISMATCH',
      status: 'fail',
      authorityState: 'unavailable',
    },
  ],
]);

function postflightAuthorityContradiction(): never {
  workflowError(
    'CP_WORKFLOW_REPORT_POSTFLIGHT_CONTRADICTION',
    'postflight authority receipt must exactly match postflight authority stage evidence.',
  );
}

const POSTFLIGHT_AUTHORITY_CODES: ReadonlySet<string> = new Set(
  [...POSTFLIGHT_AUTHORITY_EXPECTATIONS.values()].map((item) => item.code),
);

function postflightAuthorityEvidenceMatches(input: {
  readonly receipt: ControlPlaneDeploymentValidationPostflightReceipt;
  readonly expected: {
    readonly code: string;
    readonly status: string;
    readonly authorityState: string;
  };
  readonly check: Record<string, unknown>;
}): boolean {
  if (input.check.code !== input.expected.code) return false;
  if (input.check.status !== input.expected.status) return false;
  return input.receipt.authorityState === input.expected.authorityState;
}

function postflightAuthorityBoundaryMissing(
  receipt: ControlPlaneDeploymentValidationPostflightReceipt,
): boolean {
  if (receipt.authorityEvidenceStatus === 'fail') return false;
  return receipt.authorityObservedAt === undefined;
}

function validatePostflightAuthorityConsistency(
  receipt: ControlPlaneDeploymentValidationPostflightReceipt,
  postflightStage: Record<string, unknown> | undefined,
): void {
  const expected = POSTFLIGHT_AUTHORITY_EXPECTATIONS.get(
    receipt.authorityEvidenceStatus,
  );
  if (expected === undefined) postflightAuthorityContradiction();
  const checks = postflightStage?.checks as
    readonly Record<string, unknown>[] | undefined;
  const matching = checks?.filter((check) =>
    POSTFLIGHT_AUTHORITY_CODES.has(check.code as string),
  );
  if (matching?.length !== 1) postflightAuthorityContradiction();
  if (
    !postflightAuthorityEvidenceMatches({
      receipt,
      expected,
      check: matching[0],
    }) ||
    postflightAuthorityBoundaryMissing(receipt)
  ) {
    postflightAuthorityContradiction();
  }
}

function stageBundleArtifact(
  stage: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  const artifacts = stage?.artifacts as readonly Record<string, unknown>[];
  const bundleArtifacts = artifacts.filter(
    (artifact) => artifact.artifactType === 'bundle',
  );
  if (bundleArtifacts.length !== 1) return undefined;
  return bundleArtifacts[0];
}

function validateActivatedBundleBinding(
  stages: readonly Record<string, unknown>[],
  activation: ControlPlaneDeploymentValidationActivationReceipt,
): void {
  const artifact = activation.artifact;
  if (!activation.activated || artifact === undefined) return;
  for (const index of [0, 1, 3] as const) {
    const bundleArtifact = stageBundleArtifact(stages.at(index));
    if (
      bundleArtifact?.generation === artifact.generation &&
      bundleArtifact.digest === artifact.digest
    ) {
      continue;
    }
    workflowError(
      'CP_WORKFLOW_REPORT_ACTIVATION_CONTRADICTION',
      'successful activation artifact must match the bundle artifact evidence in preflight, rehearsal, and activation stages.',
    );
  }
}

function validatePostflightReceiptConsistency(
  input: Record<string, unknown>,
  activation: ControlPlaneDeploymentValidationActivationReceipt,
  postflight: unknown,
  postflightStage: Record<string, unknown> | undefined,
  stages: readonly Record<string, unknown>[],
): void {
  if (!activation.activated) return;
  if (postflight === undefined) return;
  const receipt =
    postflight as ControlPlaneDeploymentValidationPostflightReceipt;
  const artifact = activation.artifact;
  if (postflightArtifactMismatch(receipt, artifact)) {
    workflowError(
      'CP_WORKFLOW_REPORT_POSTFLIGHT_CONTRADICTION',
      'postflight activated artifact receipt must exactly match activation artifact evidence and carry its validation report digest.',
    );
  }
  if (
    receipt.activationValidationReportDigest !==
    stages[3].validationReportDigest
  ) {
    workflowError(
      'CP_WORKFLOW_REPORT_POSTFLIGHT_CONTRADICTION',
      'postflight activation validation report digest must identify the activation-stage validation report.',
    );
  }
  if (
    receipt.auditCaptureState !== workflowAuditCaptureStateFromStages(stages)
  ) {
    workflowError(
      'CP_WORKFLOW_REPORT_POSTFLIGHT_CONTRADICTION',
      'postflight audit capture state must exactly aggregate workflow stage audit evidence.',
    );
  }
  if (receipt.failureBoundary !== undefined) {
    validatePostflightFailureBoundary(postflightStage);
  }
  validatePostflightAuthorityConsistency(receipt, postflightStage);
  if (artifact === undefined) return;
  const subject = input.subject as {
    readonly generation?: unknown;
    readonly digest?: unknown;
  };
  if (subject.generation === artifact.generation) {
    if (subject.digest === artifact.digest) return;
  }
  workflowError(
    'CP_WORKFLOW_REPORT_SUBJECT_CONTRADICTION',
    'workflowReport subject must identify the activated artifact after successful activation.',
  );
}

function validatePostflightFailureBoundary(
  postflightStage: Record<string, unknown> | undefined,
): void {
  if (
    postflightStage?.status === 'fail' ||
    postflightStage?.status === 'unenforced'
  )
    return;
  workflowError(
    'CP_WORKFLOW_REPORT_POSTFLIGHT_CONTRADICTION',
    'postflight failure-boundary evidence requires failed or unenforced postflight stage evidence.',
  );
}

function validatePostflightWorkflowConsistency(
  input: Record<string, unknown>,
  stages: readonly Record<string, unknown>[],
  activation: ControlPlaneDeploymentValidationActivationReceipt,
): void {
  const postflight = ownFieldValue(input, 'postflight');
  if (postflight !== undefined) {
    validatePostflight(postflight, 'workflowReport.postflight');
  }
  const postflightStage = stages[4];
  validatePostflightPresence(activation, postflight, postflightStage);
  validatePostflightReceiptConsistency(
    input,
    activation,
    postflight,
    postflightStage,
    stages,
  );
}

function rollbackEvidenceMatchesStages(input: {
  readonly rollback: ControlPlaneDeploymentValidationRollbackEvidence;
  readonly rehearsalStage: Record<string, unknown> | undefined;
  readonly activation: ControlPlaneDeploymentValidationActivationReceipt;
}): boolean {
  if (
    input.rollback.rehearsalAttempted !==
    (input.rehearsalStage?.status !== 'not_run')
  ) {
    return false;
  }
  if (
    input.rollback.rehearsalPassed !==
    (input.rehearsalStage?.status === 'pass')
  ) {
    return false;
  }
  return input.rollback.activatedAfterRehearsal === input.activation.activated;
}

function validateRollbackOperationEvidence(
  rollback: unknown,
  stages: readonly Record<string, unknown>[],
  activation: ControlPlaneDeploymentValidationActivationReceipt,
  status: string,
): void {
  if (rollback === undefined) {
    workflowError(
      'CP_WORKFLOW_REPORT_ROLLBACK_REQUIRED',
      'rollback workflow reports require explicit rollback evidence.',
    );
  }
  validateRollback(rollback, 'workflowReport.rollback', status);
  const rollbackEvidence =
    rollback as ControlPlaneDeploymentValidationRollbackEvidence;
  if (
    rollbackEvidenceMatchesStages({
      rollback: rollbackEvidence,
      rehearsalStage: stages[1],
      activation,
    })
  ) {
    return;
  }
  workflowError(
    'CP_WORKFLOW_REPORT_ROLLBACK_CONTRADICTION',
    'rollback evidence contradicts rehearsal or activation stage evidence.',
  );
}

function validateRollbackWorkflowConsistency(
  input: Record<string, unknown>,
  operation: ControlPlaneDeploymentValidationOperation,
  stages: readonly Record<string, unknown>[],
  activation: ControlPlaneDeploymentValidationActivationReceipt,
  status: string,
): void {
  const rollback = ownFieldValue(input, 'rollback');
  if (operation === 'rollback_activation') {
    validateRollbackOperationEvidence(rollback, stages, activation, status);
    return;
  }
  if (rollback === undefined) return;
  workflowError(
    'CP_WORKFLOW_REPORT_ROLLBACK_CONTRADICTION',
    'deployment activation reports must not carry rollback workflow evidence.',
  );
}

function validateSuccessfulActivationStatus(
  activation: ControlPlaneDeploymentValidationActivationReceipt,
  status: string,
): void {
  if (activation.activated) return;
  if (status !== 'pass') return;
  workflowError(
    'CP_WORKFLOW_REPORT_STATUS_CONTRADICTION',
    'workflow report cannot pass without successful activation.',
  );
}

function validateExpiryConsistency(
  input: Record<string, unknown>,
  activation: ControlPlaneDeploymentValidationActivationReceipt,
): void {
  const expiry = input.expiry as Record<string, unknown>;
  if (expiry.evaluatedAt !== input.evaluatedAt) {
    workflowError(
      'CP_WORKFLOW_REPORT_EXPIRY_CONTRADICTION',
      'workflowReport.expiry.evaluatedAt must match the top-level evaluation time.',
    );
  }
  if (!activation.activated) return;
  if (
    expiry.candidateExpiresAt !== activation.artifact?.expiresAt ||
    expiry.maxOfflineUseSeconds === undefined
  ) {
    workflowError(
      'CP_WORKFLOW_REPORT_EXPIRY_CONTRADICTION',
      'successful activation requires expiry evidence matching the activated artifact.',
    );
  }
}

function validateCrossReportConsistency(
  input: Record<string, unknown>,
  operation: ControlPlaneDeploymentValidationOperation,
  status: string,
): void {
  const stages = validateWorkflowStages(input, operation);
  validateFailedStageStatus(stages, status);
  validateActivationReceipt(
    ownFieldValue(input, 'activation'),
    'workflowReport.activation',
  );
  const activation =
    input.activation as ControlPlaneDeploymentValidationActivationReceipt;
  validateActivationStageConsistency(stages, activation);
  validateActivatedBundleBinding(stages, activation);
  validateExpiryConsistency(input, activation);
  validatePostflightWorkflowConsistency(input, stages, activation);
  validateRollbackWorkflowConsistency(
    input,
    operation,
    stages,
    activation,
    status,
  );
  validateSuccessfulActivationStatus(activation, status);
}

function validateWorkflowReportSchemaVersion(
  input: Record<string, unknown>,
): void {
  if (
    input.schemaVersion ===
    CONTROL_PLANE_DEPLOYMENT_VALIDATION_WORKFLOW_SCHEMA_VERSION
  ) {
    return;
  }
  workflowError(
    'CP_WORKFLOW_REPORT_UNSUPPORTED_MAJOR_VERSION',
    'workflowReport.schemaVersion is not control-plane-deployment-validation-workflow/v1.',
  );
}

function validateEnvironmentFingerprint(value: unknown): void {
  if (value === undefined) return;
  if (typeof value !== 'string') {
    workflowError(
      'CP_WORKFLOW_REPORT_INVALID_ENVIRONMENT_FINGERPRINT',
      'workflowReport.environmentFingerprint must be a bounded non-secret operator fingerprint without URL syntax.',
    );
  }
  if (ENVIRONMENT_FINGERPRINT_PATTERN.test(value)) return;
  workflowError(
    'CP_WORKFLOW_REPORT_INVALID_ENVIRONMENT_FINGERPRINT',
    'workflowReport.environmentFingerprint must be a bounded non-secret operator fingerprint without URL syntax.',
  );
}

/** Strict validator for machine-checkable deployment-validation workflow reports. */
export function validateControlPlaneDeploymentValidationWorkflowReport(
  input: unknown,
): ControlPlaneDeploymentValidationWorkflowReport {
  assertRecord(input, 'workflowReport');
  assertExactKeys(
    input,
    [
      'schemaVersion',
      'operation',
      'status',
      'subject',
      'contractVersions',
      'evaluatedAt',
      'environmentFingerprint',
      'stages',
      'activation',
      'postflight',
      'rollback',
      'expiry',
      'caveats',
      'nonClaims',
    ],
    'workflowReport',
  );
  assertNoExplicitUndefined(input, 'workflowReport');
  validateWorkflowReportSchemaVersion(input);
  const operation = requireEnumField(
    input,
    'operation',
    'workflowReport',
    CONTROL_PLANE_DEPLOYMENT_VALIDATION_OPERATIONS,
  );
  const status = requireEnumField(input, 'status', 'workflowReport', [
    'pass',
    'fail',
  ] as const);
  validateSubject(ownFieldValue(input, 'subject'), 'workflowReport.subject');
  validateContractVersions(
    ownFieldValue(input, 'contractVersions'),
    'workflowReport.contractVersions',
  );
  requireTimestampField(input, 'evaluatedAt', 'workflowReport');
  validateEnvironmentFingerprint(
    ownFieldValue(input, 'environmentFingerprint'),
  );
  validateExpiry(ownFieldValue(input, 'expiry'), 'workflowReport.expiry');
  validateExactFixedStrings(
    ownFieldValue(input, 'caveats'),
    CONTROL_PLANE_DEPLOYMENT_VALIDATION_CAVEATS,
    'workflowReport.caveats',
  );
  validateExactFixedStrings(
    ownFieldValue(input, 'nonClaims'),
    CONTROL_PLANE_DEPLOYMENT_VALIDATION_NON_CLAIMS,
    'workflowReport.nonClaims',
  );
  validateCrossReportConsistency(input, operation, status);
  return freezeControlPlaneData(
    input,
  ) as unknown as ControlPlaneDeploymentValidationWorkflowReport;
}

/** Canonical JSON bytes for a strictly valid workflow report. */
export function canonicalizeControlPlaneDeploymentValidationWorkflowReport(
  report: unknown,
): string {
  return canonicalizeControlPlaneJson(
    validateControlPlaneDeploymentValidationWorkflowReport(report),
  );
}

/** SHA-256 digest over canonical workflow-report bytes. */
export function digestControlPlaneDeploymentValidationWorkflowReport(
  report: unknown,
): string {
  return digestControlPlaneJson(
    validateControlPlaneDeploymentValidationWorkflowReport(report),
  );
}

export function controlPlaneDeploymentValidationContractVersions() {
  return Object.freeze({
    workflowReport: CONTROL_PLANE_DEPLOYMENT_VALIDATION_WORKFLOW_SCHEMA_VERSION,
    bundle: CONTROL_PLANE_BUNDLE_SCHEMA_VERSION,
    validationReport: CONTROL_PLANE_VALIDATION_REPORT_SCHEMA_VERSION,
    deploymentValidationAuditPayload:
      CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS['deployment-validation'],
  });
}

export type { ControlPlaneValidationArtifact };
export type {
  ControlPlaneDeploymentValidationActivationReceipt,
  ControlPlaneDeploymentValidationEvidenceClass,
  ControlPlaneDeploymentValidationPostflightReceipt,
  ControlPlaneDeploymentValidationRollbackEvidence,
  ControlPlaneDeploymentValidationStageEvidence,
};
