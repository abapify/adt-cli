import {
  CONTROL_PLANE_DEPLOYMENT_CLASSES,
  CONTROL_PLANE_ENVIRONMENT_CLASSES,
  type ControlPlaneBundleValidationInput,
} from './types';
import { assertHexDigest, validateRollbackPins } from './bundle-metadata';
import { validateControlPlaneTrustAnchor } from './signature';
import {
  assertExactKeys,
  assertNoDuplicateValues,
  assertRecord,
  contractError,
  optionalEnumField,
  optionalPositiveIntegerField,
  optionalStringField,
  optionalTimestampField,
  requireEnumField,
  requirePositiveIntegerField,
  requireStringField,
  requireTimestampField,
} from './validate-core';

function validateObservedBundleState(value: unknown, path: string): void {
  if (value === undefined) return;
  assertRecord(value, path);
  assertExactKeys(
    value,
    ['generation', 'canonicalDigest', 'bundleId', 'expiresAt'],
    path,
  );
  requirePositiveIntegerField(value, 'generation', path);
  const digest = requireStringField(value, 'canonicalDigest', path);
  assertHexDigest(digest, `${path}.canonicalDigest`);
  optionalStringField(value, 'bundleId', path);
  optionalTimestampField(value, 'expiresAt', path);
}

function validateTrustAnchors(value: unknown[], path: string): void {
  const keyIds: string[] = [];
  value.forEach((anchorValue, index) => {
    const anchorPath = `${path}/${index}`;
    assertRecord(anchorValue, anchorPath);
    assertExactKeys(
      anchorValue,
      ['keyId', 'publicKeySpkiBase64', 'validFrom', 'validUntil'],
      anchorPath,
    );
    const keyId = requireStringField(anchorValue, 'keyId', anchorPath);
    keyIds.push(keyId);
    const publicKeySpkiBase64 = requireStringField(
      anchorValue,
      'publicKeySpkiBase64',
      anchorPath,
    );
    const validFrom = optionalTimestampField(
      anchorValue,
      'validFrom',
      anchorPath,
    );
    const validUntil = optionalTimestampField(
      anchorValue,
      'validUntil',
      anchorPath,
    );
    validateControlPlaneTrustAnchor({
      keyId,
      publicKeySpkiBase64,
      ...(validFrom === undefined ? {} : { validFrom }),
      ...(validUntil === undefined ? {} : { validUntil }),
    });
  });
  assertNoDuplicateValues(keyIds, path);
}

function validateImplementationMaxima(value: unknown, path: string): void {
  if (value === undefined) return;
  assertRecord(value, path);
  assertExactKeys(
    value,
    [
      'edge_admission_rate',
      'invocation_dispatch',
      'sap_concurrency',
      'sap_request_rate',
      'session_concurrency',
      'queue_occupancy',
      'queue_wait',
      'mutation_admission',
    ],
    path,
  );
  for (const key of Object.keys(value)) {
    requirePositiveIntegerField(value, key, path);
  }
}

function validateRollbackValidationInput(value: unknown, path: string): void {
  if (value === undefined) return;
  assertRecord(value, path);
  assertExactKeys(value, ['pins', 'lastKnownGoodBundleExpiresAt'], path);
  validateRollbackPins(value.pins, `${path}.pins`);
  requireTimestampField(value, 'lastKnownGoodBundleExpiresAt', path);
}

function validateRotationContinuityInput(value: unknown, path: string): void {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    contractError(
      'CP_VALIDATION_INPUT_MALFORMED_ROTATION_EVIDENCE',
      `${path} must be an array when present.`,
    );
  }
  value.forEach((item, index) => {
    const itemPath = `${path}/${index}`;
    assertRecord(item, itemPath);
    assertExactKeys(
      item,
      ['evidenceType', 'fromKeyId', 'toKeyId', 'evidenceDigest', 'generation'],
      itemPath,
    );
    requireEnumField(item, 'evidenceType', itemPath, [
      'trusted-key-signature',
      'preauthorized-next-key-digest',
      'operator-re-enrollment',
    ] as const);
    requireStringField(item, 'fromKeyId', itemPath);
    requireStringField(item, 'toKeyId', itemPath);
    const evidenceDigest = optionalStringField(
      item,
      'evidenceDigest',
      itemPath,
    );
    if (evidenceDigest !== undefined) {
      assertHexDigest(evidenceDigest, `${itemPath}.evidenceDigest`);
    }
    optionalPositiveIntegerField(item, 'generation', itemPath);
  });
}

