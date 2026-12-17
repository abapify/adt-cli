import { createHash } from 'node:crypto';
import {
  canonicalizeControlPlaneJson,
  digestControlPlaneJson,
} from './canonical';
import {
  validateDeploymentTarget,
  validateGenerationChain,
  validateRollback,
  validateTemporalWindow,
  validateOfflineWindowCurrency,
  validateCeilingHardMaxima,
} from './bundle-chain';
import {
  scanDistributionMinimization,
  validateDeploymentSelector,
  validateDigest,
  validateRollbackPins,
  validateSafeBaselineOverlay,
  validateSignature,
} from './bundle-metadata';
import {
  validateCrossPayloadReferences,
  validatePayloads,
  validatePolicyGenerations,
} from './payload-set';
import { verifyControlPlaneSignature } from './signature';
import {
  CONTROL_PLANE_BUNDLE_SCHEMA_VERSION,
  CONTROL_PLANE_PAYLOAD_SCHEMA_VERSIONS,
  type ControlPlaneBundle,
  type ControlPlaneBundleValidationInput,
  type ControlPlanePayloadFamily,
  type ControlPlanePayloads,
  type ControlPlaneSignedPayload,
  type ControlPlaneValidationArtifact,
  type ControlPlaneValidationCheck,
  type ControlPlaneValidationReport,
} from './types';
import { validateValidationInput } from './validation-input';
import {
  ControlPlaneReportedValidationError,
  finalizeReport,
  passCheck,
  unenforcedCheck,
  type BundleValidationSuccess,
} from './validation-report';
import {
  assertExactKeys,
  assertRecord,
  contractError,
  requirePositiveIntegerField,
  requireStringField,
  requireTimestampField,
} from './validate-core';

function payloadDigestMap(
  payloads: ControlPlanePayloads,
): Record<ControlPlanePayloadFamily, string> {
  return {
    serverCeilings: digestControlPlaneJson(payloads.serverCeilings),
    identityRoleScopes: digestControlPlaneJson(payloads.identityRoleScopes),
    quotaPolicy: digestControlPlaneJson(payloads.quotaPolicy),
    pruningPolicy: digestControlPlaneJson(payloads.pruningPolicy),
    auditExport: digestControlPlaneJson(payloads.auditExport),
    validationPolicy: digestControlPlaneJson(payloads.validationPolicy),
  };
}

function signedPayloadFromRecord(
  record: Record<string, unknown>,
): Record<string, unknown> {
  const signed: Record<string, unknown> = { ...record };
  delete signed.canonicalDigest;
  delete signed.signature;
  return signed;
}

function payloadArtifact(
  artifactType: ControlPlanePayloadFamily,
  generation: number,
  digest: string,
  schemaVersion: string,
): ControlPlaneValidationArtifact {
  return Object.freeze({ artifactType, generation, digest, schemaVersion });
}

function buildArtifacts(
  digest: string,
  bundle: ControlPlaneBundle,
  payloadDigests: Readonly<Record<ControlPlanePayloadFamily, string>>,
): readonly ControlPlaneValidationArtifact[] {
  return Object.freeze([
    Object.freeze({
      artifactType: 'bundle',
      generation: bundle.generation,
      digest,
      schemaVersion: CONTROL_PLANE_BUNDLE_SCHEMA_VERSION,
    }),
    payloadArtifact(
      'serverCeilings',
      bundle.policyGenerations.serverCeilings,
      payloadDigests.serverCeilings,
      CONTROL_PLANE_PAYLOAD_SCHEMA_VERSIONS.serverCeilings,
    ),
    payloadArtifact(
      'identityRoleScopes',
      bundle.policyGenerations.identityRoleScopes,
      payloadDigests.identityRoleScopes,
      CONTROL_PLANE_PAYLOAD_SCHEMA_VERSIONS.identityRoleScopes,
    ),
    payloadArtifact(
      'quotaPolicy',
      bundle.policyGenerations.quotaPolicy,
      payloadDigests.quotaPolicy,
      CONTROL_PLANE_PAYLOAD_SCHEMA_VERSIONS.quotaPolicy,
    ),
    payloadArtifact(
      'pruningPolicy',
      bundle.policyGenerations.pruningPolicy,
      payloadDigests.pruningPolicy,
      CONTROL_PLANE_PAYLOAD_SCHEMA_VERSIONS.pruningPolicy,
    ),
    payloadArtifact(
      'auditExport',
      bundle.policyGenerations.auditExport,
      payloadDigests.auditExport,
      CONTROL_PLANE_PAYLOAD_SCHEMA_VERSIONS.auditExport,
    ),
    payloadArtifact(
      'validationPolicy',
      bundle.policyGenerations.validationPolicy,
      payloadDigests.validationPolicy,
      CONTROL_PLANE_PAYLOAD_SCHEMA_VERSIONS.validationPolicy,
    ),
  ]);
}

