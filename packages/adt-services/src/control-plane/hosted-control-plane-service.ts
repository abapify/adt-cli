/**
 * Transport-agnostic reference hosted control-plane service core.
 *
 * This is local/reference evidence only. It does not sign bundles, custody
 * signing keys, provide production multi-tenant SaaS isolation, or claim HA/DR.
 */

import {
  requireValidControlPlaneBundle,
  validateControlPlaneBundle,
} from './bundle';
import {
  canonicalizeControlPlaneJson,
  digestControlPlaneJson,
} from './canonical';
import { isoTimestampAtMs, parseIsoTimestamp } from './iso-timestamp';
import { finalizeReport } from './validation-report';
import {
  type ControlPlaneBundleValidationInput,
  type ControlPlaneObservedBundleState,
  type ControlPlaneValidationReport,
} from './types';
import {
  HOSTED_CONTROL_PLANE_BACKUP_SCHEMA_VERSION,
  HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
  HOSTED_CONTROL_PLANE_SCHEMA_VERSION,
  hostedControlPlaneError,
  HostedControlPlaneServiceError,
  type HostedControlPlaneActivationAssignment,
  type HostedControlPlaneBackup,
  type HostedControlPlaneEnrollment,
  type HostedControlPlaneHeartbeat,
  type HostedControlPlaneRecoveryClassification,
  type HostedControlPlaneRecoveryObservation,
  type HostedControlPlaneState,
  type HostedControlPlaneValidatedBundleArtifact,
} from './hosted-control-plane-types';
import {
  validateHostedControlPlaneBackupPayload,
  type HostedControlPlaneBackupValidationContext,
} from './hosted-control-plane-backup-validation';
import {
  artifactsWithValidatedBundle,
  assertActivationNotBackward,
  assertArtifactActivationWindow,
  existingActivationAssignment,
  newActivationAssignment,
  requireBundleArtifact,
  validatedBundleArtifact,
} from './hosted-control-plane-artifact-utils';
import {
  enrollmentExpired,
  parseHeartbeatInput,
  type ParsedHeartbeatInput,
} from './hosted-control-plane-heartbeat-utils';
import { classifyHostedRecoveryEvidence } from './hosted-control-plane-recovery-utils';
import {
  artifactObservedState,
  copyState,
  mergeRestoredAuditSupport,
} from './hosted-control-plane-service-state';
import { requireHostedControlPlaneOperator } from './hosted-control-plane-authorizer';
import {
  assertHostedBoundedId,
  assertHostedCredential,
  assertHostedDigest,
  assertHostedExactShape,
  assertHostedOperationInput,
} from './hosted-control-plane-input-utils';
import {
  appendRecoveryEvidence,
  boundedAppend,
  digestEquals,
  hostedExpirationReached,
  newestHostedArtifact,
  newestHostedAssignment,
} from './hosted-control-plane-state-utils';
import {
  normalizeHostedControlPlaneServiceConfig,
  type HostedControlPlaneServiceConfig,
} from './hosted-control-plane-service-config';
import {
  HOSTED_CONTROL_PLANE_MAX_COLLECTION_ITEMS,
  hostedControlPlaneSha256,
} from './hosted-control-plane-validation';
import {
  CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS,
  type ControlPlaneAuditCorrelation,
  type ControlPlaneAuditPayload,
} from './audit-contracts';
import {
  captureControlPlaneRuntimeAudit,
  type ControlPlaneAuditCaptureEvidence,
} from './audit-runtime-evidence';

export type HostedControlPlaneOperationAuditEvidence =
  | (ControlPlaneAuditCaptureEvidence & {
      /** Best-effort persistence outcome for additive audit-support metadata. */
      readonly auditSupport: 'unchanged' | 'updated' | 'update-failed';
    })
  | {
      readonly status: 'not_configured';
      readonly auditSupport: 'not_configured';
    };

export interface HostedControlPlanePublishBundleInput {
  readonly bundle: unknown;
}

export interface HostedControlPlaneArtifactResult {
  readonly artifact: HostedControlPlaneValidatedBundleArtifact;
  readonly nonClaims: readonly string[];
}

export interface HostedControlPlanePublishBundleResult extends HostedControlPlaneArtifactResult {
  readonly validationReport: ControlPlaneValidationReport;
  readonly validationReportDigest: string;
  readonly audit: HostedControlPlaneOperationAuditEvidence;
}

export class HostedControlPlaneBundleValidationError extends HostedControlPlaneServiceError {
  readonly validationReport: ControlPlaneValidationReport;

  constructor(validationReport: ControlPlaneValidationReport) {
    super(
      'HOSTED_BUNDLE_VALIDATION_FAILED',
      'hosted control-plane bundle validation failed',
    );
    this.validationReport = validationReport;
  }
}

export interface HostedControlPlaneArtifactDigestInput {
  readonly artifactDigest: string;
}

export interface HostedControlPlaneAssignmentResult {
  readonly assignment: HostedControlPlaneActivationAssignment;
  readonly artifact: HostedControlPlaneValidatedBundleArtifact;
  readonly audit: HostedControlPlaneOperationAuditEvidence;
  readonly nonClaims: readonly string[];
}

export interface HostedControlPlaneEnrollmentInput {
  readonly instanceId: string;
  /**
   * Raw high-entropy machine credential administered at enrollment and
   * presented again for instance evidence operations; only its SHA-256
   * verifier digest is persisted. Operators must generate independent
   * cryptographically random machine credentials rather than reuse passwords.
   */
  readonly instanceCredential: string;
}

export interface HostedControlPlaneEnrollmentResult {
  readonly enrollment: HostedControlPlaneEnrollment;
  readonly audit: HostedControlPlaneOperationAuditEvidence;
  readonly nonClaims: readonly string[];
}

