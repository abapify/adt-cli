import { requireValidControlPlaneBundle } from './bundle';
import { digestControlPlaneJson } from './canonical';
import { parseIsoTimestamp } from './iso-timestamp';
import type { ControlPlaneBundleValidationInput } from './types';
import {
  HOSTED_CONTROL_PLANE_BACKUP_SCHEMA_VERSION,
  HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
  HOSTED_CONTROL_PLANE_SCHEMA_VERSION,
  hostedControlPlaneError,
  HostedControlPlaneServiceError,
  type HostedControlPlaneState,
} from './hosted-control-plane-types';
import { assertHostedDigest } from './hosted-control-plane-input-utils';
import {
  exactHostedKeySet,
  hostedExpirationReached,
  newestHostedArtifact,
  newestHostedAssignment,
} from './hosted-control-plane-state-utils';
import {
  assertBoundedHostedControlPlaneInput,
  validateHostedControlPlaneState,
} from './hosted-control-plane-validation';
import { assertExactKeys, assertRecord, isRecord } from './validate-core';

export interface HostedControlPlaneBackupValidationContext {
  readonly tenantId: string;
  readonly deploymentId: string;
  readonly baseValidationInput: (
    now: string,
  ) => ControlPlaneBundleValidationInput;
}

const BACKUP_DOCUMENT_KEYS = [
  'schemaVersion',
  'tenantId',
  'deploymentId',
  'generatedAt',
  'stateDigest',
  'artifactMetadata',
  'counts',
  'state',
  'nonClaims',
  'backupDigest',
] as const;

function assertBackupDocumentShape(
  input: unknown,
): asserts input is Record<string, unknown> {
  assertBoundedHostedControlPlaneInput(input, 'backup');
  try {
    assertRecord(input, 'backup');
    assertExactKeys(input, BACKUP_DOCUMENT_KEYS, 'backup');
  } catch {
    hostedControlPlaneError(
      'HOSTED_BACKUP_STATE_INVALID',
      'hosted control-plane backup document shape is malformed',
    );
  }
}

function assertBackupDeploymentScope(
  input: Record<string, unknown>,
  context: HostedControlPlaneBackupValidationContext,
): void {
  if (input.tenantId !== context.tenantId) {
    hostedControlPlaneError(
      'HOSTED_BACKUP_TENANT_MISMATCH',
      'hosted control-plane backup does not match the configured tenant and deployment',
    );
  }
  if (input.deploymentId !== context.deploymentId) {
    hostedControlPlaneError(
      'HOSTED_BACKUP_TENANT_MISMATCH',
      'hosted control-plane backup does not match the configured tenant and deployment',
    );
  }
}

function assertBackupGeneratedAt(input: Record<string, unknown>): void {
  if (typeof input.generatedAt !== 'string') {
    hostedControlPlaneError(
      'HOSTED_BACKUP_STATE_INVALID',
      'hosted control-plane backup generated-at timestamp is malformed',
    );
  }
  if (input.generatedAt.trim() === '') {
    hostedControlPlaneError(
      'HOSTED_BACKUP_STATE_INVALID',
      'hosted control-plane backup generated-at timestamp is malformed',
    );
  }
  try {
    parseIsoTimestamp(input.generatedAt, 'backup.generatedAt');
  } catch {
    hostedControlPlaneError(
      'HOSTED_BACKUP_STATE_INVALID',
      'hosted control-plane backup generated-at timestamp is malformed',
    );
  }
}

function assertBackupDocumentDigest(input: Record<string, unknown>): string {
  const backupDigest = assertHostedDigest(
    input.backupDigest,
    'backup.backupDigest',
  );
  const unsignedDocument: Record<string, unknown> = { ...input };
  delete unsignedDocument.backupDigest;
  if (digestControlPlaneJson(unsignedDocument) !== backupDigest) {
    hostedControlPlaneError(
      'HOSTED_BACKUP_DIGEST_MISMATCH',
      'hosted control-plane backup digest does not match its canonical content',
    );
  }
  return backupDigest;
}

