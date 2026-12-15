import {
  findExactWriteSafetyBinding,
  validateEnumArray,
  validateExactOperationRef,
} from './payload-shared';
import {
  CONTROL_PLANE_DEPLOYMENT_CLASSES,
  CONTROL_PLANE_ENVIRONMENT_CLASSES,
  CONTROL_PLANE_PAYLOAD_FAMILIES,
  type ControlPlanePayloadFamily,
  type ControlPlaneDeploymentSelector,
  type ControlPlaneDigest,
  type ControlPlaneExactOperationRef,
  type ControlPlaneRollbackPins,
  type ControlPlaneSafeBaselineOverlay,
  type ControlPlaneSignature,
} from './types';
import {
  assertExactKeys,
  assertRecord,
  contractError,
  optionalArrayField,
  optionalEnumField,
  optionalStringField,
  ownFieldValue,
  requireStringField,
} from './validate-core';

export const DIGEST_HEX_PATTERN = /^[0-9a-f]{64}$/u;

const PROHIBITED_KEY_NAMES = new Set([
  'password',
  'sappassword',
  'bearertoken',
  'accesstoken',
  'token',
  'secret',
  'privatekey',
  'signingprivatekey',
  'credential',
  'credentials',
  'sourcecode',
  'toolinput',
  'arbitrarytoolinput',
]);

export function assertHexDigest(value: string, path: string): void {
  if (!DIGEST_HEX_PATTERN.test(value)) {
    contractError(
      'CP_CONTRACT_INVALID_DIGEST',
      `${path} must be a lowercase SHA-256 hex digest.`,
    );
  }
}

export function validateDigest(
  value: unknown,
  path: string,
): ControlPlaneDigest {
  assertRecord(value, path);
  assertExactKeys(value, ['algorithm', 'value'], path);
  const algorithm = requireStringField(value, 'algorithm', path);
  if (algorithm !== 'sha256') {
    contractError(
      'CP_CONTRACT_UNSUPPORTED_DIGEST_ALGORITHM',
      `${path}.algorithm must be sha256.`,
    );
  }
  const digestValue = requireStringField(value, 'value', path);
  assertHexDigest(digestValue, `${path}.value`);
  return Object.freeze({ algorithm: 'sha256', value: digestValue });
}

export function validateSignature(
  value: unknown,
  path: string,
): ControlPlaneSignature {
  assertRecord(value, path);
  assertExactKeys(value, ['algorithm', 'keyId', 'value'], path);
  const algorithm = requireStringField(value, 'algorithm', path);
  if (algorithm !== 'Ed25519') {
    contractError(
      'CP_SIGNATURE_UNSUPPORTED_ALGORITHM',
      `${path}.algorithm must be Ed25519.`,
    );
  }
  return Object.freeze({
    algorithm: 'Ed25519',
    keyId: requireStringField(value, 'keyId', path),
    value: requireStringField(value, 'value', path),
  });
}

function validateOptionalEnvironmentClasses(
  value: Record<string, unknown>,
  path: string,
) {
  const environmentValue = optionalArrayField(
    value,
    'environmentClasses',
    path,
  );
  if (environmentValue === undefined) return undefined;
  return validateEnumArray(
    environmentValue,
    `${path}.environmentClasses`,
    CONTROL_PLANE_ENVIRONMENT_CLASSES,
  );
}

function deploymentSelectorMissing(
  deploymentId: string | undefined,
  deploymentClass: ControlPlaneDeploymentSelector['deploymentClass'],
): boolean {
  if (deploymentId !== undefined) return false;
  return deploymentClass === undefined;
}

export function validateDeploymentSelector(
  value: unknown,
  path: string,
): ControlPlaneDeploymentSelector {
  assertRecord(value, path);
  assertExactKeys(
    value,
    ['deploymentId', 'deploymentClass', 'environmentClasses'],
    path,
  );
  const deploymentId = optionalStringField(value, 'deploymentId', path);
  const deploymentClass = optionalEnumField(
    value,
    'deploymentClass',
    path,
    CONTROL_PLANE_DEPLOYMENT_CLASSES,
  );
  const environmentClasses = validateOptionalEnvironmentClasses(value, path);
  if (deploymentSelectorMissing(deploymentId, deploymentClass)) {
    contractError(
      'CP_CONTRACT_DEPLOYMENT_SELECTOR_REQUIRED',
      `${path} must select a deployment id or deployment class.`,
    );
  }
  return Object.freeze({
    ...(deploymentId === undefined ? {} : { deploymentId }),
    ...(deploymentClass === undefined ? {} : { deploymentClass }),
    ...(environmentClasses === undefined ? {} : { environmentClasses }),
  });
}

const SAFE_BASELINE_SESSION_OPERATIONS = new Set([
  'sap.session.connect',
  'sap.session.disconnect',
]);