export interface HostedControlPlaneHeartbeatInput {
  readonly instanceId: string;
  /** Raw instance credential used only for in-memory verification; never persisted or emitted. */
  readonly instanceCredential: string;
  readonly heartbeatId: string;
  readonly generation?: number;
  readonly digest?: string;
}

export interface HostedControlPlaneActivationAssignmentEvidence {
  readonly tenantId: string;
  readonly activationId: string;
  readonly artifactDigest: string;
  readonly generation: number;
  readonly assignedAt: string;
}

export interface HostedControlPlaneHeartbeatResult {
  readonly heartbeat: HostedControlPlaneHeartbeat;
  readonly assignment?: HostedControlPlaneActivationAssignmentEvidence;
  readonly recovery?: HostedControlPlaneRecoveryObservation;
  readonly nonClaims: readonly string[];
}

export interface HostedControlPlaneRecoveryInput {
  readonly instanceId: string;
  /** Raw instance credential used only for in-memory verification; never persisted or emitted. */
  readonly instanceCredential: string;
  readonly generation: number;
  readonly digest: string;
}

export interface HostedControlPlaneRecoveryPosture {
  readonly tenantId: string;
  readonly highestObserved?: ControlPlaneObservedBundleState;
  readonly currentAssignment?: HostedControlPlaneActivationAssignmentEvidence;
  readonly observations: readonly HostedControlPlaneRecoveryObservation[];
  readonly nonClaims: readonly string[];
}

export interface HostedControlPlaneBackupResult {
  readonly backup: HostedControlPlaneBackup;
  readonly backupDigest: string;
  /** Deterministic canonical serialization of the backup document. */
  readonly canonicalJson: string;
  readonly audit: HostedControlPlaneOperationAuditEvidence;
  readonly nonClaims: readonly string[];
}

export interface HostedControlPlaneBackupInput {
  readonly backup: unknown;
}

export interface HostedControlPlaneRestoreRehearsalResult {
  readonly valid: true;
  readonly tenantId: string;
  readonly deploymentId: string;
  readonly stateDigest: string;
  readonly backupDigest: string;
  readonly artifactDigests: readonly string[];
  readonly nonClaims: readonly string[];
}

export interface HostedControlPlaneRestoreResult {
  readonly restored: true;
  readonly stateDigest: string;
  readonly backupDigest: string;
  readonly audit: HostedControlPlaneOperationAuditEvidence;
  readonly nonClaims: readonly string[];
}

export interface HostedControlPlaneSupportArtifactEvidence {
  readonly artifactDigest: string;
  readonly bundleId: string;
  readonly generation: number;
  readonly activationAt: string;
  readonly expiresAt: string;
  readonly evidenceClass: string;
}

export interface HostedControlPlaneSupportEnrollmentEvidence {
  readonly instanceId: string;
  readonly enrolledAt: string;
  readonly enrollmentExpiresAt: string;
  readonly leaseExpiresAt: string;
}

/**
 * Redacted support/status evidence. Never carries raw bundle payloads,
 * signatures, public-key material, credential material, or credential
 * verifier digests; only bounded counts, digests, generations, expiries,
 * evidence classes, audit-support state, and fixed non-claims.
 */
export interface HostedControlPlaneSupportStatus {
  readonly schemaVersion: typeof HOSTED_CONTROL_PLANE_SCHEMA_VERSION;
  readonly tenantId: string;
  readonly deploymentId: string;
  readonly generatedAt: string;
  readonly stateDigest: string;
  readonly counts: {
    readonly bundleArtifacts: number;
    readonly activationAssignments: number;
    readonly enrollments: number;
    readonly heartbeats: number;
    readonly recoveryObservations: number;
  };
  readonly artifacts: readonly HostedControlPlaneSupportArtifactEvidence[];
  readonly currentAssignment?: {
    readonly artifactDigest: string;
    readonly generation: number;
  };
  readonly enrollments: readonly HostedControlPlaneSupportEnrollmentEvidence[];
  readonly auditSupport: {
    readonly auditCapture: string;
    readonly supportEvidenceClass: string;
  };
  readonly nonClaims: readonly string[];
}

/**
 * Reference tenant-scoped service core; transport adapters remain thin.
 * Each instance serializes its own read/modify/write operations. Deployments
 * that share one store across independently constructed service instances must
 * expose them through one serialized logical writer (the reference HTTP
 * adapter does); no distributed or multi-writer authority is claimed.
 */
export class HostedControlPlaneService {
  private readonly config: HostedControlPlaneServiceConfig;
  private readonly heartbeatLeaseSeconds: number;
  private readonly enrollmentTtlSeconds: number;
  private queue: Promise<void> = Promise.resolve();

  constructor(config: HostedControlPlaneServiceConfig) {
    const normalized = normalizeHostedControlPlaneServiceConfig(config);
    this.heartbeatLeaseSeconds = normalized.heartbeatLeaseSeconds;
    this.enrollmentTtlSeconds = normalized.enrollmentTtlSeconds;
    this.config = normalized.config;
  }

  private now(): string {
    const value = this.config.now?.() ?? new Date().toISOString();
    parseIsoTimestamp(value, 'service.now');
    return value;
  }

  private nowPlusSeconds(now: string, seconds: number): string {
    return isoTimestampAtMs(
      parseIsoTimestamp(now, 'service.now') + seconds * 1000,
    );
  }

  private boundedLeaseExpiry(now: string, enrollmentExpiresAt: string): string {
    const lease = this.nowPlusSeconds(now, this.heartbeatLeaseSeconds);
    const leaseMs = parseIsoTimestamp(lease, 'service.leaseExpiresAt');
    const enrollmentMs = parseIsoTimestamp(
      enrollmentExpiresAt,
      'service.enrollmentExpiresAt',
    );
    return isoTimestampAtMs(Math.min(leaseMs, enrollmentMs));
  }

