import { createHash } from 'node:crypto';
import { canonicalizeControlPlaneJson } from './canonical';
import { requireStructurallyValidControlPlaneBundle } from './bundle';
import {
  hostedControlPlaneError,
  HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
  HOSTED_CONTROL_PLANE_OPERATOR_ROLES,
  HOSTED_CONTROL_PLANE_SCHEMA_VERSION,
  type HostedControlPlaneDeploymentMetadata,
  type HostedControlPlaneInstanceMetadata,
  type HostedControlPlaneOperatorIdentity,
  type HostedControlPlaneOperatorRole,
  type HostedControlPlaneState,
  type HostedControlPlaneValidatedBundleArtifact,
  type HostedControlPlaneTenantMetadata,
} from './hosted-control-plane-types';
import { parseIsoTimestamp } from './iso-timestamp';
import { assertExactKeys, assertRecord, isRecord } from './validate-core';

export const HOSTED_CONTROL_PLANE_MAX_STRING_BYTES = 256;
export const HOSTED_CONTROL_PLANE_MAX_COLLECTION_ITEMS = 256;
export const HOSTED_CONTROL_PLANE_MAX_ARTIFACT_ITEMS = 16;
export const HOSTED_CONTROL_PLANE_MAX_JSON_DEPTH = 12;
export const HOSTED_CONTROL_PLANE_MAX_JSON_NODES = 4096;
// Backup export adds 23 fixed envelope nodes plus 7 metadata nodes for each
// retained artifact. Reserve the worst case so every accepted state can be
// rehearsed as its exported backup under the same document node budget.
export const HOSTED_CONTROL_PLANE_BACKUP_ENVELOPE_NODE_RESERVE =
  23 + 7 * HOSTED_CONTROL_PLANE_MAX_ARTIFACT_ITEMS;

const HEX_64 = /^[0-9a-f]{64}$/u;

function invalid(path: string, message: string): never {
  hostedControlPlaneError(
    'HOSTED_CONTRACT_INPUT_INVALID',
    `${path}: ${message}`,
  );
}

function assertNoProtoKey(value: Record<string, unknown>, path: string): void {
  if (Object.prototype.hasOwnProperty.call(value, '__proto__')) {
    invalid(path, 'prototype pollution keys are rejected');
  }
}

type BoundedJsonBudget = { nodes: number; maxNodes?: number };

function assertBoundedJsonBudget(
  path: string,
  depth: number,
  budget: BoundedJsonBudget,
): void {
  budget.nodes += 1;
  if (budget.nodes > (budget.maxNodes ?? HOSTED_CONTROL_PLANE_MAX_JSON_NODES)) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_TOO_LARGE',
      'hosted control-plane input exceeds the bounded node count',
    );
  }
  if (depth > HOSTED_CONTROL_PLANE_MAX_JSON_DEPTH) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_TOO_LARGE',
      'hosted control-plane input exceeds the bounded depth',
    );
  }
}

function assertBoundedStringValue(value: string, path: string): void {
  if (
    Buffer.byteLength(value, 'utf8') > HOSTED_CONTROL_PLANE_MAX_STRING_BYTES
  ) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_TOO_LARGE',
      `${path}: string exceeds the bounded byte length`,
    );
  }
}

function isBoundedJsonScalar(value: unknown): boolean {
  if (value === null) return true;
  if (typeof value === 'boolean') return true;
  return typeof value === 'number' && Number.isFinite(value);
}

function assertBoundedArrayData(
  value: readonly unknown[],
  path: string,
  depth: number,
  budget: BoundedJsonBudget,
): void {
  if (Object.getPrototypeOf(value) !== Array.prototype) {
    invalid(path, 'expected deterministic plain JSON data');
  }
  if (value.length > HOSTED_CONTROL_PLANE_MAX_COLLECTION_ITEMS) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_TOO_LARGE',
      `${path}: collection exceeds the bounded item count`,
    );
  }
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (descriptor === undefined || !('value' in descriptor)) continue;
    assertBoundedJsonData(
      descriptor.value,
      `${path}/${index}`,
      depth + 1,
      budget,
    );
  }
}