function validateEnvelopePayloadSet(input: Record<string, unknown>): {
  readonly payloads: ControlPlanePayloads;
  readonly policyGenerations: ControlPlaneBundle['policyGenerations'];
} {
  const payloads = validatePayloads(input.payloads, 'bundle.payloads');
  validateCrossPayloadReferences(payloads);
  return Object.freeze({
    payloads,
    policyGenerations: validatePolicyGenerations(
      input.policyGenerations,
      'bundle.policyGenerations',
    ),
  });
}

function validateEnvelopeSchema(input: Record<string, unknown>): void {
  const schemaVersion = requireStringField(input, 'schemaVersion', 'bundle');
  if (schemaVersion !== CONTROL_PLANE_BUNDLE_SCHEMA_VERSION) {
    contractError(
      'CP_CONTRACT_UNSUPPORTED_MAJOR_VERSION',
      'bundle schemaVersion is not control-plane-bundle/v1.',
    );
  }
}

function validateEnvelope(input: Record<string, unknown>): ControlPlaneBundle {
  assertExactKeys(
    input,
    [
      'schemaVersion',
      'bundleId',
      'issuer',
      'generation',
      'issuedAt',
      'activationAt',
      'expiresAt',
      'maxOfflineUseSeconds',
      'deploymentSelector',
      'policyGenerations',
      'payloads',
      'safeBaselineOverlay',
      'rollback',
      'canonicalDigest',
      'signature',
    ],
    'bundle',
  );
  validateEnvelopeSchema(input);
  const deploymentSelector = validateDeploymentSelector(
    input.deploymentSelector,
    'bundle.deploymentSelector',
  );
  const { payloads, policyGenerations } = validateEnvelopePayloadSet(input);
  const safeBaselineOverlay = validateSafeBaselineOverlay(
    input.safeBaselineOverlay,
    'bundle.safeBaselineOverlay',
  );
  const rollback =
    input.rollback === undefined
      ? undefined
      : validateRollbackPins(input.rollback, 'bundle.rollback');
  return Object.freeze({
    schemaVersion: CONTROL_PLANE_BUNDLE_SCHEMA_VERSION,
    bundleId: requireStringField(input, 'bundleId', 'bundle'),
    issuer: requireStringField(input, 'issuer', 'bundle'),
    generation: requirePositiveIntegerField(input, 'generation', 'bundle'),
    issuedAt: requireTimestampField(input, 'issuedAt', 'bundle'),
    activationAt: requireTimestampField(input, 'activationAt', 'bundle'),
    expiresAt: requireTimestampField(input, 'expiresAt', 'bundle'),
    maxOfflineUseSeconds: requirePositiveIntegerField(
      input,
      'maxOfflineUseSeconds',
      'bundle',
    ),
    deploymentSelector,
    policyGenerations,
    payloads,
    ...(safeBaselineOverlay === undefined ? {} : { safeBaselineOverlay }),
    ...(rollback === undefined ? {} : { rollback }),
    canonicalDigest: validateDigest(
      input.canonicalDigest,
      'bundle.canonicalDigest',
    ),
    signature: validateSignature(input.signature, 'bundle.signature'),
  });
}

