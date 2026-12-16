import {
  requireValidControlPlaneBundle,
  validateControlPlaneBundle,
} from './bundle';
import { createControlPlaneAuthorizationSnapshot } from './authorization-snapshot';
import { freezeControlPlaneData } from './runtime-freeze';
import type {
  ControlPlaneActiveBundleAuthority,
  ControlPlaneAuthorizationSnapshot,
  ControlPlaneBundleActivationResult,
  ControlPlaneCandidateValidationResult,
  ControlPlaneRollbackRehearsalOptions,
  ControlPlaneRollbackRehearsalResult,
  ControlPlaneRuntimeActivationEvidence,
  ControlPlaneRuntimeOptions,
  ControlPlaneRuntimeState,
  ControlPlaneTrustedPrincipalEvidence,
} from './runtime-types';
import {
  ControlPlaneContractError,
  type ControlPlaneBundleValidationInput,
  type ControlPlaneObservedBundleState,
} from './types';
import { finalizeReport } from './validation-report';
import {
  controlPlaneBundleAuditCorrelation,
  controlPlaneBundleLifecycleAuditPayload,
  controlPlaneValidationAuditPayload,
} from './audit-bundle-evidence';
import {
  appendAuditEvidence,
  captureControlPlaneRuntimeAudit,
  type ControlPlaneAuditCaptureEvidence,
} from './audit-runtime-evidence';
import type {
  ControlPlaneAuditCorrelation,
  ControlPlaneAuditPayload,
} from './audit-contracts';
import { parseIsoTimestamp } from './validate-core';

function observedFromActivation(
  activation: ControlPlaneActiveBundleAuthority,
): NonNullable<ControlPlaneBundleValidationInput['current']> {
  return {
    generation: activation.bundle.generation,
    canonicalDigest: activation.digest,
    bundleId: activation.bundle.bundleId,
    expiresAt: activation.bundle.expiresAt,
  };
}

function authorityTimeWindowIsCurrent(input: {
  readonly nowMs: number;
  readonly activationMs: number;
  readonly expiryMs: number;
  readonly syncedAtMs: number;
}): boolean {
  if (input.nowMs < input.activationMs) return false;
  if (input.nowMs >= input.expiryMs) return false;
  return input.syncedAtMs <= input.nowMs;
}

function authorityIsCurrent(
  activation: ControlPlaneActiveBundleAuthority,
  now: string,
): boolean {
  const nowMs = parseIsoTimestamp(now, 'runtime.now');
  const activationMs = parseIsoTimestamp(
    activation.bundle.activationAt,
    'bundle.activationAt',
  );
  const expiryMs = parseIsoTimestamp(
    activation.bundle.expiresAt,
    'bundle.expiresAt',
  );
  const syncedAtMs = parseIsoTimestamp(
    activation.lastSuccessfulSyncAt,
    'activation.lastSuccessfulSyncAt',
  );
  if (
    !authorityTimeWindowIsCurrent({ nowMs, activationMs, expiryMs, syncedAtMs })
  ) {
    return false;
  }
  return (nowMs - syncedAtMs) / 1000 <= activation.bundle.maxOfflineUseSeconds;
}

function optionalField<Key extends string, Value>(
  key: Key,
  value: Value | undefined,
): Partial<Record<Key, Value>> {
  if (value === undefined) return {};
  return { [key]: value } as Partial<Record<Key, Value>>;
}

function missingSyncEvidence(
  evidence: ControlPlaneRuntimeActivationEvidence,
): boolean {
  if (typeof evidence.lastSuccessfulSyncAt !== 'string') return true;
  return evidence.lastSuccessfulSyncAt.trim() === '';
}

type BundleValidationSuccess = ReturnType<
  typeof requireValidControlPlaneBundle
>;