  private async serialized<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.queue.then(() => operation());
    // Keep the chain available after a rejected operation: the public promise
    // still rejects for the caller, while this internal tail is intentionally
    // settled so later serialized operations are not permanently blocked.
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async readState(): Promise<HostedControlPlaneState> {
    const state = await this.config.store.read();
    if (
      state.tenantId !== this.config.tenantId ||
      state.deploymentId !== this.config.deploymentId
    ) {
      hostedControlPlaneError(
        'HOSTED_STORE_TENANT_MISMATCH',
        'hosted control-plane state tenant or deployment does not match the configured service scope',
      );
    }
    return state;
  }

  private async mutate<T>(
    operation: (
      state: HostedControlPlaneState,
      now: string,
    ) => Promise<{ state: HostedControlPlaneState; result: T }>,
  ): Promise<T> {
    return this.serialized(async () => {
      const now = this.now();
      const state = await this.readState();
      const next = await operation(state, now);
      await this.config.store.write(next.state);
      return next.result;
    });
  }

  private async authorize(
    operation: string,
    requiredRoles: readonly (
      | 'operator_admin'
      | 'bundle_publisher'
      | 'activation_manager'
      | 'enrollment_admin'
      | 'backup_operator'
      | 'recovery_observer'
      | 'support_reader'
    )[],
    operationPayload?: unknown,
  ) {
    return requireHostedControlPlaneOperator({
      operation,
      tenantId: this.config.tenantId,
      deploymentId: this.config.deploymentId,
      requiredRoles,
      authorizer: this.config.authorizer,
      ...(operationPayload === undefined ? {} : { operationPayload }),
    });
  }

  private operatorAdministrationAuditPayload(input: {
    readonly operationId: string;
    readonly reasonCode: string;
    readonly actorDigest: string;
    readonly action?: 'configuration_change' | 'export_configuration';
  }): ControlPlaneAuditPayload {
    return Object.freeze({
      schemaVersion:
        CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS['operator-administration'],
      payloadFamily: 'operator-administration',
      action: input.action ?? 'configuration_change',
      evidenceClass: 'local_runtime',
      wired: true,
      outcome: 'success',
      actorDigest: input.actorDigest,
      operationId: input.operationId,
      reasonCode: input.reasonCode,
    });
  }

  private async emitOperationAudit(input: {
    readonly payload: ControlPlaneAuditPayload;
    readonly correlation?: ControlPlaneAuditCorrelation;
  }): Promise<HostedControlPlaneOperationAuditEvidence> {
    const evidence = captureControlPlaneRuntimeAudit({
      capture: this.config.auditCapture,
      payload: input.payload,
      ...(input.correlation ? { correlation: input.correlation } : {}),
    });
    if (evidence === undefined) {
      return Object.freeze({
        status: 'not_configured' as const,
        auditSupport: 'not_configured' as const,
      });
    }
    // Audit support metadata is additive best-effort evidence. Persistence
    // failure after the operation commit is never allowed to roll back or
    // otherwise change the operation outcome.
    let auditSupport: 'unchanged' | 'updated' | 'update-failed' = 'unchanged';
    try {
      await this.serialized(async () => {
        const state = await this.readState();
        const auditCapture =
          evidence.status === 'capture-failed' ||
          state.auditSupport.auditCapture === 'capture_failed'
            ? ('capture_failed' as const)
            : ('captured' as const);
        if (state.auditSupport.auditCapture !== auditCapture) {
          await this.config.store.write(
            copyState(state, {
              auditSupport: Object.freeze({
                ...state.auditSupport,
                auditCapture,
              }),
            }),
          );
          auditSupport = 'updated';
        }
      });
    } catch {
      auditSupport = 'update-failed';
    }
    return Object.freeze({ ...evidence, auditSupport });
  }

  private baseValidationInput(now: string): ControlPlaneBundleValidationInput {
    return {
      now,
      trustAnchors: this.config.trustAnchors,
      deployment: {
        deploymentId: this.config.deploymentId,
        deploymentClass: this.config.deploymentClass,
        environmentClass: this.config.environmentClass,
      },
      ...(this.config.implementationCeilingMaxima
        ? {
            implementationCeilingMaxima:
              this.config.implementationCeilingMaxima,
          }
        : {}),
      ...(this.config.unsupportedQuotaDimensions
        ? { unsupportedQuotaDimensions: this.config.unsupportedQuotaDimensions }
        : {}),
      ...(this.config.unsupportedCeilingDimensions
        ? {
            unsupportedCeilingDimensions:
              this.config.unsupportedCeilingDimensions,
          }
        : {}),
      ...(this.config.unsupportedRuntimeSurfaces
        ? { unsupportedRuntimeSurfaces: this.config.unsupportedRuntimeSurfaces }
        : {}),
      ...(this.config.environmentFingerprint
        ? { environmentFingerprint: this.config.environmentFingerprint }
        : {}),
    };
  }

  private backupValidationContext(): HostedControlPlaneBackupValidationContext {
    return {
      tenantId: this.config.tenantId,
      deploymentId: this.config.deploymentId,
      baseValidationInput: (now) => this.baseValidationInput(now),
    };
  }

  private validationInput(
    state: HostedControlPlaneState,
    now: string,
  ): ControlPlaneBundleValidationInput {
    const highest = newestHostedArtifact(state.bundleArtifacts);
    const current = this.currentAssignmentWithArtifact(
      state,
      parseIsoTimestamp(now, 'service.now'),
    );
    return {
      ...this.baseValidationInput(now),
      ...(highest ? { highestObserved: artifactObservedState(highest) } : {}),
      ...(current.artifact
        ? { current: artifactObservedState(current.artifact) }
        : {}),
    };
  }