function validateCryptographicCoverage(
  input: Record<string, unknown>,
  bundle: ControlPlaneBundle,
  validationInput: ControlPlaneBundleValidationInput,
): {
  readonly signedPayload: ControlPlaneSignedPayload;
  readonly canonicalBytes: string;
  readonly digest: string;
} {
  const signedPayload = signedPayloadFromRecord(
    input,
  ) as ControlPlaneSignedPayload;
  const canonicalBytes = canonicalizeControlPlaneJson(signedPayload);
  const digest = createHash('sha256')
    .update(canonicalBytes, 'utf8')
    .digest('hex');
  if (digest !== bundle.canonicalDigest.value) {
    contractError(
      'CP_BUNDLE_DIGEST_MISMATCH',
      'canonicalDigest does not match the canonical signed payload.',
    );
  }
  verifyControlPlaneSignature({
    signedPayload,
    signature: bundle.signature,
    trustAnchors: validationInput.trustAnchors,
    now: validationInput.now,
  });
  return Object.freeze({ signedPayload, canonicalBytes, digest });
}

function validateStructuralBundle(
  input: unknown,
  checks: ControlPlaneValidationCheck[],
): ControlPlaneBundle {
  canonicalizeControlPlaneJson(input);
  checks.push(
    passCheck(
      'CP_VALIDATE_CANONICAL_JSON',
      'Input is deterministic JSON-compatible contract data.',
    ),
  );
  assertRecord(input, 'bundle');
  scanDistributionMinimization(input, 'bundle');
  const bundle = validateEnvelope(input);
  checks.push(
    passCheck(
      'CP_VALIDATE_ENVELOPE',
      'Required strict v1 envelope fields are valid.',
    ),
  );
  return bundle;
}

/** Validate the strict signed-bundle envelope without validating trust anchors or deployment context. */
export function requireStructurallyValidControlPlaneBundle(
  input: unknown,
): ControlPlaneBundle {
  return validateStructuralBundle(input, []);
}

function validateActivationConstraints(
  bundle: ControlPlaneBundle,
  validationInput: ControlPlaneBundleValidationInput,
  checks: ControlPlaneValidationCheck[],
): void {
  validateDeploymentTarget(bundle.deploymentSelector, validationInput);
  validateTemporalWindow(bundle, validationInput.now);
  const offlineWindowEnforced = validateOfflineWindowCurrency(
    bundle,
    validationInput,
  );
  const ceilingMaximaEnforced = validateCeilingHardMaxima(
    bundle.payloads,
    validationInput,
  );
  checks.push(
    passCheck(
      'CP_VALIDATE_DEPLOYMENT_TARGET',
      'Bundle deployment selector matches validator deployment context.',
    ),
    passCheck(
      'CP_VALIDATE_TEMPORAL_WINDOW',
      'Issue, activation, expiry, and maximum offline-window metadata are structurally consistent.',
    ),
    offlineWindowEnforced
      ? passCheck(
          'CP_VALIDATE_OFFLINE_WINDOW',
          'Last successful synchronization remains inside the permitted offline-use window.',
        )
      : unenforcedCheck(
          'CP_OFFLINE_WINDOW_UNENFORCED',
          'No last-successful-synchronization evidence was supplied; offline-window exhaustion is unenforced for this validation input.',
        ),
    ceilingMaximaEnforced
      ? passCheck(
          'CP_VALIDATE_CEILING_MAXIMA',
          'Distributed ceilings do not raise implementation hard maxima.',
        )
      : unenforcedCheck(
          'CP_CEILING_MAXIMA_UNENFORCED',
          'At least one ceiling dimension is unsupported, so implementation-maximum validation is unenforced for that dimension.',
        ),
  );
}

