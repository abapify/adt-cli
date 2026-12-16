/**
 * Centralized audit envelope core contracts.
 *
 * These contracts are local/runtime evidence primitives only. They do not
 * implement or imply a hosted collector, immutable storage, SIEM integration,
 * SAP BTP Audit Log Service, retention engine, or compliance outcome.
 */

import type { WriteSafetyAuditEvent } from '../write-safety/audit';
import {
  WRITE_SAFETY_RISK_CLASSES,
  WRITE_SAFETY_SURFACES,
} from '../write-safety/types';
import { WRITE_SAFETY_AUDIT_SCHEMA_VERSION } from '../write-safety/audit';
import type { ControlPlaneAuditPayload } from './audit-payloads';
export type { ControlPlaneAuditPayload } from './audit-payloads';
import {
  CONTROL_PLANE_DEPLOYMENT_CLASSES,
  CONTROL_PLANE_ENVIRONMENT_CLASSES,
  CONTROL_PLANE_PAYLOAD_FAMILIES,
  CONTROL_PLANE_RUNTIME_SURFACES,
  type ControlPlaneAuditPayloadFamily,
  type ControlPlaneDeploymentContext,
  type ControlPlanePayloadFamily,
  type ControlPlaneRuntimeSurface,
} from './types';
import {
  assertExactKeys,
  assertRecord,
  isRecord,
  contractError,
  enumValue,
  requireEnumField,
  requireTimestampField,
} from './validate-core';
import {
  auditError,
  boundedStringArray,
  omitUndefinedProperties,
  optionalBoundedString,
  optionalDigest,
  optionalSafeInteger,
  requireBooleanField,
  requireBoundedString,
  requireBoundedStringField,
} from './audit-validation-core';

export const CENTRALIZED_AUDIT_ENVELOPE_SCHEMA_VERSION =
  'centralized-audit-envelope/v1';
export const CENTRALIZED_AUDIT_REDELIVERY_TUPLE_VERSION =
  'centralized-audit-redelivery/v1';
export const CONTROL_PLANE_AUDIT_CANONICALIZATION_VERSION =
  'control-plane-canonical-json/v1';

export const CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS = Object.freeze({
  'bundle-lifecycle': 'control-plane-audit-bundle-lifecycle/v1',
  'role-assignment': 'control-plane-audit-role-assignment/v1',
  'quota-accounting': 'control-plane-audit-quota-accounting/v1',
  'dynamic-pruning': 'control-plane-audit-dynamic-pruning/v1',
  'deployment-validation': 'control-plane-audit-deployment-validation/v1',
  'operator-administration': 'control-plane-audit-operator-administration/v1',
} as const);

export function controlPlaneAuditPayloadSchemaVersion(
  family: 'bundle-lifecycle',
): (typeof CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS)['bundle-lifecycle'];
export function controlPlaneAuditPayloadSchemaVersion(
  family: 'role-assignment',
): (typeof CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS)['role-assignment'];
export function controlPlaneAuditPayloadSchemaVersion(
  family: 'quota-accounting',
): (typeof CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS)['quota-accounting'];
export function controlPlaneAuditPayloadSchemaVersion(
  family: 'dynamic-pruning',
): (typeof CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS)['dynamic-pruning'];
export function controlPlaneAuditPayloadSchemaVersion(
  family: 'deployment-validation',
): (typeof CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS)['deployment-validation'];
export function controlPlaneAuditPayloadSchemaVersion(
  family: 'operator-administration',
): (typeof CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS)['operator-administration'];
export function controlPlaneAuditPayloadSchemaVersion(
  family: ControlPlaneAuditPayloadFamily,
): string;
export function controlPlaneAuditPayloadSchemaVersion(
  family: ControlPlaneAuditPayloadFamily,
): string {
  switch (family) {
    case 'bundle-lifecycle':
      return 'control-plane-audit-bundle-lifecycle/v1';
    case 'role-assignment':
      return 'control-plane-audit-role-assignment/v1';
    case 'quota-accounting':
      return 'control-plane-audit-quota-accounting/v1';
    case 'dynamic-pruning':
      return 'control-plane-audit-dynamic-pruning/v1';
    case 'deployment-validation':
      return 'control-plane-audit-deployment-validation/v1';
    case 'operator-administration':
      return 'control-plane-audit-operator-administration/v1';
    default:
      auditError(
        'CP_AUDIT_UNSUPPORTED_PAYLOAD_FAMILY',
        'payloadFamily is outside the control-plane audit family set.',
      );
  }
}