function freezeRuntimeOptions(
  options: ControlPlaneRuntimeOptions,
): ControlPlaneRuntimeOptions {
  // Clock and capture are behavioral hooks, not canonical contract data;
  // deep-freezing a plain-object hook breaks legitimate stateful implementations.
  const { clock, auditCapture, ...contractData } = options;
  return Object.freeze({
    ...freezeControlPlaneData(contractData),
    clock,
    ...(auditCapture ? { auditCapture } : {}),
  });
}

function activationArtifacts(input: {
  readonly success: BundleValidationSuccess;
  readonly now: string;
  readonly evidence: ControlPlaneRuntimeActivationEvidence;
  readonly environmentFingerprint?: string;
}): {
  readonly report: ReturnType<typeof finalizeReport>;
  readonly activation: ControlPlaneActiveBundleAuthority;
  readonly highestObserved: ControlPlaneObservedBundleState;
} {
  const { success, now, evidence } = input;
  return {
    report: finalizeReport({
      ...optionalField('environmentFingerprint', input.environmentFingerprint),
      success,
    }),
    activation: freezeControlPlaneData({
      bundle: success.bundle,
      digest: success.digest,
      payloadDigests: success.payloadDigests,
      activatedAt: now,
      lastSuccessfulSyncAt: evidence.lastSuccessfulSyncAt,
    }),
    highestObserved: freezeControlPlaneData({
      generation: success.bundle.generation,
      canonicalDigest: success.digest,
      bundleId: success.bundle.bundleId,
      expiresAt: success.bundle.expiresAt,
    }),
  };
}

function rejectedActivation(
  candidate: unknown,
  validationInput: ControlPlaneBundleValidationInput,
  runtime?: ControlPlaneRuntimeOptions,
): ControlPlaneBundleActivationResult {
  const report = validateControlPlaneBundle(candidate, validationInput);
  const rejectionCode = report.checks.find(
    (check) => check.status === 'fail',
  )?.code;
  const auditCapture = runtime
    ? captureBundleLifecycleEvidence({
        runtime,
        report,
        action: 'rejection',
        ...(rejectionCode ? { rejectionCode } : {}),
        mutatedRuntime: false,
      })
    : undefined;
  return Object.freeze({
    activated: false,
    report,
    ...optionalField('rejectionCode', rejectionCode),
    ...(auditCapture ? { auditCapture } : {}),
  });
}

function shouldReplaceHighestObserved(
  current: ControlPlaneObservedBundleState | undefined,
  generation: number,
): boolean {
  if (current === undefined) return true;
  return generation > current.generation;
}

function rejectedRollbackRehearsal(
  result: ControlPlaneBundleActivationResult,
  rehearsalState: ControlPlaneRuntimeState,
  runtime?: ControlPlaneRuntimeOptions,
): ControlPlaneRollbackRehearsalResult {
  return Object.freeze({
    activated: false,
    report: result.report,
    evidenceClass: 'mock',
    mutatedRuntime: false,
    rehearsalState,
    supersededGenerationReactivated: false,
    expiredLastKnownGoodResurrected: false,
    ...(runtime?.auditCapture
      ? {
          auditCapture: captureBundleLifecycleEvidence({
            runtime,
            report: result.report,
            action: 'rollback_rehearsal',
            ...(result.rejectionCode
              ? { rejectionCode: result.rejectionCode }
              : {}),
            mutatedRuntime: false,
          }),
        }
      : {}),
  });
}

function supersededGenerationReactivated(
  beforeHighest: number | undefined,
  rehearsalGeneration: number | undefined,
): boolean {
  if (beforeHighest === undefined) return false;
  if (rehearsalGeneration === undefined) return false;
  return rehearsalGeneration < beforeHighest;
}

function rollbackTargetExpiredAt(
  evidence: ControlPlaneRuntimeActivationEvidence,
  activationNow: string,
): boolean {
  if (evidence.rollbackValidation === undefined) return false;
  const nowMs = parseIsoTimestamp(activationNow, 'runtime.now');
  const expiresAtMs = parseIsoTimestamp(
    evidence.rollbackValidation.lastKnownGoodBundleExpiresAt,
    'rollbackValidation.lastKnownGoodBundleExpiresAt',
  );
  return nowMs >= expiresAtMs;
}