function assertBoundedObjectData(
  value: Record<string, unknown>,
  path: string,
  depth: number,
  budget: BoundedJsonBudget,
): void {
  assertNoProtoKey(value, path);
  for (const key of Object.keys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined || !('value' in descriptor)) continue;
    assertBoundedJsonData(
      descriptor.value,
      `${path}.${key}`,
      depth + 1,
      budget,
    );
  }
}

function assertBoundedJsonData(
  value: unknown,
  path: string,
  depth: number,
  budget: BoundedJsonBudget,
): void {
  assertBoundedJsonBudget(path, depth, budget);
  if (typeof value === 'string') {
    assertBoundedStringValue(value, path);
    return;
  }
  if (isBoundedJsonScalar(value)) return;
  if (Array.isArray(value)) {
    assertBoundedArrayData(value, path, depth, budget);
    return;
  }
  if (!isRecord(value)) invalid(path, 'expected deterministic plain JSON data');
  assertBoundedObjectData(value, path, depth, budget);
}

/** Reject hostile JSON-shaped input before exact contract validation. */
export function assertBoundedHostedControlPlaneInput(
  value: unknown,
  path: string,
  maxNodes = HOSTED_CONTROL_PLANE_MAX_JSON_NODES,
): void {
  if (!Number.isSafeInteger(maxNodes)) {
    invalid(
      path,
      'node limit must be a positive safe integer within the supported maximum',
    );
  }
  if (maxNodes < 1) {
    invalid(
      path,
      'node limit must be a positive safe integer within the supported maximum',
    );
  }
  if (maxNodes > HOSTED_CONTROL_PLANE_MAX_JSON_NODES) {
    invalid(
      path,
      'node limit must be a positive safe integer within the supported maximum',
    );
  }
  assertBoundedJsonData(value, path, 0, { nodes: 0, maxNodes });
  try {
    canonicalizeControlPlaneJson(value);
  } catch {
    invalid(path, 'expected deterministic plain JSON data');
  }
}

function requireBoundedString(
  value: Record<string, unknown>,
  key: string,
  path: string,
  maxBytes = HOSTED_CONTROL_PLANE_MAX_STRING_BYTES,
): string {
  const field = Object.getOwnPropertyDescriptor(value, key)?.value;
  if (typeof field !== 'string' || field.trim() === '') {
    invalid(`${path}.${key}`, 'must be a non-empty string');
  }
  if (Buffer.byteLength(field, 'utf8') > maxBytes) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_TOO_LARGE',
      `${path}.${key}: exceeds the bounded byte length`,
    );
  }
  return field;
}

function requireDigest(
  value: Record<string, unknown>,
  key: string,
  path: string,
): string {
  const digest = requireBoundedString(value, key, path, 64);
  if (!HEX_64.test(digest))
    invalid(`${path}.${key}`, 'must be a sha256 hex digest');
  return digest;
}

function requireTimestamp(
  value: Record<string, unknown>,
  key: string,
  path: string,
): string {
  const timestamp = requireBoundedString(value, key, path, 64);
  parseIsoTimestamp(timestamp, `${path}.${key}`);
  return timestamp;
}

function assertTimestampOrder(input: {
  readonly first: string;
  readonly second: string;
  readonly path: string;
  readonly allowEqual?: boolean;
}): void {
  const firstMs = parseIsoTimestamp(input.first, `${input.path}.first`);
  const secondMs = parseIsoTimestamp(input.second, `${input.path}.second`);
  if (firstMs < secondMs) return;
  if (input.allowEqual === true && firstMs === secondMs) return;
  invalid(input.path, 'timestamps are not in the required order');
}

function requireGeneration(
  value: Record<string, unknown>,
  key: string,
  path: string,
): number {
  const generation = Object.getOwnPropertyDescriptor(value, key)?.value;
  if (!Number.isSafeInteger(generation) || (generation as number) < 1) {
    invalid(`${path}.${key}`, 'must be a positive safe integer');
  }
  return generation as number;
}