export interface ControlPlaneAuditProducerIdentity {
  readonly deploymentId: string;
  readonly deploymentClass?: ControlPlaneDeploymentContext['deploymentClass'];
  readonly environmentClass?: ControlPlaneDeploymentContext['environmentClass'];
  readonly nodeId?: string;
  readonly instanceId: string;
  readonly streamId: string;
  readonly surface?: ControlPlaneRuntimeSurface;
  readonly runtimeVersion?: string;
}

export interface ControlPlaneAuditCorrelation {
  readonly invocationId?: string;
  readonly activationId?: string;
  readonly bundleGeneration?: number;
  readonly bundleDigest?: string;
  readonly policyGenerations?: Readonly<
    Partial<Record<ControlPlanePayloadFamily, number>>
  >;
  readonly roleAssignmentGeneration?: number;
  readonly validationReportDigest?: string;
  readonly runtimeReceiptId?: string;
  readonly reservationId?: string;
  readonly projectionFingerprint?: string;
  readonly principalDigest?: string;
}

export interface ControlPlaneAuditCaptureRecovery {
  readonly firstMissingSequence: number;
  readonly lastMissingSequence: number;
  readonly missingCount: number;
  readonly reasonCode: 'CP_AUDIT_LOCAL_CAPTURE_FAILED';
  readonly observedAt: string;
}

export interface CentralizedAuditEnvelope<
  Payload = ControlPlaneAuditPayload | WriteSafetyAuditEvent,
> {
  readonly schemaVersion: typeof CENTRALIZED_AUDIT_ENVELOPE_SCHEMA_VERSION;
  readonly eventId: string;
  readonly producer: ControlPlaneAuditProducerIdentity;
  readonly producerSequence: number;
  readonly emittedAt: string;
  readonly emissionClock: {
    readonly trust: 'producer-local-observation';
  };
  readonly correlation?: ControlPlaneAuditCorrelation;
  readonly payloadSchemaVersion: string;
  readonly payloadFamily?: ControlPlaneAuditPayloadFamily;
  readonly payloadDigest: string;
  readonly previousEventDigest?: string;
  readonly captureRecovery?: ControlPlaneAuditCaptureRecovery;
  readonly eventDigest: string;
  readonly payload: Payload;
}

export type ControlPlaneAuditWriteSafetyPayload = WriteSafetyAuditEvent;

function validateWriteSafetyCoreFields(input: Record<string, unknown>): void {
  requireTimestampField(input, 'timestamp', 'writeSafetyAuditPayload');
  requireBoundedStringField(input, 'correlationId', 'writeSafetyAuditPayload');
  requireEnumField(
    input,
    'surface',
    'writeSafetyAuditPayload',
    WRITE_SAFETY_SURFACES,
  );
  requireBoundedStringField(input, 'operation', 'writeSafetyAuditPayload');
  requireEnumField(input, 'decision', 'writeSafetyAuditPayload', [
    'allow',
    'deny',
  ] as const);
  requireBoundedStringField(input, 'reasonCode', 'writeSafetyAuditPayload');
  requireBoundedStringField(input, 'reason', 'writeSafetyAuditPayload');
  requireBoundedStringField(input, 'policyVersion', 'writeSafetyAuditPayload');
  requireEnumField(input, 'evaluationPoint', 'writeSafetyAuditPayload', [
    'surface',
    'effective-transport',
  ] as const);
}