function isSafeBaselineFloorOperation(
  operation: ControlPlaneExactOperationRef,
): boolean {
  const entry = findExactWriteSafetyBinding(
    operation.surface,
    operation.operation,
    operation.action,
  );
  if (!entry) return false;
  if (entry.riskClass === 'read') return true;
  return SAFE_BASELINE_SESSION_OPERATIONS.has(entry.id);
}

export function validateSafeBaselineOverlay(
  value: unknown,
  path: string,
): ControlPlaneSafeBaselineOverlay | undefined {
  if (value === undefined) return undefined;
  assertRecord(value, path);
  assertExactKeys(value, ['allowedOperations'], path);
  const operations = (
    Array.isArray(value.allowedOperations) ? value.allowedOperations : undefined
  )?.map((operation, index) =>
    validateExactOperationRef(operation, `${path}.allowedOperations/${index}`),
  );
  if (!operations) {
    contractError(
      'CP_CONTRACT_EXPECTED_ARRAY',
      `${path}.allowedOperations must be an array.`,
    );
  }
  for (const operation of operations) {
    if (!isSafeBaselineFloorOperation(operation)) {
      contractError(
        'CP_CONTRACT_SAFE_BASELINE_BROADENS_FLOOR',
        `${path}.allowedOperations cannot include operations outside the built-in read/session-lifecycle floor.`,
      );
    }
  }
  return Object.freeze({ allowedOperations: Object.freeze(operations) });
}

interface RollbackPinFamilyInput {
  readonly generationsValue: Record<string, unknown>;
  readonly digestsValue: Record<string, unknown>;
  readonly family: ControlPlanePayloadFamily;
  readonly path: string;
}

interface ValidatedRollbackPin {
  readonly generation: number;
  readonly digest: string;
}

function assignPayloadFamilyValue<T>(
  target: Partial<Record<ControlPlanePayloadFamily, T>>,
  family: ControlPlanePayloadFamily,
  value: T,
): void {
  Object.defineProperty(target, family, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function validateRollbackGeneration(
  generation: unknown,
  input: RollbackPinFamilyInput,
): number | undefined {
  if (generation === undefined) return undefined;
  if (!Number.isSafeInteger(generation)) {
    contractError(
      'CP_CONTRACT_EXPECTED_POSITIVE_INTEGER',
      `${input.path}.targetPayloadGenerations.${input.family} must be a positive safe integer.`,
    );
  }
  if ((generation as number) <= 0) {
    contractError(
      'CP_CONTRACT_EXPECTED_POSITIVE_INTEGER',
      `${input.path}.targetPayloadGenerations.${input.family} must be a positive safe integer.`,
    );
  }
  return generation as number;
}

function validateRollbackDigest(
  digest: unknown,
  input: RollbackPinFamilyInput,
): string | undefined {
  if (digest === undefined) return undefined;
  if (typeof digest !== 'string') {
    contractError(
      'CP_CONTRACT_INVALID_DIGEST',
      `${input.path}.targetPayloadDigests.${input.family} must be a digest string.`,
    );
  }
  assertHexDigest(digest, `${input.path}.targetPayloadDigests.${input.family}`);
  return digest;
}

function rollbackPinIncomplete(
  generation: number | undefined,
  digest: string | undefined,
): boolean {
  if (generation === undefined) return digest !== undefined;
  return digest === undefined;
}

function validateRollbackPinFamily(
  input: RollbackPinFamilyInput,
): ValidatedRollbackPin | undefined {
  const generation = validateRollbackGeneration(
    ownFieldValue(input.generationsValue, input.family),
    input,
  );
  const digest = validateRollbackDigest(
    ownFieldValue(input.digestsValue, input.family),
    input,
  );
  if (rollbackPinIncomplete(generation, digest)) {
    contractError(
      'CP_CONTRACT_ROLLBACK_PIN_INCOMPLETE',
      `${input.path} requires generation and digest pins together for each rollback payload family.`,
    );
  }
  if (generation === undefined) return undefined;
  if (digest === undefined) return undefined;
  return Object.freeze({ generation, digest });
}

export function validateRollbackPins(
  value: unknown,
  path: string,
): ControlPlaneRollbackPins {
  assertRecord(value, path);
  assertExactKeys(
    value,
    ['targetPayloadGenerations', 'targetPayloadDigests'],
    path,
  );
  const generationsValue = value.targetPayloadGenerations;
  const digestsValue = value.targetPayloadDigests;
  assertRecord(generationsValue, `${path}.targetPayloadGenerations`);
  assertRecord(digestsValue, `${path}.targetPayloadDigests`);
  assertExactKeys(
    generationsValue,
    CONTROL_PLANE_PAYLOAD_FAMILIES,
    `${path}.targetPayloadGenerations`,
  );
  assertExactKeys(
    digestsValue,
    CONTROL_PLANE_PAYLOAD_FAMILIES,
    `${path}.targetPayloadDigests`,
  );
  const targetPayloadGenerations: Partial<
    Record<ControlPlanePayloadFamily, number>
  > = {};
  const targetPayloadDigests: Partial<
    Record<ControlPlanePayloadFamily, string>
  > = {};
  for (const family of CONTROL_PLANE_PAYLOAD_FAMILIES) {
    const pin = validateRollbackPinFamily({
      generationsValue,
      digestsValue,
      family,
      path,
    });
    if (pin === undefined) continue;
    assignPayloadFamilyValue(targetPayloadGenerations, family, pin.generation);
    assignPayloadFamilyValue(targetPayloadDigests, family, pin.digest);
  }
  if (Object.keys(targetPayloadGenerations).length === 0) {
    contractError(
      'CP_CONTRACT_ROLLBACK_PIN_REQUIRED',
      `${path} must pin at least one last-known-good payload generation and digest.`,
    );
  }
  return Object.freeze({
    targetPayloadGenerations: Object.freeze(targetPayloadGenerations),
    targetPayloadDigests: Object.freeze(targetPayloadDigests),
  });
}

function scanDistributionObject(
  value: Record<string, unknown>,
  path: string,
): void {
  for (const [key, item] of Object.entries(value)) {
    if (PROHIBITED_KEY_NAMES.has(key.toLowerCase())) {
      contractError(
        'CP_CONTRACT_PROHIBITED_DISTRIBUTED_FIELD',
        'Distributed bundle contains a prohibited credential, key, source, or tool-input field.',
      );
    }
    scanDistributionMinimization(item, `${path}.${key}`);
  }
}

function isArmorWhitespace(character: string): boolean {
  return (
    character === ' ' ||
    character === '\t' ||
    character === '\r' ||
    character === '\n'
  );
}

function isArmorLabelCharacter(character: string): boolean {
  const code = character.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) ||
    (code >= 48 && code <= 57) ||
    character === ' '
  );
}