function requireStringArray(value: unknown, path: string): readonly string[] {
  if (!Array.isArray(value)) invalid(path, 'must be an array');
  if (value.length > HOSTED_CONTROL_PLANE_MAX_COLLECTION_ITEMS) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_TOO_LARGE',
      `${path}: collection exceeds the bounded item count`,
    );
  }
  return value.map((item, index) => {
    if (typeof item !== 'string' || item.trim() === '') {
      invalid(`${path}/${index}`, 'must be a non-empty string');
    }
    return item;
  });
}

export function validateHostedControlPlaneTenantMetadata(
  input: unknown,
): asserts input is HostedControlPlaneTenantMetadata {
  assertBoundedHostedControlPlaneInput(input, 'tenantMetadata');
  assertRecord(input, 'tenantMetadata');
  assertExactKeys(
    input,
    ['tenantId', 'deploymentId', 'displayName'],
    'tenantMetadata',
  );
  requireBoundedString(input, 'tenantId', 'tenantMetadata', 128);
  requireBoundedString(input, 'deploymentId', 'tenantMetadata', 128);
  if (input.displayName !== undefined) {
    requireBoundedString(input, 'displayName', 'tenantMetadata', 128);
  }
}

export function validateHostedControlPlaneDeploymentMetadata(
  input: unknown,
): asserts input is HostedControlPlaneDeploymentMetadata {
  assertBoundedHostedControlPlaneInput(input, 'deploymentMetadata');
  assertRecord(input, 'deploymentMetadata');
  assertExactKeys(
    input,
    ['tenantId', 'deploymentId', 'serviceInstanceId'],
    'deploymentMetadata',
  );
  requireBoundedString(input, 'tenantId', 'deploymentMetadata', 128);
  requireBoundedString(input, 'deploymentId', 'deploymentMetadata', 128);
  if (input.serviceInstanceId !== undefined) {
    requireBoundedString(input, 'serviceInstanceId', 'deploymentMetadata', 128);
  }
}

export function validateHostedControlPlaneInstanceMetadata(
  input: unknown,
): asserts input is HostedControlPlaneInstanceMetadata {
  assertBoundedHostedControlPlaneInput(input, 'instanceMetadata');
  assertRecord(input, 'instanceMetadata');
  assertExactKeys(
    input,
    ['instanceId', 'instanceDigest', 'enrolledAt', 'leaseExpiresAt'],
    'instanceMetadata',
  );
  requireBoundedString(input, 'instanceId', 'instanceMetadata', 128);
  requireDigest(input, 'instanceDigest', 'instanceMetadata');
  requireTimestamp(input, 'enrolledAt', 'instanceMetadata');
  requireTimestamp(input, 'leaseExpiresAt', 'instanceMetadata');
}

export function validateHostedControlPlaneOperatorIdentity(
  input: unknown,
): asserts input is HostedControlPlaneOperatorIdentity {
  assertBoundedHostedControlPlaneInput(input, 'operatorIdentity');
  assertRecord(input, 'operatorIdentity');
  assertExactKeys(
    input,
    ['operatorIdDigest', 'tenantBindings'],
    'operatorIdentity',
  );
  requireDigest(input, 'operatorIdDigest', 'operatorIdentity');
  if (!Array.isArray(input.tenantBindings)) {
    invalid('operatorIdentity.tenantBindings', 'must be an array');
  }
  if (input.tenantBindings.length > HOSTED_CONTROL_PLANE_MAX_COLLECTION_ITEMS) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_TOO_LARGE',
      'operatorIdentity.tenantBindings: exceeds the bounded item count',
    );
  }
  const tenantIds = new Set<string>();
  input.tenantBindings.forEach((bindingValue, index) => {
    const path = `operatorIdentity.tenantBindings/${index}`;
    assertRecord(bindingValue, path);
    assertExactKeys(bindingValue, ['tenantId', 'roles', 'bindingDigest'], path);
    const tenantId = requireBoundedString(bindingValue, 'tenantId', path, 128);
    if (tenantIds.has(tenantId)) {
      invalid(path, 'contains a duplicate tenant binding');
    }
    tenantIds.add(tenantId);
    requireDigest(bindingValue, 'bindingDigest', path);
    const roles = requireStringArray(bindingValue.roles, `${path}.roles`);
    if (new Set(roles).size !== roles.length) {
      invalid(`${path}.roles`, 'contains duplicate roles');
    }
    for (const role of roles) {
      if (
        !HOSTED_CONTROL_PLANE_OPERATOR_ROLES.includes(
          role as HostedControlPlaneOperatorRole,
        )
      ) {
        invalid(`${path}.roles`, 'contains an unsupported role');
      }
    }
  });
}