function validateWriteSafetyOptionalFields(
  input: Record<string, unknown>,
): void {
  for (const key of [
    'action',
    'objectType',
    'objectName',
    'packageName',
    'transportRequest',
    'inventoryEntryId',
  ]) {
    optionalBoundedString(input, key, 'writeSafetyAuditPayload');
  }
  const risks = Object.getOwnPropertyDescriptor(
    input,
    'effectiveRiskClasses',
  )?.value;
  const riskClasses = boundedStringArray(
    risks,
    'writeSafetyAuditPayload.effectiveRiskClasses',
    8,
  );
  riskClasses.forEach((riskClass, index) => {
    enumValue(
      riskClass,
      `writeSafetyAuditPayload.effectiveRiskClasses/${index}`,
      WRITE_SAFETY_RISK_CLASSES,
    );
  });
  for (const key of [
    'unknownOperation',
    'inputDependent',
    'mutationSuppressed',
  ]) {
    requireBooleanField(input, key, 'writeSafetyAuditPayload');
  }
}

function validateWriteSafetyPrincipal(input: Record<string, unknown>): void {
  const principal = Object.getOwnPropertyDescriptor(input, 'principal')?.value;
  if (principal === undefined) return;
  assertRecord(principal, 'writeSafetyAuditPayload.principal');
  assertExactKeys(
    principal,
    ['kind', 'id', 'agentId'],
    'writeSafetyAuditPayload.principal',
  );
  requireEnumField(principal, 'kind', 'writeSafetyAuditPayload.principal', [
    'trusted-transport',
    'connection-username',
    'unknown',
  ] as const);
  optionalBoundedString(principal, 'id', 'writeSafetyAuditPayload.principal');
  optionalBoundedString(
    principal,
    'agentId',
    'writeSafetyAuditPayload.principal',
  );
}

/** Validate the bounded write-safety payload sufficiently for envelope wrapping. */
export function validateWriteSafetyAuditPayload(
  input: unknown,
): WriteSafetyAuditEvent {
  assertRecord(input, 'writeSafetyAuditPayload');
  if (input.schemaVersion !== WRITE_SAFETY_AUDIT_SCHEMA_VERSION) {
    contractError(
      'CP_AUDIT_UNSUPPORTED_PAYLOAD_VERSION',
      'write-safety payload schemaVersion is not write-safety-audit/v1.',
    );
  }
  assertExactKeys(
    input,
    [
      'schemaVersion',
      'timestamp',
      'correlationId',
      'surface',
      'operation',
      'action',
      'decision',
      'reasonCode',
      'reason',
      'policyVersion',
      'evaluationPoint',
      'objectType',
      'objectName',
      'packageName',
      'transportRequest',
      'inventoryEntryId',
      'effectiveRiskClasses',
      'unknownOperation',
      'inputDependent',
      'mutationSuppressed',
      'principal',
    ],
    'writeSafetyAuditPayload',
  );
  validateWriteSafetyCoreFields(input);
  validateWriteSafetyOptionalFields(input);
  validateWriteSafetyPrincipal(input);
  const principal = Object.getOwnPropertyDescriptor(input, 'principal')?.value;
  return Object.freeze({
    ...omitUndefinedProperties(input),
    ...(isRecord(principal)
      ? { principal: omitUndefinedProperties(principal) }
      : {}),
  }) as unknown as WriteSafetyAuditEvent;
}

function optionalEnumValue<Value extends string>(
  value: unknown,
  allowed: readonly Value[],
  code: string,
  message: string,
): Value | undefined {
  if (value === undefined) return undefined;
  const invalid =
    typeof value !== 'string' || !allowed.includes(value as Value);
  if (invalid) contractError(code, message);
  return value as Value;
}