function validateUnsupportedDimensionList(
  value: unknown,
  allowed: readonly string[],
  path: string,
): void {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    contractError(
      'CP_VALIDATION_INPUT_MALFORMED_UNSUPPORTED_DIMENSIONS',
      `${path} must be an array when present.`,
    );
  }
  for (const dimension of value) {
    if (typeof dimension !== 'string' || !allowed.includes(dimension)) {
      contractError(
        'CP_VALIDATION_INPUT_MALFORMED_UNSUPPORTED_DIMENSIONS',
        `${path} contains an unknown value.`,
      );
    }
  }
}

function validateObservedChainConsistency(
  input: Record<string, unknown>,
): void {
  const highest = input.highestObserved as
    { generation?: unknown; canonicalDigest?: unknown } | undefined;
  const current = input.current as
    { generation?: unknown; canonicalDigest?: unknown } | undefined;
  if (!highest || !current) return;
  if ((highest.generation as number) < (current.generation as number)) {
    contractError(
      'CP_VALIDATION_INPUT_INCONSISTENT_CHAIN',
      'validationInput.highestObserved must not be lower than current chain state.',
    );
  }
  if (
    highest.generation === current.generation &&
    highest.canonicalDigest !== current.canonicalDigest
  ) {
    contractError(
      'CP_VALIDATION_INPUT_INCONSISTENT_CHAIN',
      'validationInput chain states conflict for the same generation.',
    );
  }
}

export function validateValidationInput(
  input: unknown,
): asserts input is ControlPlaneBundleValidationInput {
  assertRecord(input, 'validationInput');
  assertExactKeys(
    input,
    [
      'now',
      'trustAnchors',
      'deployment',
      'highestObserved',
      'current',
      'rollbackValidation',
      'rotationContinuity',
      'implementationCeilingMaxima',
      'unsupportedQuotaDimensions',
      'unsupportedCeilingDimensions',
      'unsupportedRuntimeSurfaces',
      'lastSuccessfulSyncAt',
      'environmentFingerprint',
    ],
    'validationInput',
  );
  requireTimestampField(input, 'now', 'validationInput');
  if (!Array.isArray(input.trustAnchors)) {
    contractError(
      'CP_VALIDATION_INPUT_TRUST_ANCHORS_REQUIRED',
      'validationInput.trustAnchors must be an explicit array, even when empty.',
    );
  }
  validateTrustAnchors(input.trustAnchors, 'validationInput.trustAnchors');
  assertRecord(input.deployment, 'validationInput.deployment');
  assertExactKeys(
    input.deployment,
    ['deploymentId', 'deploymentClass', 'environmentClass'],
    'validationInput.deployment',
  );
  optionalStringField(
    input.deployment,
    'deploymentId',
    'validationInput.deployment',
  );
  optionalEnumField(
    input.deployment,
    'deploymentClass',
    'validationInput.deployment',
    CONTROL_PLANE_DEPLOYMENT_CLASSES,
  );
  optionalEnumField(
    input.deployment,
    'environmentClass',
    'validationInput.deployment',
    CONTROL_PLANE_ENVIRONMENT_CLASSES,
  );
  validateObservedBundleState(
    input.highestObserved,
    'validationInput.highestObserved',
  );
  validateObservedBundleState(input.current, 'validationInput.current');
  validateRollbackValidationInput(
    input.rollbackValidation,
    'validationInput.rollbackValidation',
  );
  validateRotationContinuityInput(
    input.rotationContinuity,
    'validationInput.rotationContinuity',
  );
  validateImplementationMaxima(
    input.implementationCeilingMaxima,
    'validationInput.implementationCeilingMaxima',
  );
  validateUnsupportedDimensionList(
    input.unsupportedQuotaDimensions,
    [
      'invocation_dispatch',
      'sap_network_start',
      'mutation_dispatch',
      'sap_concurrency',
      'session_concurrency',
      'control_plane_api_operation',
    ],
    'validationInput.unsupportedQuotaDimensions',
  );
  validateUnsupportedDimensionList(
    input.unsupportedCeilingDimensions,
    [
      'edge_admission_rate',
      'invocation_dispatch',
      'sap_concurrency',
      'sap_request_rate',
      'session_concurrency',
      'queue_occupancy',
      'queue_wait',
      'mutation_admission',
    ],
    'validationInput.unsupportedCeilingDimensions',
  );
  validateUnsupportedDimensionList(
    input.unsupportedRuntimeSurfaces,
    ['cli', 'mcp_stdio', 'mcp_http', 'sdk', 'rest', 'control_plane_api'],
    'validationInput.unsupportedRuntimeSurfaces',
  );
  validateObservedChainConsistency(input);
  optionalTimestampField(input, 'lastSuccessfulSyncAt', 'validationInput');
  optionalStringField(input, 'environmentFingerprint', 'validationInput');
}