function assertBackupEnvelope(
  input: Record<string, unknown>,
  context: HostedControlPlaneBackupValidationContext,
): string {
  if (input.schemaVersion !== HOSTED_CONTROL_PLANE_BACKUP_SCHEMA_VERSION) {
    hostedControlPlaneError(
      'HOSTED_BACKUP_SCHEMA_INCOMPATIBLE',
      'hosted control-plane backup schema version is incompatible',
    );
  }
  assertBackupDeploymentScope(input, context);
  assertHostedDigest(input.stateDigest, 'backup.stateDigest');
  assertBackupGeneratedAt(input);
  return assertBackupDocumentDigest(input);
}

function incompatibleBackupStateError(error: unknown): boolean {
  return (
    error instanceof HostedControlPlaneServiceError &&
    error.reasonCode === 'HOSTED_STORE_INCOMPATIBLE'
  );
}

function validateBackupStateStrict(input: unknown): void {
  try {
    validateHostedControlPlaneState(input);
  } catch (error) {
    if (incompatibleBackupStateError(error)) {
      hostedControlPlaneError(
        'HOSTED_BACKUP_SCHEMA_INCOMPATIBLE',
        'hosted control-plane backup state schema version is incompatible',
      );
    }
    hostedControlPlaneError(
      'HOSTED_BACKUP_STATE_INVALID',
      'hosted control-plane backup state failed strict validation',
    );
  }
}

function embeddedBackupState(
  input: Record<string, unknown>,
  context: HostedControlPlaneBackupValidationContext,
): HostedControlPlaneState {
  if (!isRecord(input.state)) {
    hostedControlPlaneError(
      'HOSTED_BACKUP_STATE_INVALID',
      'hosted control-plane backup state is malformed',
    );
  }
  if (digestControlPlaneJson(input.state) !== input.stateDigest) {
    hostedControlPlaneError(
      'HOSTED_BACKUP_DIGEST_MISMATCH',
      'hosted control-plane backup state digest does not match the embedded state',
    );
  }
  if (input.state.tenantId !== context.tenantId) {
    hostedControlPlaneError(
      'HOSTED_BACKUP_TENANT_MISMATCH',
      'hosted control-plane backup state escapes the configured tenant and deployment',
    );
  }
  if (input.state.deploymentId !== context.deploymentId) {
    hostedControlPlaneError(
      'HOSTED_BACKUP_TENANT_MISMATCH',
      'hosted control-plane backup state escapes the configured tenant and deployment',
    );
  }
  validateBackupStateStrict(input.state);
  return input.state as unknown as HostedControlPlaneState;
}

export function validateHostedControlPlaneBackupPayload(
  input: unknown,
  now: string,
  currentState: HostedControlPlaneState,
  context: HostedControlPlaneBackupValidationContext,
): {
  readonly state: HostedControlPlaneState;
  readonly backupDigest: string;
} {
  assertBackupDocumentShape(input);
  const backupDigest = assertBackupEnvelope(input, context);
  const backed = embeddedBackupState(input, context);
  assertBackupMetadataConsistency(input, backed);
  const state = normalizeBackupState(backed);
  revalidateBackupArtifacts(state, now, context);
  assertBackupAuthorityNotResurrected(
    state,
    currentState,
    parseIsoTimestamp(now, 'backup.rehearsalNow'),
  );
  return Object.freeze({ state, backupDigest });
}

function invalidBackupState(message: string): never {
  hostedControlPlaneError('HOSTED_BACKUP_STATE_INVALID', message);
}

const BACKUP_COUNT_KEYS = [
  'bundleArtifacts',
  'activationAssignments',
  'enrollments',
  'heartbeats',
  'recoveryObservations',
] as const;

function backupCountMatches(
  counts: Record<string, unknown>,
  state: HostedControlPlaneState,
): boolean {
  if (counts.bundleArtifacts !== state.bundleArtifacts.length) return false;
  if (counts.activationAssignments !== state.activationAssignments.length) {
    return false;
  }
  if (counts.enrollments !== state.enrollments.length) return false;
  if (counts.heartbeats !== state.heartbeats.length) return false;
  return counts.recoveryObservations === state.recoveryObservations.length;
}