  private publishBundleState(input: {
    readonly state: HostedControlPlaneState;
    readonly now: string;
    readonly bundle: unknown;
  }): {
    readonly state: HostedControlPlaneState;
    readonly result: Omit<HostedControlPlanePublishBundleResult, 'audit'>;
  } {
    const validationInput = this.validationInput(input.state, input.now);
    let success: ReturnType<typeof requireValidControlPlaneBundle>;
    try {
      success = requireValidControlPlaneBundle(input.bundle, validationInput);
    } catch {
      throw new HostedControlPlaneBundleValidationError(
        validateControlPlaneBundle(input.bundle, validationInput),
      );
    }
    const report = finalizeReport({
      environmentFingerprint: validationInput.environmentFingerprint,
      success,
    });
    const validationReportDigest = digestControlPlaneJson(report);
    const validatedArtifact = validatedBundleArtifact({
      tenantId: this.config.tenantId,
      success,
      report,
      validationReportDigest,
    });
    const artifact =
      input.state.bundleArtifacts.find(
        (candidate) =>
          candidate.artifactDigest === validatedArtifact.artifactDigest,
      ) ?? validatedArtifact;
    return {
      state: copyState(input.state, {
        bundleArtifacts: artifactsWithValidatedBundle(input.state, artifact),
      }),
      result: Object.freeze({
        artifact,
        validationReport: report,
        validationReportDigest,
        nonClaims: HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
      }),
    };
  }

  async publishBundle(
    input: HostedControlPlanePublishBundleInput,
  ): Promise<HostedControlPlanePublishBundleResult> {
    const authorized = await this.authorize(
      'hosted.bundle.publish',
      ['bundle_publisher'],
      input,
    );
    const payload = assertHostedOperationInput(
      input,
      ['bundle'],
      'publishBundle',
    );
    const outcome = await this.mutate(async (state, now) =>
      this.publishBundleState({ state, now, bundle: payload.bundle }),
    );
    const audit = await this.emitOperationAudit({
      payload: Object.freeze({
        schemaVersion:
          CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS['bundle-lifecycle'],
        payloadFamily: 'bundle-lifecycle',
        action: 'publication',
        evidenceClass: 'local_runtime',
        status: 'success',
        bundleId: outcome.artifact.bundleId,
        generation: outcome.artifact.generation,
        bundleDigest: outcome.artifact.artifactDigest,
        reportDigest: outcome.validationReportDigest,
      }),
      correlation: {
        bundleGeneration: outcome.artifact.generation,
        bundleDigest: outcome.artifact.artifactDigest,
        validationReportDigest: outcome.validationReportDigest,
        principalDigest: authorized.identity.operatorIdDigest,
      },
    });
    return Object.freeze({ ...outcome, audit });
  }

  async inspectBundle(
    input: HostedControlPlaneArtifactDigestInput,
  ): Promise<HostedControlPlaneArtifactResult> {
    await this.authorize('hosted.bundle.inspect', ['support_reader'], input);
    const payload = assertHostedOperationInput(
      input,
      ['artifactDigest'],
      'inspectBundle',
    );
    const artifactDigest = assertHostedDigest(
      payload.artifactDigest,
      'inspectBundle.artifactDigest',
    );
    return this.serialized(async () => {
      const state = await this.readState();
      const artifact = state.bundleArtifacts.find(
        (candidate) => candidate.artifactDigest === artifactDigest,
      );
      if (!artifact) {
        hostedControlPlaneError(
          'HOSTED_BUNDLE_ARTIFACT_NOT_FOUND',
          'hosted control-plane bundle artifact is unavailable',
        );
      }
      return Object.freeze({
        artifact,
        nonClaims: HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
      });
    });
  }

  private assignActivationState(input: {
    readonly state: HostedControlPlaneState;
    readonly now: string;
    readonly artifactDigest: string;
    readonly operatorDigest: string;
  }): {
    readonly state: HostedControlPlaneState;
    readonly result: Omit<HostedControlPlaneAssignmentResult, 'audit'>;
  } {
    const artifact = requireBundleArtifact(input.state, input.artifactDigest);
    const nowMs = parseIsoTimestamp(input.now, 'service.now');
    assertArtifactActivationWindow(artifact, nowMs);
    assertActivationNotBackward(input.state, artifact);
    const validationReport = validateControlPlaneBundle(
      artifact.signedBundle,
      this.validationInput(input.state, input.now),
    );
    if (validationReport.status !== 'pass') {
      throw new HostedControlPlaneBundleValidationError(validationReport);
    }
    const existing = existingActivationAssignment(input.state, artifact);
    if (existing) {
      return {
        state: input.state,
        result: Object.freeze({
          assignment: existing,
          artifact,
          nonClaims: HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
        }),
      };
    }
    const assignment = newActivationAssignment({
      tenantId: this.config.tenantId,
      artifact,
      assignedAt: input.now,
      assignedByOperatorDigest: input.operatorDigest,
    });
    return {
      state: copyState(input.state, {
        activationAssignments: boundedAppend(
          input.state.activationAssignments,
          assignment,
        ),
      }),
      result: Object.freeze({
        assignment,
        artifact,
        nonClaims: HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
      }),
    };
  }

  async assignActivation(
    input: HostedControlPlaneArtifactDigestInput,
  ): Promise<HostedControlPlaneAssignmentResult> {
    const authorized = await this.authorize(
      'hosted.activation.assign',
      ['activation_manager'],
      input,
    );
    const payload = assertHostedOperationInput(
      input,
      ['artifactDigest'],
      'assignActivation',
    );
    const artifactDigest = assertHostedDigest(
      payload.artifactDigest,
      'assignActivation.artifactDigest',
    );
    const outcome = await this.mutate(async (state, now) =>
      this.assignActivationState({
        state,
        now,
        artifactDigest,
        operatorDigest: authorized.identity.operatorIdDigest,
      }),
    );
    // This is control-plane assignment administration only. It must not use
    // bundle-lifecycle activation evidence because no runtime is directly
    // mutated by this reference service.
    const audit = await this.emitOperationAudit({
      payload: this.operatorAdministrationAuditPayload({
        operationId: 'hosted.activation.assign',
        reasonCode: 'HOSTED_ACTIVATION_ASSIGNMENT_ACCEPTED',
        actorDigest: authorized.identity.operatorIdDigest,
      }),
      correlation: {
        activationId: outcome.assignment.activationId,
        bundleGeneration: outcome.artifact.generation,
        bundleDigest: outcome.artifact.artifactDigest,
        principalDigest: authorized.identity.operatorIdDigest,
      },
    });
    return Object.freeze({ ...outcome, audit });
  }

