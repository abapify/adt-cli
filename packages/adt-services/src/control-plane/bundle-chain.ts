import {
  CONTROL_PLANE_PAYLOAD_FAMILIES,
  type ControlPlaneBundle,
  type ControlPlaneBundleValidationInput,
  type ControlPlaneCeilingRule,
  type ControlPlaneDeploymentSelector,
  type ControlPlanePayloadFamily,
  type ControlPlanePayloads,
  type ControlPlaneRollbackValidationInput,
  type ControlPlaneServerCeilingProfile,
} from './types';
import { contractError, parseIsoTimestamp } from './validate-core';

function payloadFamilyValue<T>(
  value: Readonly<Partial<Record<ControlPlanePayloadFamily, T>>>,
  family: ControlPlanePayloadFamily,
): T | undefined {
  return Object.getOwnPropertyDescriptor(value, family)?.value as T | undefined;
}

function selectedValueMismatches<T>(
  selected: T | undefined,
  actual: T | undefined,
): boolean {
  if (selected === undefined) return false;
  return actual !== selected;
}

function environmentClassMismatches(
  selector: ControlPlaneDeploymentSelector,
  input: ControlPlaneBundleValidationInput,
): boolean {
  if (selector.environmentClasses === undefined) return false;
  if (input.deployment.environmentClass === undefined) return true;
  return !selector.environmentClasses.includes(
    input.deployment.environmentClass,
  );
}

function deploymentTargetError(): never {
  contractError(
    'CP_BUNDLE_DEPLOYMENT_TARGET_MISMATCH',
    'Bundle deployment selector does not match validator deployment context.',
  );
}

export function validateDeploymentTarget(
  selector: ControlPlaneDeploymentSelector,
  input: ControlPlaneBundleValidationInput,
): void {
  if (
    selectedValueMismatches(
      selector.deploymentId,
      input.deployment.deploymentId,
    )
  ) {
    deploymentTargetError();
  }
  if (
    selectedValueMismatches(
      selector.deploymentClass,
      input.deployment.deploymentClass,
    )
  ) {
    deploymentTargetError();
  }
  if (environmentClassMismatches(selector, input)) deploymentTargetError();
}

function invalidTemporalOrder(
  issued: number,
  activation: number,
  expiry: number,
): boolean {
  if (issued > activation) return true;
  return activation >= expiry;
}

export function validateTemporalWindow(
  bundle: Pick<
    ControlPlaneBundle,
    'issuedAt' | 'activationAt' | 'expiresAt' | 'maxOfflineUseSeconds'
  >,
  now: string,
): void {
  const issued = parseIsoTimestamp(bundle.issuedAt, 'bundle.issuedAt');
  const activation = parseIsoTimestamp(
    bundle.activationAt,
    'bundle.activationAt',
  );
  const expiry = parseIsoTimestamp(bundle.expiresAt, 'bundle.expiresAt');
  const nowMs = parseIsoTimestamp(now, 'validationInput.now');
  if (invalidTemporalOrder(issued, activation, expiry)) {
    contractError(
      'CP_BUNDLE_INVALID_VALIDITY_WINDOW',
      'Bundle requires issuedAt at or before activationAt and activationAt before expiresAt.',
    );
  }
  if (nowMs < activation) {
    contractError(
      'CP_BUNDLE_NOT_YET_ACTIVE',
      'Bundle activation time is in the future for validation input now.',
    );
  }
  if (nowMs >= expiry) {
    contractError(
      'CP_BUNDLE_EXPIRED',
      'Bundle expiry time has passed for validation input now.',
    );
  }
  const validitySeconds = (expiry - activation) / 1000;
  if (bundle.maxOfflineUseSeconds > validitySeconds) {
    contractError(
      'CP_BUNDLE_OFFLINE_WINDOW_EXCEEDS_VALIDITY',
      'Bundle offline-use window must not exceed activation-to-expiry validity.',
    );
  }
}