function assertBackupCounts(
  input: Record<string, unknown>,
  state: HostedControlPlaneState,
): void {
  const counts = input.counts;
  if (!isRecord(counts)) {
    invalidBackupState(
      'hosted control-plane backup counts metadata is malformed',
    );
  }
  if (!exactHostedKeySet(counts, BACKUP_COUNT_KEYS)) {
    invalidBackupState(
      'hosted control-plane backup counts metadata is malformed',
    );
  }
  if (!backupCountMatches(counts, state)) {
    invalidBackupState(
      'hosted control-plane backup counts are inconsistent with the embedded state',
    );
  }
}

function assertBackupNonClaims(input: Record<string, unknown>): void {
  const nonClaims = input.nonClaims;
  if (!Array.isArray(nonClaims)) {
    invalidBackupState(
      'hosted control-plane backup non-claims do not exactly match the fixed non-claims',
    );
  }
  if (nonClaims.length !== HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS.length) {
    invalidBackupState(
      'hosted control-plane backup non-claims do not exactly match the fixed non-claims',
    );
  }
  if (
    nonClaims.some(
      (claim, index) =>
        claim !== HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS.at(index),
    )
  ) {
    invalidBackupState(
      'hosted control-plane backup non-claims do not exactly match the fixed non-claims',
    );
  }
}

const BACKUP_ARTIFACT_METADATA_KEYS = [
  'artifactDigest',
  'bundleId',
  'generation',
  'activationAt',
  'expiresAt',
  'evidenceClass',
] as const;

function artifactMetadataEntries(
  input: Record<string, unknown>,
  state: HostedControlPlaneState,
): readonly unknown[] {
  const artifactMetadata = input.artifactMetadata;
  if (!Array.isArray(artifactMetadata)) {
    invalidBackupState(
      'hosted control-plane backup artifact metadata is inconsistent with the embedded state',
    );
  }
  if (artifactMetadata.length !== state.bundleArtifacts.length) {
    invalidBackupState(
      'hosted control-plane backup artifact metadata is inconsistent with the embedded state',
    );
  }
  return artifactMetadata;
}

function validArtifactMetadataRecord(
  metadata: unknown,
): Record<string, unknown> {
  if (!isRecord(metadata)) {
    invalidBackupState(
      'hosted control-plane backup artifact metadata entry is malformed',
    );
  }
  if (!exactHostedKeySet(metadata, BACKUP_ARTIFACT_METADATA_KEYS)) {
    invalidBackupState(
      'hosted control-plane backup artifact metadata entry is malformed',
    );
  }
  return metadata;
}

function artifactMetadataMatches(
  metadata: Record<string, unknown>,
  artifact: HostedControlPlaneState['bundleArtifacts'][number],
): boolean {
  if (metadata.generation !== artifact.generation) return false;
  if (metadata.bundleId !== artifact.bundleId) return false;
  if (metadata.activationAt !== artifact.activationAt) return false;
  if (metadata.expiresAt !== artifact.expiresAt) return false;
  return metadata.evidenceClass === artifact.evidenceClass;
}

function assertArtifactMetadataEntry(
  metadataInput: unknown,
  state: HostedControlPlaneState,
  digestSet: Set<string>,
): void {
  const metadata = validArtifactMetadataRecord(metadataInput);
  const artifact = state.bundleArtifacts.find(
    (candidate) => candidate.artifactDigest === metadata.artifactDigest,
  );
  if (artifact === undefined) {
    invalidBackupState(
      'hosted control-plane backup artifact metadata entry does not exactly match its artifact',
    );
  }
  if (!artifactMetadataMatches(metadata, artifact)) {
    invalidBackupState(
      'hosted control-plane backup artifact metadata entry does not exactly match its artifact',
    );
  }
  digestSet.delete(artifact.artifactDigest);
}

function assertBackupArtifactMetadata(
  input: Record<string, unknown>,
  state: HostedControlPlaneState,
): void {
  const digestSet = new Set(
    state.bundleArtifacts.map((artifact) => artifact.artifactDigest),
  );
  for (const metadata of artifactMetadataEntries(input, state)) {
    assertArtifactMetadataEntry(metadata, state, digestSet);
  }
  if (digestSet.size !== 0) {
    invalidBackupState(
      'hosted control-plane backup artifact metadata does not cover every artifact',
    );
  }
}