  private buildEnrollment(
    instanceId: string,
    credentialDigest: string,
    now: string,
  ): HostedControlPlaneEnrollment {
    const enrollmentExpiresAt = this.nowPlusSeconds(
      now,
      this.enrollmentTtlSeconds,
    );
    return Object.freeze({
      tenantId: this.config.tenantId,
      instanceId,
      enrolledAt: now,
      enrollmentExpiresAt,
      leaseExpiresAt: this.boundedLeaseExpiry(now, enrollmentExpiresAt),
      enrollmentDigest: hostedControlPlaneSha256(
        JSON.stringify([
          this.config.tenantId,
          instanceId,
          credentialDigest,
          now,
        ]),
      ),
      instanceCredentialDigest: credentialDigest,
    });
  }

  private enrollmentsWith(
    state: HostedControlPlaneState,
    enrollment: HostedControlPlaneEnrollment,
  ): readonly HostedControlPlaneEnrollment[] {
    const enrollments = state.enrollments.filter(
      (candidate) => candidate.instanceId !== enrollment.instanceId,
    );
    if (enrollments.length !== state.enrollments.length) {
      return Object.freeze([...enrollments, enrollment]);
    }
    if (state.enrollments.length >= HOSTED_CONTROL_PLANE_MAX_COLLECTION_ITEMS) {
      hostedControlPlaneError(
        'HOSTED_CONTRACT_INPUT_TOO_LARGE',
        'hosted control-plane enrollment collection is at its bounded capacity',
      );
    }
    return Object.freeze([...enrollments, enrollment]);
  }

  async enrollInstance(
    input: HostedControlPlaneEnrollmentInput,
  ): Promise<HostedControlPlaneEnrollmentResult> {
    const authorized = await this.authorize(
      'hosted.enrollment.enroll',
      ['enrollment_admin'],
      input,
    );
    const payload = assertHostedOperationInput(
      input,
      ['instanceId', 'instanceCredential'],
      'enrollInstance',
    );
    const instanceId = assertHostedBoundedId(
      payload.instanceId,
      'enrollInstance.instanceId',
    );
    const credentialDigest = hostedControlPlaneSha256(
      assertHostedCredential(
        payload.instanceCredential,
        'enrollInstance.instanceCredential',
      ),
    );
    const outcome = await this.mutate(async (state, now) => {
      const enrollment = this.buildEnrollment(
        instanceId,
        credentialDigest,
        now,
      );
      const nextState = copyState(state, {
        enrollments: this.enrollmentsWith(state, enrollment),
      });
      return {
        state: nextState,
        result: Object.freeze({
          enrollment,
          nonClaims: HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
        }),
      };
    });
    const audit = await this.emitOperationAudit({
      payload: this.operatorAdministrationAuditPayload({
        operationId: 'hosted.enrollment.enroll',
        reasonCode: 'HOSTED_ENROLLMENT_ACCEPTED',
        actorDigest: authorized.identity.operatorIdDigest,
      }),
      correlation: {
        principalDigest: authorized.identity.operatorIdDigest,
      },
    });
    return Object.freeze({ ...outcome, audit });
  }

  /**
   * Scan all bounded enrollments without an early match exit. Unknown instance
   * ids and wrong credentials intentionally use one stable denial so machine
   * credentials do not become an enrollment-existence oracle.
   */
  private authenticatedEnrollment(
    state: HostedControlPlaneState,
    instanceId: string,
    instanceCredential: string,
  ): HostedControlPlaneEnrollment {
    const instanceIdDigest = hostedControlPlaneSha256(instanceId);
    let enrollment: HostedControlPlaneEnrollment | undefined;
    for (const candidate of state.enrollments) {
      if (
        digestEquals(
          hostedControlPlaneSha256(candidate.instanceId),
          instanceIdDigest,
        )
      ) {
        enrollment = candidate;
      }
    }
    const expectedCredentialDigest =
      enrollment?.instanceCredentialDigest ??
      hostedControlPlaneSha256('missing-hosted-control-plane-instance');
    const credentialValid = digestEquals(
      expectedCredentialDigest,
      hostedControlPlaneSha256(instanceCredential),
    );
    if (enrollment === undefined) {
      hostedControlPlaneError(
        'HOSTED_INSTANCE_EVIDENCE_INVALID',
        'hosted control-plane instance credential evidence is invalid',
      );
    }
    if (!credentialValid) {
      hostedControlPlaneError(
        'HOSTED_INSTANCE_EVIDENCE_INVALID',
        'hosted control-plane instance credential evidence is invalid',
      );
    }
    return enrollment;
  }

  private activationAssignmentEvidence(
    assignment: HostedControlPlaneActivationAssignment,
  ): HostedControlPlaneActivationAssignmentEvidence {
    return Object.freeze({
      tenantId: assignment.tenantId,
      activationId: assignment.activationId,
      artifactDigest: assignment.artifactDigest,
      generation: assignment.generation,
      assignedAt: assignment.assignedAt,
    });
  }

  private currentAssignmentWithArtifact(
    state: HostedControlPlaneState,
    nowMs: number,
  ): {
    readonly assignment?: HostedControlPlaneActivationAssignment;
    readonly artifact?: HostedControlPlaneValidatedBundleArtifact;
  } {
    const assignment = newestHostedAssignment(state.activationAssignments);
    if (!assignment) return {};
    const artifact = state.bundleArtifacts.find(
      (candidate) => candidate.artifactDigest === assignment.artifactDigest,
    );
    if (!artifact) return {};
    if (
      nowMs < parseIsoTimestamp(artifact.activationAt, 'artifact.activationAt')
    ) {
      return {};
    }
    if (hostedExpirationReached(artifact.expiresAt, nowMs)) return {};
    return { assignment, artifact };
  }