function validateCryptoAndChain(input: {
  readonly inputRecord: Record<string, unknown>;
  readonly bundle: ControlPlaneBundle;
  readonly validationInput: ControlPlaneBundleValidationInput;
  readonly checks: ControlPlaneValidationCheck[];
}): {
  readonly signedPayload: ControlPlaneSignedPayload;
  readonly canonicalBytes: string;
  readonly digest: string;
  readonly payloadDigests: Readonly<Record<ControlPlanePayloadFamily, string>>;
} {
  const coverage = validateCryptographicCoverage(
    input.inputRecord,
    input.bundle,
    input.validationInput,
  );
  const payloadDigests = Object.freeze(payloadDigestMap(input.bundle.payloads));
  validateRollback(input.bundle, payloadDigests, input.validationInput);
  const chainEnforced = validateGenerationChain(
    input.bundle,
    coverage.digest,
    input.validationInput,
  );
  input.checks.push(
    passCheck(
      'CP_VALIDATE_CANONICAL_DIGEST',
      'Canonical digest matches the non-self-referential signed payload.',
    ),
    passCheck(
      'CP_VALIDATE_SIGNATURE',
      'Ed25519 signature verifies against an external trust anchor.',
    ),
    input.bundle.rollback === undefined
      ? unenforcedCheck(
          'CP_ROLLBACK_PINS_UNENFORCED',
          'Bundle carries no rollback target metadata; rollback pin validation is unenforced for this artifact.',
        )
      : passCheck(
          'CP_VALIDATE_ROLLBACK_PINS',
          'Rollback payload generation and digest pins are consistent.',
        ),
    chainEnforced
      ? passCheck(
          'CP_VALIDATE_GENERATION_CHAIN',
          'Generation monotonicity and immutable-generation constraints hold.',
        )
      : unenforcedCheck(
          'CP_GENERATION_CHAIN_UNENFORCED',
          'No current or highest-observed bundle-chain evidence was supplied; anti-downgrade validation is unenforced for this offline validation input.',
        ),
  );
  return Object.freeze({ ...coverage, payloadDigests });
}

function collectUnsupportedCeilingEvidence(
  bundle: ControlPlaneBundle,
  validationInput: ControlPlaneBundleValidationInput,
  checks: ControlPlaneValidationCheck[],
): void {
  const unsupportedCeilings = new Set(
    validationInput.unsupportedCeilingDimensions ?? [],
  );
  const unsupportedSurfaces = new Set(
    validationInput.unsupportedRuntimeSurfaces ?? [],
  );
  const ceilings = bundle.payloads.serverCeilings.profiles.flatMap(
    (profile) => profile.ceilings,
  );
  for (const ceiling of ceilings) {
    const unsupportedDimension = unsupportedCeilings.has(ceiling.dimension);
    const unsupportedSurface = ceiling.surfaces.some((surface) =>
      unsupportedSurfaces.has(surface),
    );
    if (unsupportedDimension || unsupportedSurface) {
      checks.push(
        unenforcedCheck(
          'CP_CEILING_DIMENSION_UNENFORCED',
          `Ceiling dimension ${ceiling.dimension} or one of its surfaces is unsupported by the validating runtime phase.`,
        ),
      );
    }
  }
}

function collectUnsupportedQuotaEvidence(
  bundle: ControlPlaneBundle,
  validationInput: ControlPlaneBundleValidationInput,
  checks: ControlPlaneValidationCheck[],
): void {
  const unsupported = new Set(validationInput.unsupportedQuotaDimensions ?? []);
  const unsupportedSurfaces = new Set(
    validationInput.unsupportedRuntimeSurfaces ?? [],
  );
  const dimensions = bundle.payloads.quotaPolicy.profiles.flatMap(
    (profile) => profile.dimensions,
  );
  for (const dimension of dimensions) {
    if (dimension.mode === 'disabled') {
      checks.push(
        unenforcedCheck(
          'CP_QUOTA_DIMENSION_OPERATOR_DISABLED',
          `Quota dimension ${dimension.dimension} is intentionally disabled by signed operator policy.`,
        ),
      );
      continue;
    }
    const unsupportedSurface = dimension.surfaces.some((surface) =>
      unsupportedSurfaces.has(surface),
    );
    if (unsupported.has(dimension.dimension) || unsupportedSurface) {
      checks.push(
        unenforcedCheck(
          'CP_QUOTA_DIMENSION_UNENFORCED',
          `Quota dimension ${dimension.dimension} or one of its surfaces is unsupported by the validating runtime phase.`,
        ),
      );
    }
  }
}