export function validateOfflineWindowCurrency(
  bundle: Pick<ControlPlaneBundle, 'maxOfflineUseSeconds'>,
  input: ControlPlaneBundleValidationInput,
): boolean {
  if (input.lastSuccessfulSyncAt === undefined) return false;
  const nowMs = parseIsoTimestamp(input.now, 'validationInput.now');
  const syncedAtMs = parseIsoTimestamp(
    input.lastSuccessfulSyncAt,
    'validationInput.lastSuccessfulSyncAt',
  );
  if (syncedAtMs > nowMs) {
    contractError(
      'CP_VALIDATION_INPUT_INCONSISTENT_OFFLINE_WINDOW',
      'validationInput.lastSuccessfulSyncAt must not be after validationInput.now.',
    );
  }
  if ((nowMs - syncedAtMs) / 1000 > bundle.maxOfflineUseSeconds) {
    contractError(
      'CP_BUNDLE_OFFLINE_WINDOW_EXHAUSTED',
      'Bundle permitted offline-use window is exhausted for the supplied synchronization evidence.',
    );
  }
  return true;
}

function validateCeilingMaximum(
  ceiling: ControlPlaneCeilingRule,
  input: ControlPlaneBundleValidationInput,
): void {
  const maximum = input.implementationCeilingMaxima?.[ceiling.dimension];
  if (maximum === undefined) {
    contractError(
      'CP_CEILING_IMPLEMENTATION_MAXIMA_MISSING',
      `No externally supplied implementation hard maximum exists for ${ceiling.dimension}.`,
    );
  }
  if (ceiling.limit > maximum) {
    contractError(
      'CP_CEILING_EXCEEDS_IMPLEMENTATION_MAXIMUM',
      `Ceiling for ${ceiling.dimension} exceeds the externally supplied implementation maximum.`,
    );
  }
}

function validateProfileCeilingMaxima(
  profile: ControlPlaneServerCeilingProfile,
  input: ControlPlaneBundleValidationInput,
): boolean {
  let enforced = true;
  const unsupported = new Set(input.unsupportedCeilingDimensions ?? []);
  const unsupportedSurfaces = new Set(input.unsupportedRuntimeSurfaces ?? []);
  for (const ceiling of profile.ceilings) {
    if (unsupported.has(ceiling.dimension)) {
      enforced = false;
      continue;
    }
    if (ceiling.surfaces.every((surface) => unsupportedSurfaces.has(surface))) {
      enforced = false;
      continue;
    }
    validateCeilingMaximum(ceiling, input);
  }
  return enforced;
}

export function validateCeilingHardMaxima(
  payloads: ControlPlanePayloads,
  input: ControlPlaneBundleValidationInput,
): boolean {
  let enforced = true;
  for (const profile of payloads.serverCeilings.profiles) {
    if (!validateProfileCeilingMaxima(profile, input)) enforced = false;
  }
  return enforced;
}

function validateRollbackTargetNotExpired(
  now: string,
  rollbackValidation: ControlPlaneRollbackValidationInput,
): void {
  const nowMs = parseIsoTimestamp(now, 'validationInput.now');
  const targetExpiry = parseIsoTimestamp(
    rollbackValidation.lastKnownGoodBundleExpiresAt,
    'validationInput.rollbackValidation.lastKnownGoodBundleExpiresAt',
  );
  if (nowMs >= targetExpiry) {
    contractError(
      'CP_ROLLBACK_TARGET_EXPIRED',
      'Expired last-known-good material cannot be resurrected as privileged authority.',
    );
  }
}

function hasRollbackTarget(
  generation: number | undefined,
  digest: string | undefined,
): boolean {
  if (generation !== undefined) return true;
  return digest !== undefined;
}

interface RollbackTargetRef {
  readonly family: ControlPlanePayloadFamily;
  readonly generation: number | undefined;
  readonly digest: string | undefined;
}

function rollbackPinMismatches(
  pins: ControlPlaneRollbackValidationInput['pins'],
  target: RollbackTargetRef,
): boolean {
  if (
    payloadFamilyValue(pins.targetPayloadGenerations, target.family) !==
    target.generation
  ) {
    return true;
  }
  return (
    payloadFamilyValue(pins.targetPayloadDigests, target.family) !==
    target.digest
  );
}