const SELF_ASSERTED_CLAIM_KEYS = new Set([
  'operator',
  'operatorId',
  'operatorIdentity',
  'operatorIdDigest',
  'role',
  'roles',
  'tenant',
  'tenantId',
  'tenantRoles',
  'credential',
  'credentials',
  'permission',
  'permissions',
  'token',
  'bearerToken',
  'secret',
]);

function scanSelfAssertedClaims(value: unknown): void {
  if (!isRecord(value)) return;
  for (const key of Object.keys(value)) {
    if (SELF_ASSERTED_CLAIM_KEYS.has(key)) {
      hostedControlPlaneError(
        'HOSTED_OPERATOR_SELF_ASSERTED_CLAIM',
        'operation payload must not carry identity, role, tenant, credential, or permission claims',
      );
    }
  }
}

/**
 * Fail closed when ordinary operation input tries to assert authorization facts.
 * Tenant selection is service configuration/input outside this payload contract.
 */
export function assertNoHostedOperatorSelfAssertedClaims(
  payload: unknown,
): void {
  if (payload === undefined) return;
  // Only the flat operation envelope is authorization-relevant. Nested bundle
  // or backup documents are data contracts validated separately and may
  // legitimately contain words such as tenantId or roles.
  scanSelfAssertedClaims(payload);
}

function signedBundleDigestIsSelfConsistent(
  signedBundle: ReturnType<typeof requireStructurallyValidControlPlaneBundle>,
): boolean {
  const signedPayload: Record<string, unknown> = {
    ...(signedBundle as unknown as Record<string, unknown>),
  };
  delete signedPayload.canonicalDigest;
  delete signedPayload.signature;
  const digest = createHash('sha256')
    .update(canonicalizeControlPlaneJson(signedPayload), 'utf8')
    .digest('hex');
  return digest === signedBundle.canonicalDigest.value;
}

function signedBundleMatchesArtifactMetadata(
  signedBundle: ReturnType<typeof requireStructurallyValidControlPlaneBundle>,
  value: Record<string, unknown>,
): boolean {
  if (!signedBundleDigestIsSelfConsistent(signedBundle)) return false;
  if (signedBundle.canonicalDigest.value !== value.artifactDigest) return false;
  if (signedBundle.bundleId !== value.bundleId) return false;
  if (signedBundle.generation !== value.generation) return false;
  if (signedBundle.issuedAt !== value.issuedAt) return false;
  if (signedBundle.activationAt !== value.activationAt) return false;
  return signedBundle.expiresAt === value.expiresAt;
}

function validateArtifact(value: unknown, path: string): void {
  assertRecord(value, path);
  assertExactKeys(
    value,
    [
      'tenantId',
      'artifactDigest',
      'bundleId',
      'generation',
      'issuedAt',
      'activationAt',
      'expiresAt',
      'validationReportDigest',
      'signedBundle',
      'evidenceClass',
    ],
    path,
  );
  requireBoundedString(value, 'tenantId', path, 128);
  requireDigest(value, 'artifactDigest', path);
  requireBoundedString(value, 'bundleId', path, 128);
  requireGeneration(value, 'generation', path);
  requireTimestamp(value, 'issuedAt', path);
  requireTimestamp(value, 'activationAt', path);
  requireTimestamp(value, 'expiresAt', path);
  requireDigest(value, 'validationReportDigest', path);
  let signedBundle;
  try {
    signedBundle = requireStructurallyValidControlPlaneBundle(
      value.signedBundle,
    );
  } catch {
    invalid(`${path}.signedBundle`, 'must be a strict signed bundle envelope');
  }
  if (!signedBundleMatchesArtifactMetadata(signedBundle, value)) {
    invalid(`${path}.signedBundle`, 'must exactly match artifact metadata');
  }
  if (value.evidenceClass !== 'static') {
    invalid(
      `${path}.evidenceClass`,
      'hosted artifact evidence must retain deterministic static validation evidence class',
    );
  }
}

