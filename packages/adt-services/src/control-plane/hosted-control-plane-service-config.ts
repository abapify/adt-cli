import { validateControlPlaneTrustAnchor } from './signature';
import {
  CONTROL_PLANE_DEPLOYMENT_CLASSES,
  CONTROL_PLANE_ENVIRONMENT_CLASSES,
  type ControlPlaneBundleValidationInput,
  type ControlPlaneDeploymentClass,
  type ControlPlaneEnvironmentClass,
  type ControlPlaneTrustAnchor,
} from './types';
import type { ControlPlaneAuditCapture } from './audit-producer';
import type { HostedControlPlaneAuthorizer } from './hosted-control-plane-types';
import type { HostedControlPlaneStateStore } from './hosted-control-plane-store';
import { hostedControlPlaneError } from './hosted-control-plane-types';
import { assertHostedBoundedId } from './hosted-control-plane-input-utils';
import { HOSTED_CONTROL_PLANE_MAX_COLLECTION_ITEMS } from './hosted-control-plane-validation';

const DEFAULT_HEARTBEAT_LEASE_SECONDS = 60;
const DEFAULT_ENROLLMENT_TTL_SECONDS = 3600;
const MAX_HEARTBEAT_LEASE_SECONDS = 3600;
const MAX_ENROLLMENT_TTL_SECONDS = 24 * 3600;

export interface HostedControlPlaneServiceConfig {
  readonly tenantId: string;
  readonly deploymentId: string;
  readonly deploymentClass: ControlPlaneDeploymentClass;
  readonly environmentClass: ControlPlaneEnvironmentClass;
  readonly trustAnchors: readonly ControlPlaneTrustAnchor[];
  readonly store: HostedControlPlaneStateStore;
  readonly authorizer: HostedControlPlaneAuthorizer;
  readonly heartbeatLeaseSeconds?: number;
  readonly enrollmentTtlSeconds?: number;
  readonly implementationCeilingMaxima?: ControlPlaneBundleValidationInput['implementationCeilingMaxima'];
  readonly unsupportedQuotaDimensions?: ControlPlaneBundleValidationInput['unsupportedQuotaDimensions'];
  readonly unsupportedCeilingDimensions?: ControlPlaneBundleValidationInput['unsupportedCeilingDimensions'];
  readonly unsupportedRuntimeSurfaces?: ControlPlaneBundleValidationInput['unsupportedRuntimeSurfaces'];
  readonly environmentFingerprint?: string;
  /** Optional existing typed local audit capture seam. Capture remains additive and best-effort. */
  readonly auditCapture?: ControlPlaneAuditCapture;
  /** Operator/test clock injection. Caller input is never accepted as time. */
  readonly now?: () => string;
}

function assertPositiveSeconds(
  value: number,
  path: string,
  maximum: number,
): number {
  if (!Number.isSafeInteger(value)) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_INVALID',
      `${path} must be a positive bounded integer`,
    );
  }
  if (value < 1) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_INVALID',
      `${path} must be a positive bounded integer`,
    );
  }
  if (value > maximum) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_INVALID',
      `${path} must be a positive bounded integer`,
    );
  }
  return value;
}

export interface NormalizedHostedControlPlaneServiceConfig {
  readonly config: HostedControlPlaneServiceConfig;
  readonly heartbeatLeaseSeconds: number;
  readonly enrollmentTtlSeconds: number;
}

function assertBoundedConfigItems(length: number, path: string): void {
  if (length > HOSTED_CONTROL_PLANE_MAX_COLLECTION_ITEMS) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_TOO_LARGE',
      `${path} exceeds the bounded item count`,
    );
  }
}

function assertOptionalBoundedConfigString(
  value: string | undefined,
  path: string,
): void {
  if (value === undefined) return;
  if (value.trim() === '') {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_INVALID',
      `${path} must be a non-empty bounded string`,
    );
  }
  if (Buffer.byteLength(value, 'utf8') > 256) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_TOO_LARGE',
      `${path} exceeds the bounded byte length`,
    );
  }
}