function expiredLastKnownGoodResurrected(
  activation: ControlPlaneActiveBundleAuthority | undefined,
  evidence: ControlPlaneRuntimeActivationEvidence,
  activationNow: string,
): boolean {
  if (activation?.bundle.rollback === undefined) return false;
  return rollbackTargetExpiredAt(evidence, activationNow);
}

function captureBundleLifecycleEvidence(input: {
  readonly runtime: ControlPlaneRuntimeOptions;
  readonly report: ControlPlaneBundleActivationResult['report'];
  readonly action: 'activation' | 'rejection' | 'rollback_rehearsal';
  readonly rejectionCode?: string;
  readonly mutatedRuntime?: boolean;
}): readonly ControlPlaneAuditCaptureEvidence[] | undefined {
  if (!input.runtime.auditCapture) return undefined;
  const correlation = controlPlaneBundleAuditCorrelation(input.report);
  let evidence: readonly ControlPlaneAuditCaptureEvidence[] = Object.freeze([]);
  evidence = appendAuditEvidence(
    evidence,
    captureControlPlaneRuntimeAudit({
      capture: input.runtime.auditCapture,
      payload: controlPlaneBundleLifecycleAuditPayload({
        report: input.report,
        action: input.action,
        ...(input.rejectionCode ? { rejectionCode: input.rejectionCode } : {}),
        ...(input.mutatedRuntime === undefined
          ? {}
          : { mutatedRuntime: input.mutatedRuntime }),
      }),
      correlation,
    }),
  );
  evidence = appendAuditEvidence(
    evidence,
    captureControlPlaneRuntimeAudit({
      capture: input.runtime.auditCapture,
      payload: controlPlaneValidationAuditPayload({
        report: input.report,
        action:
          input.action === 'rollback_rehearsal'
            ? 'rollback_rehearsal'
            : 'activation_validation',
      }),
      correlation,
    }),
  );
  return evidence;
}

/**
 * Process-local runtime consumer for already signed control-plane bundles.
 * The class deliberately has no persistence, network synchronization, or
 * enrollment behavior.
 */
type ValidatedControlPlaneBundle = ReturnType<
  typeof requireValidControlPlaneBundle
>;

export class ControlPlaneBundleRuntime {
  readonly #options: ControlPlaneRuntimeOptions;
  #current?: ControlPlaneActiveBundleAuthority;
  #highestObserved?: ControlPlaneObservedBundleState;

  constructor(options: ControlPlaneRuntimeOptions) {
    this.#options = freezeRuntimeOptions(options);
    parseIsoTimestamp(options.clock(), 'runtime.clock');
  }

  /** Current deterministic runtime time for invocation-time authority checks. */
  currentTime(): string {
    return this.#now();
  }