function isArmorDashCount(count: number): boolean {
  return count === 4 || count === 5;
}

function dashRunLength(value: string, startIndex: number): number {
  let endIndex = startIndex;
  while (value.charAt(endIndex) === '-') endIndex += 1;
  return endIndex - startIndex;
}

function armorWhitespaceEnd(value: string, startIndex: number): number {
  let endIndex = startIndex;
  while (isArmorWhitespace(value.charAt(endIndex))) endIndex += 1;
  return endIndex;
}

function isArmorLabel(label: string): boolean {
  if (label.length === 0) return false;
  for (let index = 0; index < label.length; index += 1) {
    if (!isArmorLabelCharacter(label.charAt(index))) return false;
  }
  return true;
}

function armorLabelEnd(value: string, startIndex: number): number {
  let endIndex = startIndex;
  while (endIndex < value.length && value.charAt(endIndex) !== '-') {
    endIndex += 1;
  }
  return endIndex;
}

function armorLabelAt(value: string, startIndex: number): string | undefined {
  if (!isArmorDashCount(dashRunLength(value, startIndex))) return undefined;
  let index = armorWhitespaceEnd(
    value,
    startIndex + dashRunLength(value, startIndex),
  );
  if (!value.startsWith('BEGIN', index)) return undefined;
  index += 'BEGIN'.length;
  if (!isArmorWhitespace(value.charAt(index))) return undefined;
  const labelStart = armorWhitespaceEnd(value, index);
  const labelEnd = armorLabelEnd(value, labelStart);
  if (!isArmorDashCount(dashRunLength(value, labelEnd))) return undefined;
  const label = value.slice(labelStart, labelEnd).trimEnd();
  return isArmorLabel(label) ? label : undefined;
}

function isPrivateKeyArmorLabel(label: string | undefined): boolean {
  return (
    label !== undefined &&
    (label.endsWith('PRIVATE KEY') || label.endsWith('PRIVATE KEY BLOCK'))
  );
}

function hasPrivateKeyMaterial(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    if (value.charAt(index) !== '-' || value.charAt(index - 1) === '-') {
      continue;
    }
    if (isPrivateKeyArmorLabel(armorLabelAt(value, index))) return true;
  }
  return false;
}

function scanDistributionScalar(value: unknown): void {
  if (typeof value !== 'string') return;
  if (!hasPrivateKeyMaterial(value)) return;
  contractError(
    'CP_CONTRACT_PROHIBITED_PRIVATE_KEY_MATERIAL',
    'Distributed bundle contains private-key-shaped material.',
  );
}

export function scanDistributionMinimization(
  value: unknown,
  path: string,
): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      scanDistributionMinimization(item, `${path}/${index}`);
    });
    return;
  }
  if (typeof value !== 'object') {
    scanDistributionScalar(value);
    return;
  }
  if (value !== null) {
    scanDistributionObject(value as Record<string, unknown>, path);
  }
}