function assertBackupMetadataConsistency(
  input: Record<string, unknown>,
  state: HostedControlPlaneState,
): void {
  assertBackupCounts(input, state);
  assertBackupNonClaims(input);
  assertBackupArtifactMetadata(input, state);
}

/** Rebuild state with fixed schema metadata and fixed non-claims preserved. */
function normalizeBackupState(
  state: HostedControlPlaneState,
): HostedControlPlaneState {
  return Object.freeze({
    schemaVersion: HOSTED_CONTROL_PLANE_SCHEMA_VERSION,
    tenantId: state.tenantId,
    deploymentId: state.deploymentId,
    bundleArtifacts: Object.freeze([...state.bundleArtifacts]),
    activationAssignments: Object.freeze([...state.activationAssignments]),
    enrollments: Object.freeze([...state.enrollments]),
    heartbeats: Object.freeze([...state.heartbeats]),
    recoveryObservations: Object.freeze([...state.recoveryObservations]),
    auditSupport: Object.freeze({
      auditCapture: state.auditSupport.auditCapture,
      supportEvidenceClass: state.auditSupport.supportEvidenceClass,
      nonClaims: HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
    }),
  });
}

/**
 * Revalidate every immutable signed bundle artifact at rehearsal time using
 * the service's externally configured trust anchors. Signature/trust-window
 * validation is evaluated at each artifact's own activation time so expired
 * historical evidence can remain monotonic anti-downgrade evidence. Active
 * authority is checked separately against rehearsal time below.
 */
type ValidatedBundleSuccess = ReturnType<typeof requireValidControlPlaneBundle>;
type BackupArtifact = HostedControlPlaneState['bundleArtifacts'][number];

function invalidBackupArtifactEvidence(): never {
  hostedControlPlaneError(
    'HOSTED_BACKUP_STATE_INVALID',
    'hosted control-plane backup artifact evidence is inconsistent',
  );
}

function invalidBackupArtifactTrust(message: string): never {
  hostedControlPlaneError('HOSTED_BACKUP_VALIDATION_FAILED', message);
}

function assertUniqueArtifactEvidence(
  artifact: BackupArtifact,
  digests: ReadonlySet<string>,
  generations: ReadonlyMap<number, string>,
): void {
  if (digests.has(artifact.artifactDigest)) invalidBackupArtifactEvidence();
  const generationDigest = generations.get(artifact.generation);
  if (generationDigest === undefined) return;
  if (generationDigest !== artifact.artifactDigest) {
    invalidBackupArtifactEvidence();
  }
}

function trustValidatedArtifact(
  artifact: BackupArtifact,
  context: HostedControlPlaneBackupValidationContext,
): ValidatedBundleSuccess {
  try {
    return requireValidControlPlaneBundle(
      artifact.signedBundle,
      context.baseValidationInput(artifact.activationAt),
    );
  } catch {
    invalidBackupArtifactTrust(
      'hosted control-plane backup signed bundle artifact failed trust revalidation',
    );
  }
}

function signedBundleMetadataMatches(
  success: ValidatedBundleSuccess,
  artifact: BackupArtifact,
): boolean {
  if (success.digest !== artifact.artifactDigest) return false;
  if (success.bundle.generation !== artifact.generation) return false;
  if (success.bundle.bundleId !== artifact.bundleId) return false;
  if (success.bundle.issuedAt !== artifact.issuedAt) return false;
  if (success.bundle.activationAt !== artifact.activationAt) return false;
  return success.bundle.expiresAt === artifact.expiresAt;
}

function revalidateBackupArtifact(
  artifact: BackupArtifact,
  context: HostedControlPlaneBackupValidationContext,
  digests: Set<string>,
  generations: Map<number, string>,
): void {
  assertUniqueArtifactEvidence(artifact, digests, generations);
  digests.add(artifact.artifactDigest);
  generations.set(artifact.generation, artifact.artifactDigest);
  const success = trustValidatedArtifact(artifact, context);
  if (!signedBundleMetadataMatches(success, artifact)) {
    invalidBackupArtifactTrust(
      'hosted control-plane backup artifact metadata does not match its signed bundle',
    );
  }
}