function validateAssignment(value: unknown, path: string): void {
  assertRecord(value, path);
  assertExactKeys(
    value,
    [
      'tenantId',
      'activationId',
      'artifactDigest',
      'generation',
      'assignedAt',
      'assignedByOperatorDigest',
    ],
    path,
  );
  requireBoundedString(value, 'tenantId', path, 128);
  requireBoundedString(value, 'activationId', path, 128);
  requireDigest(value, 'artifactDigest', path);
  requireGeneration(value, 'generation', path);
  requireTimestamp(value, 'assignedAt', path);
  requireDigest(value, 'assignedByOperatorDigest', path);
}

function validateEnrollment(value: unknown, path: string): void {
  assertRecord(value, path);
  assertExactKeys(
    value,
    [
      'tenantId',
      'instanceId',
      'enrolledAt',
      'enrollmentExpiresAt',
      'leaseExpiresAt',
      'enrollmentDigest',
      'instanceCredentialDigest',
    ],
    path,
  );
  requireBoundedString(value, 'tenantId', path, 128);
  requireBoundedString(value, 'instanceId', path, 128);
  const enrolledAt = requireTimestamp(value, 'enrolledAt', path);
  const enrollmentExpiresAt = requireTimestamp(
    value,
    'enrollmentExpiresAt',
    path,
  );
  const leaseExpiresAt = requireTimestamp(value, 'leaseExpiresAt', path);
  assertTimestampOrder({
    first: enrolledAt,
    second: enrollmentExpiresAt,
    path: `${path}.enrollmentExpiresAt`,
  });
  assertTimestampOrder({
    first: leaseExpiresAt,
    second: enrollmentExpiresAt,
    path: `${path}.leaseExpiresAt`,
    allowEqual: true,
  });
  requireDigest(value, 'enrollmentDigest', path);
  requireDigest(value, 'instanceCredentialDigest', path);
}

function validateHeartbeat(value: unknown, path: string): void {
  assertRecord(value, path);
  assertExactKeys(
    value,
    [
      'tenantId',
      'instanceId',
      'observedAt',
      'leaseExpiresAt',
      'heartbeatDigest',
      'status',
      'generation',
      'digest',
    ],
    path,
  );
  requireBoundedString(value, 'tenantId', path, 128);
  requireBoundedString(value, 'instanceId', path, 128);
  const observedAt = requireTimestamp(value, 'observedAt', path);
  const leaseExpiresAt = requireTimestamp(value, 'leaseExpiresAt', path);
  requireDigest(value, 'heartbeatDigest', path);
  if (!['accepted', 'expired', 'rejected'].includes(value.status as string)) {
    invalid(`${path}.status`, 'unsupported heartbeat status');
  }
  if (value.status === 'accepted') {
    assertTimestampOrder({
      first: observedAt,
      second: leaseExpiresAt,
      path: `${path}.leaseExpiresAt`,
    });
  }
  if (value.generation !== undefined)
    requireGeneration(value, 'generation', path);
  if (value.digest !== undefined) requireDigest(value, 'digest', path);
}

function validateRecovery(value: unknown, path: string): void {
  assertRecord(value, path);
  assertExactKeys(
    value,
    [
      'tenantId',
      'instanceId',
      'observedAt',
      'generation',
      'digest',
      'classification',
    ],
    path,
  );
  requireBoundedString(value, 'tenantId', path, 128);
  requireBoundedString(value, 'instanceId', path, 128);
  requireTimestamp(value, 'observedAt', path);
  requireGeneration(value, 'generation', path);
  requireDigest(value, 'digest', path);
  if (
    ![
      'matches-authority',
      'not-current-authority',
      'unknown-higher-generation',
      'digest-conflict',
      'generation-gap',
      'expired-lease',
    ].includes(value.classification as string)
  ) {
    invalid(`${path}.classification`, 'unsupported recovery classification');
  }
}