  private classifyRecovery(input: {
    readonly state: HostedControlPlaneState;
    readonly enrollment: HostedControlPlaneEnrollment;
    readonly generation: number;
    readonly digest: string;
    readonly nowMs: number;
  }): HostedControlPlaneRecoveryClassification {
    const artifactAtGeneration = input.state.bundleArtifacts.find(
      (artifact) => artifact.generation === input.generation,
    );
    const activeArtifact = this.currentAssignmentWithArtifact(
      input.state,
      input.nowMs,
    ).artifact;
    return classifyHostedRecoveryEvidence({
      expired: enrollmentExpired(input.enrollment, input.nowMs),
      generation: input.generation,
      digest: input.digest,
      highestArtifact: newestHostedArtifact(input.state.bundleArtifacts),
      artifactAtGeneration,
      activeArtifact,
    });
  }

  private heartbeatStatus(
    expired: boolean,
    replay: boolean,
  ): HostedControlPlaneHeartbeat['status'] {
    if (expired) return 'expired';
    if (replay) return 'rejected';
    return 'accepted';
  }

  private buildHeartbeat(input: {
    readonly parsed: ParsedHeartbeatInput;
    readonly now: string;
    readonly leaseExpiresAt: string;
    readonly heartbeatDigest: string;
    readonly status: HostedControlPlaneHeartbeat['status'];
  }): HostedControlPlaneHeartbeat {
    return Object.freeze({
      tenantId: this.config.tenantId,
      instanceId: input.parsed.instanceId,
      observedAt: input.now,
      leaseExpiresAt: input.leaseExpiresAt,
      heartbeatDigest: input.heartbeatDigest,
      status: input.status,
      ...(input.parsed.generation === undefined
        ? {}
        : { generation: input.parsed.generation }),
      ...(input.parsed.digest === undefined
        ? {}
        : { digest: input.parsed.digest }),
    });
  }

  private enrollmentsAfterHeartbeat(input: {
    readonly state: HostedControlPlaneState;
    readonly instanceId: string;
    readonly accepted: boolean;
    readonly leaseExpiresAt: string;
  }): readonly HostedControlPlaneEnrollment[] {
    return input.state.enrollments.map((candidate) => {
      if (candidate.instanceId !== input.instanceId) return candidate;
      if (!input.accepted) return candidate;
      return Object.freeze({
        ...candidate,
        leaseExpiresAt: input.leaseExpiresAt,
      });
    });
  }

  private applyHeartbeat(
    state: HostedControlPlaneState,
    parsed: ParsedHeartbeatInput,
    now: string,
  ): {
    readonly state: HostedControlPlaneState;
    readonly heartbeat: HostedControlPlaneHeartbeat;
    readonly enrollment: HostedControlPlaneEnrollment;
    readonly accepted: boolean;
  } {
    const enrollment = this.authenticatedEnrollment(
      state,
      parsed.instanceId,
      parsed.instanceCredential,
    );
    const nowMs = parseIsoTimestamp(now, 'service.now');
    const expired = enrollmentExpired(enrollment, nowMs);
    const heartbeatDigest = hostedControlPlaneSha256(
      JSON.stringify([
        this.config.tenantId,
        parsed.instanceId,
        parsed.heartbeatId,
      ]),
    );
    const replay = state.heartbeats.some(
      (candidate) =>
        candidate.instanceId === parsed.instanceId &&
        candidate.heartbeatDigest === heartbeatDigest &&
        candidate.status === 'accepted',
    );
    const accepted = this.heartbeatStatus(expired, replay) === 'accepted';
    const leaseExpiresAt = accepted
      ? this.boundedLeaseExpiry(now, enrollment.enrollmentExpiresAt)
      : enrollment.leaseExpiresAt;
    const heartbeat = this.buildHeartbeat({
      parsed,
      now,
      leaseExpiresAt,
      heartbeatDigest,
      status: this.heartbeatStatus(expired, replay),
    });
    const nextState = copyState(state, {
      enrollments: Object.freeze(
        this.enrollmentsAfterHeartbeat({
          state,
          instanceId: parsed.instanceId,
          accepted,
          leaseExpiresAt,
        }),
      ),
      heartbeats: boundedAppend(state.heartbeats, heartbeat),
    });
    return Object.freeze({
      state: nextState,
      heartbeat,
      enrollment,
      accepted,
    });
  }

  async heartbeat(
    input: HostedControlPlaneHeartbeatInput,
  ): Promise<HostedControlPlaneHeartbeatResult> {
    const parsed = parseHeartbeatInput(input);
    return this.mutate(async (state, now) => {
      const applied = this.applyHeartbeat(state, parsed, now);
      const recovery = this.recoveryForHeartbeat({
        state: applied.state,
        enrollment: applied.enrollment,
        parsed,
        now,
        accepted: applied.accepted,
      });
      const finalState = recovery
        ? copyState(applied.state, {
            // Heartbeat renewal must not depend on evidence-ledger capacity.
            // Automatic telemetry retains bounded newest evidence; direct
            // recovery recording below remains fail-closed at the same bound.
            recoveryObservations: boundedAppend(
              applied.state.recoveryObservations,
              recovery,
              HOSTED_CONTROL_PLANE_MAX_COLLECTION_ITEMS,
            ),
          })
        : applied.state;
      const current = this.currentAssignmentWithArtifact(
        finalState,
        parseIsoTimestamp(now, 'service.now'),
      );
      return {
        state: finalState,
        result: Object.freeze({
          heartbeat: applied.heartbeat,
          ...(applied.accepted && current.assignment
            ? {
                assignment: this.activationAssignmentEvidence(
                  current.assignment,
                ),
              }
            : {}),
          ...(recovery ? { recovery } : {}),
          nonClaims: HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
        }),
      };
    });
  }