function assertNoFutureArtifactEvidence(
  state: HostedControlPlaneState,
  nowMs: number,
): void {
  for (const artifact of state.bundleArtifacts) {
    const activationMs = parseIsoTimestamp(
      artifact.activationAt,
      'artifact.activationAt',
    );
    if (activationMs > nowMs) invalidBackupArtifactEvidence();
  }
}

function assertBackupAssignmentReferences(
  state: HostedControlPlaneState,
): void {
  for (const assignment of state.activationAssignments) {
    const artifact = state.bundleArtifacts.find(
      (candidate) => candidate.artifactDigest === assignment.artifactDigest,
    );
    if (artifact === undefined) invalidBackupArtifactEvidence();
    if (artifact.generation !== assignment.generation) {
      invalidBackupArtifactEvidence();
    }
  }
}

function activeBackupArtifact(
  state: HostedControlPlaneState,
): BackupArtifact | undefined {
  const activeAssignment = newestHostedAssignment(state.activationAssignments);
  if (!activeAssignment) return undefined;
  return state.bundleArtifacts.find(
    (candidate) => candidate.artifactDigest === activeAssignment.artifactDigest,
  );
}

function assertActiveBackupAuthorityNotExpired(
  state: HostedControlPlaneState,
  nowMs: number,
): void {
  const artifact = activeBackupArtifact(state);
  if (artifact === undefined) return;
  if (!hostedExpirationReached(artifact.expiresAt, nowMs)) return;
  hostedControlPlaneError(
    'HOSTED_BACKUP_AUTHORITY_RESURRECTION',
    'hosted control-plane backup would restore expired active authority',
  );
}

function assertActiveBackupAuthorityCurrentlyTrusted(
  state: HostedControlPlaneState,
  now: string,
  context: HostedControlPlaneBackupValidationContext,
): void {
  const artifact = activeBackupArtifact(state);
  if (artifact === undefined) return;
  try {
    requireValidControlPlaneBundle(
      artifact.signedBundle,
      context.baseValidationInput(now),
    );
  } catch {
    invalidBackupArtifactTrust(
      'hosted control-plane backup active authority failed current trust revalidation',
    );
  }
}

/**
 * Revalidate every immutable signed bundle artifact at rehearsal time using
 * the service's externally configured trust anchors. Signature/trust-window
 * validation is evaluated at each artifact's own activation time so expired
 * historical evidence can remain monotonic anti-downgrade evidence. Active
 * authority is checked separately against rehearsal time below.
 */
function revalidateBackupArtifacts(
  state: HostedControlPlaneState,
  now: string,
  context: HostedControlPlaneBackupValidationContext,
): void {
  const digests = new Set<string>();
  const generations = new Map<number, string>();
  for (const artifact of state.bundleArtifacts) {
    revalidateBackupArtifact(artifact, context, digests, generations);
  }
  const nowMs = parseIsoTimestamp(now, 'backup.rehearsalNow');
  assertNoFutureArtifactEvidence(state, nowMs);
  assertBackupAssignmentReferences(state);
  assertActiveBackupAuthorityNotExpired(state, nowMs);
  assertActiveBackupAuthorityCurrentlyTrusted(state, now, context);
}

function backupAuthorityResurrection(): never {
  hostedControlPlaneError(
    'HOSTED_BACKUP_AUTHORITY_RESURRECTION',
    'hosted control-plane backup would resurrect expired or superseded authority',
  );
}

function assertNoGenerationConflict(
  state: HostedControlPlaneState,
  currentState: HostedControlPlaneState,
): void {
  for (const artifact of state.bundleArtifacts) {
    const conflicting = currentState.bundleArtifacts.find(
      (candidate) =>
        candidate.generation === artifact.generation &&
        candidate.artifactDigest !== artifact.artifactDigest,
    );
    if (conflicting !== undefined) backupAuthorityResurrection();
  }
}

function assertHighestObservedNotErased(
  backupHighest: BackupArtifact,
  currentHighest: BackupArtifact,
): void {
  if (backupHighest.generation < currentHighest.generation) {
    backupAuthorityResurrection();
  }
  if (backupHighest.generation !== currentHighest.generation) return;
  if (backupHighest.artifactDigest !== currentHighest.artifactDigest) {
    backupAuthorityResurrection();
  }
}