function optionalProducerTextFields(input: Record<string, unknown>): {
  readonly nodeId?: string;
  readonly runtimeVersion?: string;
} {
  const nodeId = optionalBoundedString(input, 'nodeId', 'auditProducer');
  const runtimeVersion = optionalBoundedString(
    input,
    'runtimeVersion',
    'auditProducer',
  );
  return {
    ...(nodeId === undefined ? {} : { nodeId }),
    ...(runtimeVersion === undefined ? {} : { runtimeVersion }),
  };
}

export function validateControlPlaneAuditProducerIdentity(
  input: unknown,
): ControlPlaneAuditProducerIdentity {
  assertRecord(input, 'auditProducer');
  assertExactKeys(
    input,
    [
      'deploymentId',
      'deploymentClass',
      'environmentClass',
      'nodeId',
      'instanceId',
      'streamId',
      'surface',
      'runtimeVersion',
    ],
    'auditProducer',
  );
  const surface = optionalEnumValue(
    Object.getOwnPropertyDescriptor(input, 'surface')?.value,
    CONTROL_PLANE_RUNTIME_SURFACES,
    'CP_AUDIT_UNSUPPORTED_SURFACE',
    'auditProducer.surface is outside the runtime surface set.',
  );
  const deploymentClass = optionalEnumValue(
    input.deploymentClass,
    CONTROL_PLANE_DEPLOYMENT_CLASSES,
    'CP_AUDIT_UNSUPPORTED_DEPLOYMENT_CLASS',
    'auditProducer.deploymentClass is outside the control-plane deployment-class set.',
  );
  const environmentClass = optionalEnumValue(
    input.environmentClass,
    CONTROL_PLANE_ENVIRONMENT_CLASSES,
    'CP_AUDIT_UNSUPPORTED_ENVIRONMENT_CLASS',
    'auditProducer.environmentClass is outside the control-plane environment-class set.',
  );
  return Object.freeze({
    deploymentId: requireBoundedStringField(
      input,
      'deploymentId',
      'auditProducer',
    ),
    instanceId: requireBoundedStringField(input, 'instanceId', 'auditProducer'),
    streamId: requireBoundedStringField(input, 'streamId', 'auditProducer'),
    ...(deploymentClass === undefined ? {} : { deploymentClass }),
    ...(environmentClass === undefined ? {} : { environmentClass }),
    ...optionalProducerTextFields(input),
    ...(surface === undefined ? {} : { surface }),
  });
}

export function validateControlPlaneAuditCorrelation(
  input: unknown,
): ControlPlaneAuditCorrelation {
  assertRecord(input, 'auditCorrelation');
  assertExactKeys(
    input,
    [
      'invocationId',
      'activationId',
      'bundleGeneration',
      'bundleDigest',
      'policyGenerations',
      'roleAssignmentGeneration',
      'validationReportDigest',
      'runtimeReceiptId',
      'reservationId',
      'projectionFingerprint',
      'principalDigest',
    ],
    'auditCorrelation',
  );
  for (const key of [
    'invocationId',
    'activationId',
    'runtimeReceiptId',
    'reservationId',
    'projectionFingerprint',
  ]) {
    optionalBoundedString(input, key, 'auditCorrelation');
  }
  optionalDigest(input, 'bundleDigest', 'auditCorrelation');
  optionalDigest(input, 'validationReportDigest', 'auditCorrelation');
  optionalDigest(input, 'principalDigest', 'auditCorrelation');
  optionalSafeInteger(input, 'bundleGeneration', 'auditCorrelation', 1);
  optionalSafeInteger(input, 'roleAssignmentGeneration', 'auditCorrelation', 1);
  const generations = Object.getOwnPropertyDescriptor(
    input,
    'policyGenerations',
  )?.value;
  if (generations !== undefined) {
    assertRecord(generations, 'auditCorrelation.policyGenerations');
    for (const [family, generation] of Object.entries(generations)) {
      const generationChecks = [
        CONTROL_PLANE_PAYLOAD_FAMILIES.includes(
          family as ControlPlanePayloadFamily,
        ),
        Number.isSafeInteger(generation),
        (generation as number) >= 1,
      ];
      if (generationChecks.some((check) => !check)) {
        contractError(
          'CP_AUDIT_INVALID_POLICY_GENERATION',
          'auditCorrelation.policyGenerations must contain positive generations keyed by payload family.',
        );
      }
    }
  }
  return Object.freeze(
    omitUndefinedProperties(input),
  ) as ControlPlaneAuditCorrelation;
}