  private recoveryForHeartbeat(input: {
    readonly state: HostedControlPlaneState;
    readonly enrollment: HostedControlPlaneEnrollment;
    readonly parsed: ParsedHeartbeatInput;
    readonly now: string;
    readonly accepted: boolean;
  }): HostedControlPlaneRecoveryObservation | undefined {
    if (!input.accepted) return undefined;
    if (input.parsed.generation === undefined) return undefined;
    if (input.parsed.digest === undefined) return undefined;
    return this.recordObservationInState({
      state: input.state,
      enrollment: input.enrollment,
      generation: input.parsed.generation,
      digest: input.parsed.digest,
      now: input.now,
    }).observation;
  }

  private recordObservationInState(input: {
    readonly state: HostedControlPlaneState;
    readonly enrollment: HostedControlPlaneEnrollment;
    readonly generation: number;
    readonly digest: string;
    readonly now: string;
  }): { readonly observation: HostedControlPlaneRecoveryObservation } {
    const nowMs = parseIsoTimestamp(input.now, 'service.now');
    return {
      observation: Object.freeze({
        tenantId: this.config.tenantId,
        instanceId: input.enrollment.instanceId,
        observedAt: input.now,
        generation: input.generation,
        digest: input.digest,
        classification: this.classifyRecovery({
          state: input.state,
          enrollment: input.enrollment,
          generation: input.generation,
          digest: input.digest,
          nowMs,
        }),
      }),
    };
  }

  async recordRecoveryObservation(
    input: HostedControlPlaneRecoveryInput,
  ): Promise<HostedControlPlaneRecoveryObservation> {
    const payload = assertHostedOperationInput(
      input,
      ['instanceId', 'instanceCredential', 'generation', 'digest'],
      'recordRecoveryObservation',
    );
    const instanceId = assertHostedBoundedId(
      payload.instanceId,
      'recovery.instanceId',
    );
    const instanceCredential = assertHostedCredential(
      payload.instanceCredential,
      'recovery.instanceCredential',
    );
    if (
      !Number.isSafeInteger(payload.generation) ||
      (payload.generation as number) < 1
    ) {
      hostedControlPlaneError(
        'HOSTED_CONTRACT_INPUT_INVALID',
        'recovery.generation must be a positive safe integer',
      );
    }
    const generation = payload.generation as number;
    const digest = assertHostedDigest(payload.digest, 'recovery.digest');
    return this.mutate(async (state, now) => {
      const enrollment = this.authenticatedEnrollment(
        state,
        instanceId,
        instanceCredential,
      );
      // Expired enrollments may still contribute bounded recovery evidence so
      // expired leases remain explicit; classification never creates authority
      // and the bounded evidence ledger cannot grow without limit.
      const { observation } = this.recordObservationInState({
        state,
        enrollment,
        generation,
        digest,
        now,
      });
      const nextState = copyState(state, {
        recoveryObservations: appendRecoveryEvidence(
          state.recoveryObservations,
          observation,
          HOSTED_CONTROL_PLANE_MAX_COLLECTION_ITEMS,
        ),
      });
      return { state: nextState, result: observation };
    });
  }

  async reconcileRecovery(): Promise<HostedControlPlaneRecoveryPosture> {
    await this.authorize('hosted.recovery.reconcile', ['recovery_observer']);
    return this.serialized(async () => {
      const state = await this.readState();
      const highest = newestHostedArtifact(state.bundleArtifacts);
      const current = this.currentAssignmentWithArtifact(
        state,
        parseIsoTimestamp(this.now(), 'service.now'),
      ).assignment;
      return Object.freeze({
        tenantId: this.config.tenantId,
        ...(highest ? { highestObserved: artifactObservedState(highest) } : {}),
        ...(current
          ? { currentAssignment: this.activationAssignmentEvidence(current) }
          : {}),
        observations: Object.freeze([...state.recoveryObservations]),
        nonClaims: HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
      });
    });
  }

  /**
   * Deterministic operator backup export. Backup confidentiality and custody
   * are operator-owned; the document never carries operator credentials, raw
   * instance credentials, signing secrets, bearer tokens, or private keys.
   */
  async exportBackup(): Promise<HostedControlPlaneBackupResult> {
    const authorized = await this.authorize('hosted.backup.export', [
      'backup_operator',
    ]);
    const outcome = await this.serialized(async () => {
      const now = this.now();
      const state = await this.readState();
      const unsignedDocument: Omit<HostedControlPlaneBackup, 'backupDigest'> = {
        schemaVersion: HOSTED_CONTROL_PLANE_BACKUP_SCHEMA_VERSION,
        tenantId: this.config.tenantId,
        deploymentId: this.config.deploymentId,
        generatedAt: now,
        stateDigest: digestControlPlaneJson(state),
        artifactMetadata: state.bundleArtifacts.map((artifact) =>
          Object.freeze({
            artifactDigest: artifact.artifactDigest,
            bundleId: artifact.bundleId,
            generation: artifact.generation,
            activationAt: artifact.activationAt,
            expiresAt: artifact.expiresAt,
            evidenceClass: artifact.evidenceClass,
          }),
        ),
        counts: Object.freeze({
          bundleArtifacts: state.bundleArtifacts.length,
          activationAssignments: state.activationAssignments.length,
          enrollments: state.enrollments.length,
          heartbeats: state.heartbeats.length,
          recoveryObservations: state.recoveryObservations.length,
        }),
        state,
        nonClaims: HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
      };
      const backupDigest = digestControlPlaneJson(unsignedDocument);
      const backup: HostedControlPlaneBackup = Object.freeze({
        ...unsignedDocument,
        backupDigest,
      });
      return Object.freeze({
        backup,
        backupDigest,
        canonicalJson: canonicalizeControlPlaneJson(backup),
        nonClaims: HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
      });
    });
    const audit = await this.emitOperationAudit({
      payload: this.operatorAdministrationAuditPayload({
        operationId: 'hosted.backup.export',
        reasonCode: 'HOSTED_BACKUP_EXPORTED',
        actorDigest: authorized.identity.operatorIdDigest,
        action: 'export_configuration',
      }),
      correlation: {
        principalDigest: authorized.identity.operatorIdDigest,
      },
    });
    return Object.freeze({ ...outcome, audit });
  }