function validateServiceConfig(config: HostedControlPlaneServiceConfig): void {
  assertHostedBoundedId(config.tenantId, 'config.tenantId');
  assertHostedBoundedId(config.deploymentId, 'config.deploymentId');
  if (!CONTROL_PLANE_DEPLOYMENT_CLASSES.includes(config.deploymentClass)) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_INVALID',
      'config.deploymentClass is unsupported',
    );
  }
  if (!CONTROL_PLANE_ENVIRONMENT_CLASSES.includes(config.environmentClass)) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_INVALID',
      'config.environmentClass is unsupported',
    );
  }
  if (config.trustAnchors.length === 0) {
    hostedControlPlaneError(
      'HOSTED_CONTRACT_INPUT_INVALID',
      'config.trustAnchors must not be empty',
    );
  }
  assertBoundedConfigItems(config.trustAnchors.length, 'config.trustAnchors');
  assertBoundedConfigItems(
    config.unsupportedQuotaDimensions?.length ?? 0,
    'config.unsupportedQuotaDimensions',
  );
  assertBoundedConfigItems(
    config.unsupportedCeilingDimensions?.length ?? 0,
    'config.unsupportedCeilingDimensions',
  );
  assertBoundedConfigItems(
    config.unsupportedRuntimeSurfaces?.length ?? 0,
    'config.unsupportedRuntimeSurfaces',
  );
  assertBoundedConfigItems(
    Object.keys(config.implementationCeilingMaxima ?? {}).length,
    'config.implementationCeilingMaxima',
  );
  assertOptionalBoundedConfigString(
    config.environmentFingerprint,
    'config.environmentFingerprint',
  );
  for (const anchor of config.trustAnchors)
    validateControlPlaneTrustAnchor(anchor);
}

function heartbeatLeaseSeconds(
  config: HostedControlPlaneServiceConfig,
): number {
  return assertPositiveSeconds(
    config.heartbeatLeaseSeconds ?? DEFAULT_HEARTBEAT_LEASE_SECONDS,
    'config.heartbeatLeaseSeconds',
    MAX_HEARTBEAT_LEASE_SECONDS,
  );
}

function enrollmentTtlSeconds(config: HostedControlPlaneServiceConfig): number {
  return assertPositiveSeconds(
    config.enrollmentTtlSeconds ?? DEFAULT_ENROLLMENT_TTL_SECONDS,
    'config.enrollmentTtlSeconds',
    MAX_ENROLLMENT_TTL_SECONDS,
  );
}

function immutableServiceConfig(
  config: HostedControlPlaneServiceConfig,
): HostedControlPlaneServiceConfig {
  return Object.freeze({
    ...config,
    trustAnchors: Object.freeze(
      config.trustAnchors.map((anchor) => Object.freeze({ ...anchor })),
    ),
    ...(config.implementationCeilingMaxima
      ? {
          implementationCeilingMaxima: Object.freeze({
            ...config.implementationCeilingMaxima,
          }),
        }
      : {}),
    ...(config.unsupportedQuotaDimensions
      ? {
          unsupportedQuotaDimensions: Object.freeze([
            ...config.unsupportedQuotaDimensions,
          ]),
        }
      : {}),
    ...(config.unsupportedCeilingDimensions
      ? {
          unsupportedCeilingDimensions: Object.freeze([
            ...config.unsupportedCeilingDimensions,
          ]),
        }
      : {}),
    ...(config.unsupportedRuntimeSurfaces
      ? {
          unsupportedRuntimeSurfaces: Object.freeze([
            ...config.unsupportedRuntimeSurfaces,
          ]),
        }
      : {}),
  });
}

export function normalizeHostedControlPlaneServiceConfig(
  config: HostedControlPlaneServiceConfig,
): NormalizedHostedControlPlaneServiceConfig {
  validateServiceConfig(config);
  return Object.freeze({
    heartbeatLeaseSeconds: heartbeatLeaseSeconds(config),
    enrollmentTtlSeconds: enrollmentTtlSeconds(config),
    config: immutableServiceConfig(config),
  });
}