function validateEntries(
  values: unknown,
  path: string,
  validate: (value: unknown, path: string) => void,
  maximum = HOSTED_CONTROL_PLANE_MAX_COLLECTION_ITEMS,
): void {
  if (!Array.isArray(values)) invalid(path, 'must be an array');
  if (values.length > maximum) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_TOO_LARGE',
      `${path}: collection exceeds the bounded item count`,
    );
  }
  values.forEach((value, index) => {
    validate(value, `${path}/${index}`);
  });
}

function assertUniqueArtifactState(
  artifacts: readonly HostedControlPlaneValidatedBundleArtifact[],
): void {
  const digests = new Set<string>();
  const generations = new Map<number, string>();
  for (const artifact of artifacts) {
    if (digests.has(artifact.artifactDigest)) {
      invalid(
        'hostedState.bundleArtifacts',
        'contains duplicate artifact evidence',
      );
    }
    const generationDigest = generations.get(artifact.generation);
    if (generationDigest !== undefined) {
      invalid(
        'hostedState.bundleArtifacts',
        'contains conflicting artifact generations',
      );
    }
    digests.add(artifact.artifactDigest);
    generations.set(artifact.generation, artifact.artifactDigest);
  }
}

function assertAssignmentReferences(state: HostedControlPlaneState): void {
  const activationIds = new Set<string>();
  const assignedArtifacts = new Set<string>();
  let previousGeneration = 0;
  for (const assignment of state.activationAssignments) {
    if (
      activationIds.has(assignment.activationId) ||
      assignedArtifacts.has(assignment.artifactDigest)
    ) {
      invalid(
        'hostedState.activationAssignments',
        'contains duplicate activation authority evidence',
      );
    }
    if (assignment.generation <= previousGeneration) {
      invalid(
        'hostedState.activationAssignments',
        'contains non-monotonic activation authority evidence',
      );
    }
    const artifact = state.bundleArtifacts.find(
      (candidate) => candidate.artifactDigest === assignment.artifactDigest,
    );
    if (
      artifact === undefined ||
      artifact.generation !== assignment.generation
    ) {
      invalid(
        'hostedState.activationAssignments',
        'references missing or mismatched artifact evidence',
      );
    }
    previousGeneration = assignment.generation;
    activationIds.add(assignment.activationId);
    assignedArtifacts.add(assignment.artifactDigest);
  }
}

function assertUniqueEnrollmentIdentities(
  state: HostedControlPlaneState,
): void {
  const instanceIds = new Set<string>();
  for (const enrollment of state.enrollments) {
    if (instanceIds.has(enrollment.instanceId)) {
      invalid(
        'hostedState.enrollments',
        'contains duplicate instance identity',
      );
    }
    instanceIds.add(enrollment.instanceId);
  }
}

function assertUniqueAcceptedHeartbeats(state: HostedControlPlaneState): void {
  const acceptedHeartbeatDigests = new Set<string>();
  for (const heartbeat of state.heartbeats) {
    if (heartbeat.status !== 'accepted') continue;
    if (acceptedHeartbeatDigests.has(heartbeat.heartbeatDigest)) {
      invalid(
        'hostedState.heartbeats',
        'contains duplicate accepted heartbeat evidence',
      );
    }
    acceptedHeartbeatDigests.add(heartbeat.heartbeatDigest);
  }
}