  /**
   * Validate the shallow operation wrapper without deep traversal; the nested
   * backup document receives its own bounded validation at its document root.
   */
  private backupOperationPayload(input: unknown, path: string): unknown {
    return assertHostedExactShape(input, ['backup'], path).backup;
  }

  /** Validation-only restore rehearsal; never mutates reference state. */
  async rehearseRestore(
    input: HostedControlPlaneBackupInput,
  ): Promise<HostedControlPlaneRestoreRehearsalResult> {
    await this.authorize('hosted.backup.rehearse', ['backup_operator'], input);
    const backupInput = this.backupOperationPayload(input, 'rehearseRestore');
    return this.serialized(async () => {
      const now = this.now();
      const currentState = await this.readState();
      const { state, backupDigest } = validateHostedControlPlaneBackupPayload(
        backupInput,
        now,
        currentState,
        this.backupValidationContext(),
      );
      return Object.freeze({
        valid: true as const,
        tenantId: this.config.tenantId,
        deploymentId: this.config.deploymentId,
        stateDigest: digestControlPlaneJson(state),
        backupDigest,
        artifactDigests: Object.freeze(
          state.bundleArtifacts.map((artifact) => artifact.artifactDigest),
        ),
        nonClaims: HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
      });
    });
  }

  /**
   * Explicit restore. Rehearsal validation must fully succeed before the
   * existing store replaces reference state; rejections are atomic
   * no-mutations.
   */
  async restoreBackup(
    input: HostedControlPlaneBackupInput,
  ): Promise<HostedControlPlaneRestoreResult> {
    // Restore replaces cross-domain enrollment and activation evidence, so a
    // backup-only operator cannot execute it without independent operator-admin
    // authority. Backup operators retain export and validation-only rehearsal.
    const authorized = await this.authorize(
      'hosted.backup.restore',
      ['operator_admin'],
      input,
    );
    const backupInput = this.backupOperationPayload(input, 'restoreBackup');
    const outcome = await this.mutate(async (currentState, now) => {
      const { state, backupDigest } = validateHostedControlPlaneBackupPayload(
        backupInput,
        now,
        currentState,
        this.backupValidationContext(),
      );
      // Audit failure/success metadata is monotonic evidence, not restorable
      // authority. A backup must not erase a later capture failure or success.
      const mergedState = copyState(state, {
        auditSupport: mergeRestoredAuditSupport(
          state.auditSupport,
          currentState.auditSupport,
        ),
      });
      return {
        state: mergedState,
        result: Object.freeze({
          restored: true as const,
          stateDigest: digestControlPlaneJson(mergedState),
          backupDigest,
          nonClaims: HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
        }),
      };
    });
    const audit = await this.emitOperationAudit({
      payload: this.operatorAdministrationAuditPayload({
        operationId: 'hosted.backup.restore',
        reasonCode: 'HOSTED_BACKUP_RESTORED',
        actorDigest: authorized.identity.operatorIdDigest,
      }),
      correlation: {
        principalDigest: authorized.identity.operatorIdDigest,
      },
    });
    return Object.freeze({ ...outcome, audit });
  }

  /** Redacted support/status evidence; never raw payload, key, or credential material. */
  async supportStatus(): Promise<HostedControlPlaneSupportStatus> {
    await this.authorize('hosted.support.status', ['support_reader']);
    return this.serialized(async () => {
      const now = this.now();
      const state = await this.readState();
      const assignment = this.currentAssignmentWithArtifact(
        state,
        parseIsoTimestamp(now, 'service.now'),
      ).assignment;
      return Object.freeze({
        schemaVersion: HOSTED_CONTROL_PLANE_SCHEMA_VERSION,
        tenantId: this.config.tenantId,
        deploymentId: this.config.deploymentId,
        generatedAt: now,
        stateDigest: digestControlPlaneJson(state),
        counts: Object.freeze({
          bundleArtifacts: state.bundleArtifacts.length,
          activationAssignments: state.activationAssignments.length,
          enrollments: state.enrollments.length,
          heartbeats: state.heartbeats.length,
          recoveryObservations: state.recoveryObservations.length,
        }),
        artifacts: Object.freeze(
          state.bundleArtifacts.map((artifact) =>
            Object.freeze({
              artifactDigest: artifact.artifactDigest,
              bundleId: artifact.bundleId,
              generation: artifact.generation,
              activationAt: artifact.activationAt,
              expiresAt: artifact.expiresAt,
              evidenceClass: artifact.evidenceClass,
            }),
          ),
        ),
        ...(assignment
          ? {
              currentAssignment: Object.freeze({
                artifactDigest: assignment.artifactDigest,
                generation: assignment.generation,
              }),
            }
          : {}),
        enrollments: Object.freeze(
          state.enrollments.map((enrollment) =>
            Object.freeze({
              instanceId: enrollment.instanceId,
              enrolledAt: enrollment.enrolledAt,
              enrollmentExpiresAt: enrollment.enrollmentExpiresAt,
              leaseExpiresAt: enrollment.leaseExpiresAt,
            }),
          ),
        ),
        auditSupport: Object.freeze({
          auditCapture: state.auditSupport.auditCapture,
          supportEvidenceClass: state.auditSupport.supportEvidenceClass,
        }),
        nonClaims: HOSTED_CONTROL_PLANE_FIXED_NON_CLAIMS,
      });
    });
  }
}