function validateRollbackPinMatches(
  bundle: ControlPlaneBundle,
  payloadDigests: Readonly<Record<ControlPlanePayloadFamily, string>>,
  rollbackValidation: ControlPlaneRollbackValidationInput,
  target: RollbackTargetRef,
): void {
  if (rollbackPinMismatches(rollbackValidation.pins, target)) {
    contractError(
      'CP_ROLLBACK_PIN_MISMATCH',
      `Rollback metadata for ${target.family} does not match externally supplied pins.`,
    );
  }
  if (
    payloadFamilyValue(bundle.policyGenerations, target.family) !==
    target.generation
  ) {
    contractError(
      'CP_ROLLBACK_GENERATION_MISMATCH',
      `Rollback payload generation for ${target.family} does not match its target pin.`,
    );
  }
  if (payloadFamilyValue(payloadDigests, target.family) !== target.digest) {
    contractError(
      'CP_ROLLBACK_DIGEST_MISMATCH',
      `Rollback payload digest for ${target.family} does not match its target pin.`,
    );
  }
}

function validateRollbackFamilyPin(
  bundle: ControlPlaneBundle,
  payloadDigests: Readonly<Record<ControlPlanePayloadFamily, string>>,
  rollbackValidation: ControlPlaneRollbackValidationInput,
  family: ControlPlanePayloadFamily,
): void {
  const rollback = bundle.rollback;
  if (rollback === undefined) return;
  const generation = payloadFamilyValue(
    rollback.targetPayloadGenerations,
    family,
  );
  const digest = payloadFamilyValue(rollback.targetPayloadDigests, family);
  if (!hasRollbackTarget(generation, digest)) return;
  validateRollbackPinMatches(bundle, payloadDigests, rollbackValidation, {
    family,
    generation,
    digest,
  });
}

function pinnedFamilies(pins: {
  readonly targetPayloadGenerations: Readonly<
    Partial<Record<ControlPlanePayloadFamily, number>>
  >;
}): readonly ControlPlanePayloadFamily[] {
  return CONTROL_PLANE_PAYLOAD_FAMILIES.filter(
    (family) =>
      payloadFamilyValue(pins.targetPayloadGenerations, family) !== undefined,
  );
}

function validateRollbackPinSetMatches(
  bundlePins: ControlPlaneBundle['rollback'],
  externalPins: ControlPlaneRollbackValidationInput['pins'],
): void {
  if (bundlePins === undefined) return;
  const expected = pinnedFamilies(externalPins);
  const actual = pinnedFamilies(bundlePins);
  if (expected.length !== actual.length) {
    contractError(
      'CP_ROLLBACK_PIN_SET_MISMATCH',
      'Bundle rollback metadata must pin exactly the externally supplied last-known-good payload family set.',
    );
  }
  if (expected.some((family, index) => family !== actual.at(index))) {
    contractError(
      'CP_ROLLBACK_PIN_SET_MISMATCH',
      'Bundle rollback metadata must pin exactly the externally supplied last-known-good payload family set.',
    );
  }
}

export function validateRollback(
  bundle: ControlPlaneBundle,
  payloadDigests: Readonly<Record<ControlPlanePayloadFamily, string>>,
  input: ControlPlaneBundleValidationInput,
): void {
  if (bundle.rollback === undefined) return;
  if (input.rollbackValidation === undefined) {
    contractError(
      'CP_ROLLBACK_EXTERNAL_PINS_REQUIRED',
      'Rollback bundles require externally supplied last-known-good pin evidence.',
    );
  }
  validateRollbackTargetNotExpired(input.now, input.rollbackValidation);
  validateRollbackPinSetMatches(bundle.rollback, input.rollbackValidation.pins);
  for (const family of CONTROL_PLANE_PAYLOAD_FAMILIES) {
    validateRollbackFamilyPin(
      bundle,
      payloadDigests,
      input.rollbackValidation,
      family,
    );
  }
}

function generationConflicts(
  generation: number,
  digest: string,
  observed: NonNullable<ControlPlaneBundleValidationInput['highestObserved']>,
): boolean {
  if (generation !== observed.generation) return false;
  return digest !== observed.canonicalDigest;
}

export function validateGenerationChain(
  bundle: ControlPlaneBundle,
  digest: string,
  input: ControlPlaneBundleValidationInput,
): boolean {
  const observed = input.highestObserved ?? input.current;
  if (!observed) return false;
  if (bundle.generation < observed.generation) {
    contractError(
      'CP_BUNDLE_GENERATION_DOWNGRADE',
      'Candidate bundle generation is lower than an already observed generation.',
    );
  }
  if (generationConflicts(bundle.generation, digest, observed)) {
    contractError(
      'CP_BUNDLE_GENERATION_CONFLICT',
      'A different bundle payload cannot reuse an already observed immutable generation.',
    );
  }
  return true;
}