  #now(): string {
    const now = this.#options.clock();
    parseIsoTimestamp(now, 'runtime.clock');
    return now;
  }

  #validationInput(
    now: string,
    evidence: ControlPlaneRuntimeActivationEvidence,
  ): ControlPlaneBundleValidationInput {
    const current = this.#current
      ? observedFromActivation(this.#current)
      : undefined;
    return {
      now,
      trustAnchors: this.#options.trustAnchors,
      deployment: this.#options.deployment,
      ...optionalField('highestObserved', this.#highestObserved),
      ...optionalField('current', current),
      ...optionalField('rollbackValidation', evidence.rollbackValidation),
      ...optionalField('rotationContinuity', evidence.rotationContinuity),
      ...optionalField(
        'implementationCeilingMaxima',
        this.#options.implementationCeilingMaxima,
      ),
      ...optionalField(
        'unsupportedQuotaDimensions',
        this.#options.unsupportedQuotaDimensions,
      ),
      ...optionalField(
        'unsupportedCeilingDimensions',
        this.#options.unsupportedCeilingDimensions,
      ),
      ...optionalField(
        'unsupportedRuntimeSurfaces',
        this.#options.unsupportedRuntimeSurfaces,
      ),
      lastSuccessfulSyncAt: evidence.lastSuccessfulSyncAt,
      ...optionalField(
        'environmentFingerprint',
        this.#options.environmentFingerprint,
      ),
    };
  }

  /**
   * Validate a candidate against the same external trust/chain input activation
   * would use, without mutating current or highest-observed runtime state.
   * The returned validated-candidate metadata is deliberately limited to
   * digest/generation/policy-gate evidence and never copies payload content.
   */
  validateCandidate(
    candidate: unknown,
    evidence: ControlPlaneRuntimeActivationEvidence,
  ): ControlPlaneCandidateValidationResult {
    const now = this.#now();
    const validationInput = this.#validationInput(now, evidence);
    const syncEvidenceMissing = missingSyncEvidence(evidence);
    const syncEvidenceFailure = new ControlPlaneContractError(
      'CP_RUNTIME_SYNC_EVIDENCE_REQUIRED',
      'Runtime activation requires explicit last-successful-synchronization evidence.',
    );
    try {
      const success = requireValidControlPlaneBundle(
        candidate,
        validationInput,
      );
      const report = finalizeReport({
        ...optionalField(
          'environmentFingerprint',
          this.#options.environmentFingerprint,
        ),
        success,
        ...(syncEvidenceMissing
          ? { failure: syncEvidenceFailure, hasFailure: true }
          : {}),
      });
      if (syncEvidenceMissing) {
        return freezeControlPlaneData({
          report,
          rejectionCode: syncEvidenceFailure.code,
        });
      }
      return freezeControlPlaneData({
        report,
        validatedCandidate: {
          generation: success.bundle.generation,
          digest: success.digest,
          expiresAt: success.bundle.expiresAt,
          maxOfflineUseSeconds: success.bundle.maxOfflineUseSeconds,
          hasRollbackPins: success.bundle.rollback !== undefined,
          requiredGates: success.bundle.payloads.validationPolicy.requiredGates,
          allowedEvidenceClasses:
            success.bundle.payloads.validationPolicy.allowedEvidenceClasses,
        },
      });
    } catch {
      const report = validateControlPlaneBundle(candidate, validationInput);
      const rejectionCode = report.checks.find(
        (check) => check.status === 'fail',
      )?.code;
      return freezeControlPlaneData({
        report,
        ...optionalField('rejectionCode', rejectionCode),
      });
    }
  }

  /**
   * Create an isolated in-memory rehearsal clone with audit capture disabled.
   * Mutating the clone through the normal activation path never mutates this
   * production runtime; evidence produced by the clone remains rehearsal/mock.
   */
  createIsolatedRehearsalRuntime(): ControlPlaneBundleRuntime {
    const rehearsal = new ControlPlaneBundleRuntime({
      ...this.#options,
      auditCapture: undefined,
    });
    rehearsal.#current = this.#current;
    rehearsal.#highestObserved = this.#highestObserved;
    return rehearsal;
  }

  /** Capture bounded audit evidence through the configured runtime seam, if any. */
  captureAuditEvidence(
    payload: ControlPlaneAuditPayload,
    correlation?: ControlPlaneAuditCorrelation,
  ): ControlPlaneAuditCaptureEvidence | undefined {
    return captureControlPlaneRuntimeAudit({
      capture: this.#options.auditCapture,
      payload,
      ...(correlation ? { correlation } : {}),
    });
  }

  /** Validate then atomically replace activation state. Rejections never mutate current/highest state. */
  activateBundle(
    candidate: unknown,
    evidence: ControlPlaneRuntimeActivationEvidence,
  ): ControlPlaneBundleActivationResult {
    return this.#activateBundleAt(candidate, evidence, this.#now());
  }

  /**
   * Validate then atomically activate a rollback bundle. Unlike ordinary
   * same-digest revalidation, rollback commits require a newly issued bundle
   * generation strictly above the latest observed generation at commit time.
   */
  activateRollbackBundle(
    candidate: unknown,
    evidence: ControlPlaneRuntimeActivationEvidence,
  ): ControlPlaneBundleActivationResult {
    return this.#activateBundleAt(candidate, evidence, this.#now(), true);
  }

  #isRollbackReplayGeneration(
    generation: number,
    requireHigherObservedGeneration: boolean,
  ): boolean {
    if (!requireHigherObservedGeneration) return false;
    if (this.#highestObserved === undefined) return false;
    return generation <= this.#highestObserved.generation;
  }

  #rollbackRejectionResult(
    success: ValidatedControlPlaneBundle,
    failure: ControlPlaneContractError,
  ): ControlPlaneBundleActivationResult {
    const report = finalizeReport({
      ...optionalField(
        'environmentFingerprint',
        this.#options.environmentFingerprint,
      ),
      success,
      failure,
      hasFailure: true,
    });
    const auditCapture = captureBundleLifecycleEvidence({
      runtime: this.#options,
      report,
      action: 'rejection',
      rejectionCode: failure.code,
      mutatedRuntime: false,
    });
    return Object.freeze({
      activated: false,
      report,
      rejectionCode: failure.code,
      ...(auditCapture ? { auditCapture } : {}),
    });
  }

  #rollbackMetadataRejection(
    success: ValidatedControlPlaneBundle,
    requireHigherObservedGeneration: boolean,
  ): ControlPlaneBundleActivationResult | undefined {
    if (!requireHigherObservedGeneration) return undefined;
    if (success.bundle.rollback !== undefined) return undefined;
    return this.#rollbackRejectionResult(
      success,
      new ControlPlaneContractError(
        'CP_ROLLBACK_METADATA_REQUIRED',
        'Rollback activation requires rollback target metadata in the newly issued bundle.',
      ),
    );
  }

  #rollbackReplayRejection(
    success: ValidatedControlPlaneBundle,
    requireHigherObservedGeneration: boolean,
  ): ControlPlaneBundleActivationResult | undefined {
    if (
      !this.#isRollbackReplayGeneration(
        success.bundle.generation,
        requireHigherObservedGeneration,
      )
    ) {
      return undefined;
    }
    return this.#rollbackRejectionResult(
      success,
      new ControlPlaneContractError(
        'CP_ROLLBACK_GENERATION_NOT_FORWARD',
        'Rollback activation requires a newly issued generation above the latest observed generation at commit time.',
      ),
    );
  }

  #activateBundleAt(
    candidate: unknown,
    evidence: ControlPlaneRuntimeActivationEvidence,
    now: string,
    requireHigherObservedGeneration = false,
  ): ControlPlaneBundleActivationResult {
    if (missingSyncEvidence(evidence)) {
      throw new ControlPlaneContractError(
        'CP_RUNTIME_SYNC_EVIDENCE_REQUIRED',
        'Runtime activation requires explicit last-successful-synchronization evidence.',
      );
    }
    const validationInput = this.#validationInput(now, evidence);
    try {
      const success = requireValidControlPlaneBundle(
        candidate,
        validationInput,
      );
      const metadataRejection = this.#rollbackMetadataRejection(
        success,
        requireHigherObservedGeneration,
      );
      if (metadataRejection !== undefined) return metadataRejection;
      const replayRejection = this.#rollbackReplayRejection(
        success,
        requireHigherObservedGeneration,
      );
      if (replayRejection !== undefined) return replayRejection;
      // Build every returned/frozen value before mutating runtime state so a
      // candidate either activates completely or leaves state untouched.
      const artifacts = activationArtifacts({
        success,
        now,
        evidence,
        ...optionalField(
          'environmentFingerprint',
          this.#options.environmentFingerprint,
        ),
      });
      this.#current = artifacts.activation;
      if (
        shouldReplaceHighestObserved(
          this.#highestObserved,
          success.bundle.generation,
        )
      ) {
        this.#highestObserved = artifacts.highestObserved;
      }
      const report = artifacts.report;
      const auditCapture = captureBundleLifecycleEvidence({
        runtime: this.#options,
        report,
        action: 'activation',
        mutatedRuntime: true,
      });
      return Object.freeze({
        activated: true,
        report,
        activation: freezeControlPlaneData({
          generation: success.bundle.generation,
          digest: success.digest,
          activatedAt: now,
          expiresAt: success.bundle.expiresAt,
        }),
        ...(auditCapture ? { auditCapture } : {}),
      });
    } catch {
      return rejectedActivation(candidate, validationInput, this.#options);
    }
  }

  /** Current authority only when bundle expiry and offline window remain valid at the injected clock time. */
  currentAuthority(
    now = this.#now(),
  ): ControlPlaneActiveBundleAuthority | undefined {
    if (!this.#current) return undefined;
    return authorityIsCurrent(this.#current, now) ? this.#current : undefined;
  }

  /** Current chain/cache state, including expired chain evidence that must not be reactivated directly. */
  state(): ControlPlaneRuntimeState {
    const current = this.#current
      ? {
          generation: this.#current.bundle.generation,
          canonicalDigest: this.#current.digest,
          bundleId: this.#current.bundle.bundleId,
          expiresAt: this.#current.bundle.expiresAt,
        }
      : undefined;
    const state: ControlPlaneRuntimeState = {
      ...(current ? { current } : {}),
      ...(this.#highestObserved
        ? { highestObserved: this.#highestObserved }
        : {}),
    };
    return freezeControlPlaneData(state);
  }

  /** Create an immutable invocation/session snapshot at the injected current time. */
  createAuthorizationSnapshot(input: {
    readonly trustedPrincipalEvidence?: ControlPlaneTrustedPrincipalEvidence;
  }): ControlPlaneAuthorizationSnapshot {
    const now = this.#now();
    return createControlPlaneAuthorizationSnapshot({
      now,
      deployment: this.#options.deployment,
      activation: this.currentAuthority(now),
      ...(input.trustedPrincipalEvidence
        ? { trustedPrincipalEvidence: input.trustedPrincipalEvidence }
        : {}),
    });
  }

  /** Non-mutating mock rollback rehearsal against a clone of current chain state. */
  rehearseRollback(
    candidate: unknown,
    evidence: ControlPlaneRuntimeActivationEvidence,
    options: ControlPlaneRollbackRehearsalOptions = {},
  ): ControlPlaneRollbackRehearsalResult {
    // The rehearsal clone must not emit real activation/rejection evidence.
    // By default only the outer rehearsal result emits explicitly mock
    // non-mutating rollback-rehearsal audit evidence; workflow composition can
    // suppress that inner emission and emit one richer stage payload instead.
    const rehearsal = this.createIsolatedRehearsalRuntime();
    const auditRuntime =
      options.emitAudit === false ? undefined : this.#options;
    const beforeHighest = this.#highestObserved?.generation;
    const activationNow = this.#now();
    const result = rehearsal.#activateBundleAt(
      candidate,
      evidence,
      activationNow,
    );
    if (!result.activated) {
      return rejectedRollbackRehearsal(result, rehearsal.state(), auditRuntime);
    }
    const auditCapture = auditRuntime
      ? captureBundleLifecycleEvidence({
          runtime: auditRuntime,
          report: result.report,
          action: 'rollback_rehearsal',
          mutatedRuntime: false,
        })
      : undefined;
    return Object.freeze({
      activated: result.activated,
      report: result.report,
      evidenceClass: 'mock',
      mutatedRuntime: false,
      rehearsalState: rehearsal.state(),
      supersededGenerationReactivated: supersededGenerationReactivated(
        beforeHighest,
        rehearsal.#current?.bundle.generation,
      ),
      expiredLastKnownGoodResurrected: expiredLastKnownGoodResurrected(
        rehearsal.#current,
        evidence,
        activationNow,
      ),
      ...(auditCapture ? { auditCapture } : {}),
    });
  }
}