function requiredCaptureSequence(
  input: Record<string, unknown>,
  key: 'firstMissingSequence' | 'lastMissingSequence' | 'missingCount',
): number {
  const value = optionalSafeInteger(input, key, 'auditCaptureRecovery', 1);
  if (value === undefined) {
    contractError(
      'CP_AUDIT_INVALID_CAPTURE_RECOVERY',
      'capture recovery requires bounded sequence fields.',
    );
  }
  return value;
}

export function validateCaptureRecovery(
  input: unknown,
): ControlPlaneAuditCaptureRecovery {
  assertRecord(input, 'auditCaptureRecovery');
  assertExactKeys(
    input,
    [
      'firstMissingSequence',
      'lastMissingSequence',
      'missingCount',
      'reasonCode',
      'observedAt',
    ],
    'auditCaptureRecovery',
  );
  const first = requiredCaptureSequence(input, 'firstMissingSequence');
  const last = requiredCaptureSequence(input, 'lastMissingSequence');
  const count = requiredCaptureSequence(input, 'missingCount');
  const rangeChecks = [last >= first, count === last - first + 1];
  if (rangeChecks.some((check) => !check)) {
    contractError(
      'CP_AUDIT_INVALID_CAPTURE_RECOVERY_RANGE',
      'capture recovery sequence range is contradictory.',
    );
  }
  if (input.reasonCode !== 'CP_AUDIT_LOCAL_CAPTURE_FAILED') {
    contractError(
      'CP_AUDIT_INVALID_CAPTURE_RECOVERY_REASON',
      'capture recovery reason is outside the v1 contract.',
    );
  }
  requireTimestampField(input, 'observedAt', 'auditCaptureRecovery');
  return Object.freeze({
    firstMissingSequence: first,
    lastMissingSequence: last,
    missingCount: count,
    reasonCode: 'CP_AUDIT_LOCAL_CAPTURE_FAILED' as const,
    observedAt: input.observedAt as string,
  });
}

/** Redelivery identity input. This tuple is canonicalized before becoming a digest key. */
export interface ControlPlaneAuditRedeliveryTuple {
  readonly tupleVersion: typeof CENTRALIZED_AUDIT_REDELIVERY_TUPLE_VERSION;
  readonly deploymentId: string;
  readonly instanceId: string;
  readonly streamId: string;
  readonly producerSequence: number;
  readonly eventId: string;
}

export function controlPlaneAuditRedeliveryTuple(input: {
  readonly deploymentId: string;
  readonly instanceId: string;
  readonly streamId: string;
  readonly producerSequence: number;
  readonly eventId: string;
}): ControlPlaneAuditRedeliveryTuple {
  if (
    !Number.isSafeInteger(input.producerSequence) ||
    input.producerSequence < 1
  ) {
    auditError(
      'CP_AUDIT_INVALID_PRODUCER_SEQUENCE',
      'producer sequence must be a positive safe integer.',
    );
  }
  for (const [key, value] of Object.entries({
    deploymentId: input.deploymentId,
    instanceId: input.instanceId,
    streamId: input.streamId,
    eventId: input.eventId,
  })) {
    requireBoundedString(value, `redelivery.${key}`);
  }
  return Object.freeze({
    tupleVersion: CENTRALIZED_AUDIT_REDELIVERY_TUPLE_VERSION,
    deploymentId: input.deploymentId,
    instanceId: input.instanceId,
    streamId: input.streamId,
    producerSequence: input.producerSequence,
    eventId: input.eventId,
  });
}