/** Strictly validate the canonical tenant-scoped reference service state. */
export function validateHostedControlPlaneState(
  input: unknown,
): asserts input is HostedControlPlaneState {
  // Backup export wraps the state in a fixed envelope. Reserve enough node
  // capacity that every accepted state can still be rehearsed as a backup.
  assertBoundedHostedControlPlaneInput(
    input,
    'hostedState',
    HOSTED_CONTROL_PLANE_MAX_JSON_NODES -
      HOSTED_CONTROL_PLANE_BACKUP_ENVELOPE_NODE_RESERVE,
  );
  assertRecord(input, 'hostedState');
  assertExactKeys(
    input,
    [
      'schemaVersion',
      'tenantId',
      'deploymentId',
      'bundleArtifacts',
      'activationAssignments',
      'enrollments',
      'heartbeats',
      'recoveryObservations',
      'auditSupport',
    ],
    'hostedState',
  );
  if (input.schemaVersion !== HOSTED_CONTROL_PLANE_SCHEMA_VERSION) {
    hostedControlPlaneError(
      'HOSTED_STORE_INCOMPATIBLE',
      'hosted control-plane state schema version is incompatible',
    );
  }
  requireBoundedString(input, 'tenantId', 'hostedState', 128);
  requireBoundedString(input, 'deploymentId', 'hostedState', 128);
  validateEntries(
    input.bundleArtifacts,
    'hostedState.bundleArtifacts',
    validateArtifact,
    HOSTED_CONTROL_PLANE_MAX_ARTIFACT_ITEMS,
  );
  validateEntries(
    input.activationAssignments,
    'hostedState.activationAssignments',
    validateAssignment,
  );
  validateEntries(
    input.enrollments,
    'hostedState.enrollments',
    validateEnrollment,
  );
  validateEntries(
    input.heartbeats,
    'hostedState.heartbeats',
    validateHeartbeat,
  );
  validateEntries(
    input.recoveryObservations,
    'hostedState.recoveryObservations',
    validateRecovery,
  );
  const tenantId = input.tenantId as string;
  for (const [collection, values] of Object.entries({
    bundleArtifacts: input.bundleArtifacts,
    activationAssignments: input.activationAssignments,
    enrollments: input.enrollments,
    heartbeats: input.heartbeats,
    recoveryObservations: input.recoveryObservations,
  })) {
    if (!Array.isArray(values)) continue;
    values.forEach((entry, index) => {
      if (isRecord(entry) && entry.tenantId !== tenantId) {
        invalid(
          `hostedState.${collection}/${index}.tenantId`,
          'must match the tenant-scoped state tenant',
        );
      }
    });
  }
  // Collection entry validators above establish the shape; invariant checks
  // can now use the hosted-state view without re-reading hostile accessors.
  const validatedState = input as unknown as HostedControlPlaneState;
  assertUniqueArtifactState(validatedState.bundleArtifacts);
  assertAssignmentReferences(validatedState);
  assertUniqueEnrollmentIdentities(validatedState);
  assertUniqueAcceptedHeartbeats(validatedState);
  assertRecord(input.auditSupport, 'hostedState.auditSupport');
  assertExactKeys(
    input.auditSupport,
    ['auditCapture', 'supportEvidenceClass', 'nonClaims'],
    'hostedState.auditSupport',
  );
  if (
    !['not_configured', 'captured', 'capture_failed'].includes(
      input.auditSupport.auditCapture as string,
    )
  ) {
    invalid(
      'hostedState.auditSupport.auditCapture',
      'unsupported audit capture state',
    );
  }
  if (
    !['mock', 'unit', 'deployment_rehearsal'].includes(
      input.auditSupport.supportEvidenceClass as string,
    )
  ) {
    invalid(
      'hostedState.auditSupport.supportEvidenceClass',
      'unsupported evidence class',
    );
  }
  const nonClaims = requireStringArray(
    input.auditSupport.nonClaims,
    'hostedState.auditSupport.nonClaims',
  );
  if (nonClaims.length !== HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS.length) {
    invalid(
      'hostedState.auditSupport.nonClaims',
      'fixed non-claims are incomplete or non-exact',
    );
  }
  if (
    nonClaims.some(
      (claim, index) =>
        claim !== HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS.at(index),
    )
  ) {
    invalid(
      'hostedState.auditSupport.nonClaims',
      'fixed non-claims are incomplete or non-exact',
    );
  }
}

export function hostedControlPlaneSha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