function assertBackupEnrollmentNotResurrected(
  enrollment: HostedControlPlaneState['enrollments'][number],
  current: HostedControlPlaneState['enrollments'][number],
  nowMs: number,
): void {
  const backupEnrolledMs = parseIsoTimestamp(
    enrollment.enrolledAt,
    'backupEnrollment.enrolledAt',
  );
  const currentEnrolledMs = parseIsoTimestamp(
    current.enrolledAt,
    'currentEnrollment.enrolledAt',
  );
  if (backupEnrolledMs < currentEnrolledMs) backupAuthorityResurrection();
  const sameEnrollmentAuthority =
    backupEnrolledMs === currentEnrolledMs &&
    enrollment.instanceCredentialDigest === current.instanceCredentialDigest;
  if (
    backupEnrolledMs === currentEnrolledMs &&
    enrollment.instanceCredentialDigest !== current.instanceCredentialDigest
  ) {
    backupAuthorityResurrection();
  }
  // Lease monotonicity is scoped to the same enrollment authority. A newer
  // re-enrollment is distinct authority evidence and remains restorable even
  // if deployment lease durations changed.
  if (!sameEnrollmentAuthority) return;
  const backupLeaseMs = parseIsoTimestamp(
    enrollment.leaseExpiresAt,
    'backupEnrollment.leaseExpiresAt',
  );
  const currentLeaseMs = parseIsoTimestamp(
    current.leaseExpiresAt,
    'currentEnrollment.leaseExpiresAt',
  );
  if (backupLeaseMs < currentLeaseMs) backupAuthorityResurrection();
  // Once the current lease has expired, restoring the same enrollment
  // authority must not make it authoritative again.
  if (hostedExpirationReached(current.leaseExpiresAt, nowMs)) {
    backupAuthorityResurrection();
  }
}

function assertBackupEnrollmentAuthorityNotResurrected(
  state: HostedControlPlaneState,
  currentState: HostedControlPlaneState,
  nowMs: number,
): void {
  for (const current of currentState.enrollments) {
    const enrollment = state.enrollments.find(
      (candidate) => candidate.instanceId === current.instanceId,
    );
    // There is no unenroll operation in this reference slice. Erasing an
    // enrollment would also erase the anti-resurrection evidence needed for a
    // later restore, so omission itself is a rollback of authority evidence.
    if (enrollment === undefined) backupAuthorityResurrection();
    assertBackupEnrollmentNotResurrected(enrollment, current, nowMs);
  }
}

function assertBackupAssignmentNotRolledBack(
  state: HostedControlPlaneState,
  currentState: HostedControlPlaneState,
): void {
  const currentAssignment = newestHostedAssignment(
    currentState.activationAssignments,
  );
  if (currentAssignment === undefined) return;
  const backupAssignment = newestHostedAssignment(state.activationAssignments);
  if (backupAssignment === undefined) backupAuthorityResurrection();
  if (backupAssignment.generation < currentAssignment.generation) {
    backupAuthorityResurrection();
  }
  if (
    backupAssignment.generation === currentAssignment.generation &&
    backupAssignment.artifactDigest !== currentAssignment.artifactDigest
  ) {
    backupAuthorityResurrection();
  }
}

/**
 * Anti-resurrection check: restoring must not reactivate authority that the
 * current state evidence has already superseded or that conflicts with an
 * already observed immutable generation.
 */
function assertBackupAuthorityNotResurrected(
  state: HostedControlPlaneState,
  currentState: HostedControlPlaneState,
  nowMs: number,
): void {
  assertNoGenerationConflict(state, currentState);
  assertBackupEnrollmentAuthorityNotResurrected(state, currentState, nowMs);
  assertBackupAssignmentNotRolledBack(state, currentState);
  const backupHighest = newestHostedArtifact(state.bundleArtifacts);
  const currentHighest = newestHostedArtifact(currentState.bundleArtifacts);
  if (currentHighest === undefined) return;
  if (backupHighest === undefined) {
    // Restore must not erase monotonic highest-observed generation evidence.
    backupAuthorityResurrection();
  }
  assertHighestObservedNotErased(backupHighest, currentHighest);
}