function collectAuditExportEvidence(
  bundle: ControlPlaneBundle,
  checks: ControlPlaneValidationCheck[],
): void {
  if (bundle.payloads.auditExport.exportMode === 'disabled') {
    checks.push(
      unenforcedCheck(
        'CP_AUDIT_EXPORT_OPERATOR_DISABLED',
        'Central audit export is intentionally disabled by signed operator policy.',
      ),
    );
  }
}

function collectUnenforcedEvidence(
  bundle: ControlPlaneBundle,
  validationInput: ControlPlaneBundleValidationInput,
  checks: ControlPlaneValidationCheck[],
): void {
  collectUnsupportedCeilingEvidence(bundle, validationInput, checks);
  collectUnsupportedQuotaEvidence(bundle, validationInput, checks);
  collectAuditExportEvidence(bundle, checks);
  if ((validationInput.rotationContinuity?.length ?? 0) > 0) {
    checks.push(
      unenforcedCheck(
        'CP_KEY_ROTATION_CONTINUITY_UNENFORCED',
        'Key-rotation continuity evidence is represented as validator input only; enrollment and custody runtime are not implemented in this phase.',
      ),
    );
  }
}

function throwIfRequiredControlUnenforced(
  checks: readonly ControlPlaneValidationCheck[],
): void {
  const unenforcedRequired = checks.find(
    (check) =>
      check.status === 'unenforced' &&
      (check.code === 'CP_QUOTA_DIMENSION_UNENFORCED' ||
        check.code === 'CP_CEILING_DIMENSION_UNENFORCED'),
  );
  if (!unenforcedRequired) return;
  throw new ControlPlaneReportedValidationError(
    unenforcedRequired.code,
    'Bundle requires a ceiling or quota dimension unsupported by the validating runtime phase.',
    Object.freeze(checks),
  );
}

function requireValidBundleParts(
  input: unknown,
  validationInput: ControlPlaneBundleValidationInput,
): BundleValidationSuccess {
  const checks: ControlPlaneValidationCheck[] = [];
  const bundle = validateStructuralBundle(input, checks);
  validateActivationConstraints(bundle, validationInput, checks);
  assertRecord(input, 'bundle');
  const coverage = validateCryptoAndChain({
    inputRecord: input,
    bundle,
    validationInput,
    checks,
  });
  collectUnenforcedEvidence(bundle, validationInput, checks);
  throwIfRequiredControlUnenforced(checks);
  return Object.freeze({
    bundle,
    signedPayload: coverage.signedPayload,
    canonicalBytes: coverage.canonicalBytes,
    digest: coverage.digest,
    payloadDigests: coverage.payloadDigests,
    checks: Object.freeze(checks),
    artifacts: buildArtifacts(coverage.digest, bundle, coverage.payloadDigests),
  });
}

/**
 * Validate a bundle offline and return a deterministic operator-readable report.
 * This function intentionally does not activate or cache the bundle.
 */
export function validateControlPlaneBundle(
  bundleInput: unknown,
  validationInput: unknown,
): ControlPlaneValidationReport {
  let environmentFingerprint: string | undefined;
  try {
    validateValidationInput(validationInput);
    const typedValidationInput =
      validationInput as ControlPlaneBundleValidationInput;
    environmentFingerprint = typedValidationInput.environmentFingerprint;
    const success = requireValidBundleParts(bundleInput, typedValidationInput);
    return finalizeReport({ environmentFingerprint, success });
  } catch (error) {
    return finalizeReport({
      environmentFingerprint,
      failure: error,
      hasFailure: true,
      priorChecks:
        error instanceof ControlPlaneReportedValidationError
          ? error.reportChecks
          : undefined,
    });
  }
}

/** Throwing form for callers/tests that need the validated typed contract. */
export function requireValidControlPlaneBundle(
  bundleInput: unknown,
  validationInput: unknown,
): BundleValidationSuccess {
  validateValidationInput(validationInput);
  return requireValidBundleParts(
    bundleInput,
    validationInput as ControlPlaneBundleValidationInput,
  );
}
