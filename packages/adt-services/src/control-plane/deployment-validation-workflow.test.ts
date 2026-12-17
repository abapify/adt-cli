import { runInNewContext } from 'node:vm';

import { describe, expect, it } from 'vitest';
import {
  ControlPlaneAuditProducer,
  ControlPlaneBundleRuntime,
  canonicalizeControlPlaneDeploymentValidationWorkflowReport,
  controlPlaneDeploymentValidationStageDigest,
  digestControlPlaneDeploymentValidationWorkflowReport,
  runControlPlaneDeploymentValidationWorkflow,
  runControlPlaneRollbackValidationWorkflow,
  validateControlPlaneDeploymentValidationWorkflowReport,
  type CentralizedAuditEnvelope,
  type ControlPlaneAuditCapture,
  type ControlPlaneAuditDeploymentValidationPayload,
  type ControlPlaneDeploymentValidationHook,
  type ControlPlaneDeploymentValidationWorkflowReport,
  type ControlPlanePayloadFamily,
} from './index';
import {
  createControlPlaneTestFixture,
  CONTROL_PLANE_FIXTURE_NOW,
} from './fixtures';
import { digestControlPlaneJson } from './canonical';

const clone = <T>(value: T): T => structuredClone(value);

type Fixture = ReturnType<typeof createControlPlaneTestFixture>;

function mutableClock(initial = CONTROL_PLANE_FIXTURE_NOW) {
  let current = initial;
  return {
    clock: () => current,
    set(value: string) {
      current = value;
    },
  };
}

function createRuntime(
  fixture: Fixture,
  clock: () => string,
  auditCapture?: ControlPlaneAuditCapture,
) {
  return new ControlPlaneBundleRuntime({
    deployment: fixture.validationInput.deployment,
    trustAnchors: fixture.validationInput.trustAnchors,
    implementationCeilingMaxima:
      fixture.validationInput.implementationCeilingMaxima,
    environmentFingerprint: fixture.validationInput.environmentFingerprint,
    clock,
    ...(auditCapture ? { auditCapture } : {}),
  });
}

function activationEvidence(fixture: Fixture) {
  return {
    lastSuccessfulSyncAt:
      fixture.validationInput.lastSuccessfulSyncAt ?? CONTROL_PLANE_FIXTURE_NOW,
  };
}

function signedMutation(
  fixture: Fixture,
  mutate: (unsigned: Record<string, unknown>) => void,
): Record<string, unknown> {
  const unsigned = clone(fixture.unsignedBundle);
  mutate(unsigned);
  return fixture.signBundle(unsigned);
}

function deploymentMutation(
  fixture: Fixture,
  mutate: (unsigned: Record<string, unknown>) => void = () => undefined,
): Record<string, unknown> {
  return signedMutation(fixture, (unsigned) => {
    const payloads = unsigned.payloads as Record<string, unknown>;
    const policy = payloads.validationPolicy as Record<string, unknown>;
    policy.requiredGates = ['preflight', 'canary', 'activation', 'postflight'];
    mutate(unsigned);
  });
}

function deploymentCandidate(fixture: Fixture): Record<string, unknown> {
  return deploymentMutation(fixture);
}

function activateInitial(
  fixture: Fixture,
  runtime: ControlPlaneBundleRuntime,
): void {
  const result = runtime.activateBundle(
    fixture.bundle,
    activationEvidence(fixture),
  );
  expect(result.activated).toBe(true);
}

function rollbackPins(fixture: Fixture): {
  readonly targetPayloadGenerations: Record<ControlPlanePayloadFamily, number>;
  readonly targetPayloadDigests: Record<ControlPlanePayloadFamily, string>;
} {
  const payloads = fixture.unsignedBundle.payloads as Record<
    ControlPlanePayloadFamily,
    unknown
  >;
  const generations = fixture.unsignedBundle.policyGenerations as Record<
    ControlPlanePayloadFamily,
    number
  >;
  return Object.freeze({
    targetPayloadGenerations: { ...generations },
    targetPayloadDigests: Object.freeze({
      serverCeilings: digestControlPlaneJson(payloads.serverCeilings),
      identityRoleScopes: digestControlPlaneJson(payloads.identityRoleScopes),
      quotaPolicy: digestControlPlaneJson(payloads.quotaPolicy),
      pruningPolicy: digestControlPlaneJson(payloads.pruningPolicy),
      auditExport: digestControlPlaneJson(payloads.auditExport),
      validationPolicy: digestControlPlaneJson(payloads.validationPolicy),
    }) as Record<ControlPlanePayloadFamily, string>,
  });
}

function deploymentRollbackPins(fixture: Fixture): {
  readonly targetPayloadGenerations: Record<ControlPlanePayloadFamily, number>;
  readonly targetPayloadDigests: Record<ControlPlanePayloadFamily, string>;
} {
  const pins = rollbackPins(fixture);
  const payloads = fixture.unsignedBundle.payloads as Record<
    ControlPlanePayloadFamily,
    unknown
  >;
  const validationPolicy = clone(payloads.validationPolicy) as Record<
    string,
    unknown
  >;
  validationPolicy.requiredGates = [
    'preflight',
    'canary',
    'activation',
    'postflight',
  ];
  return Object.freeze({
    targetPayloadGenerations: pins.targetPayloadGenerations,
    targetPayloadDigests: Object.freeze({
      ...pins.targetPayloadDigests,
      validationPolicy: digestControlPlaneJson(validationPolicy),
    }) as Record<ControlPlanePayloadFamily, string>,
  });
}

function rollbackCandidate(
  fixture: Fixture,
  generation = 8,
): Record<string, unknown> {
  const pins = rollbackPins(fixture);
  return signedMutation(fixture, (unsigned) => {
    unsigned.generation = generation;
    unsigned.rollback = {
      targetPayloadGenerations: pins.targetPayloadGenerations,
      targetPayloadDigests: pins.targetPayloadDigests,
    };
  });
}

function rollbackEvidence(
  fixture: Fixture,
  lastKnownGoodBundleExpiresAt = String(fixture.unsignedBundle.expiresAt),
) {
  return {
    ...activationEvidence(fixture),
    rollbackValidation: {
      pins: rollbackPins(fixture),
      lastKnownGoodBundleExpiresAt,
    },
  };
}

class MemoryEnvelopeSink {
  readonly events: CentralizedAuditEnvelope[] = [];
  append(envelope: CentralizedEnvelopeShim): void {
    this.events.push(envelope);
  }
}
type CentralizedEnvelopeShim = CentralizedAuditEnvelope;

function createProducerCapture(
  sink: MemoryEnvelopeSink,
): ControlPlaneAuditCapture {
  let nextId = 0;
  return new ControlPlaneAuditProducer({
    producer: {
      deploymentId: 'deployment-fixture',
      deploymentClass: 'mcp_http',
      environmentClass: 'test',
      instanceId: 'instance-workflow-test',
      streamId: 'stream-workflow-test',
      surface: 'mcp_http',
    },
    clock: () => CONTROL_PLANE_FIXTURE_NOW,
    eventIdFactory: () => `workflow-event-${++nextId}`,
    sink,
  });
}

function reverseKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => reverseKeys(item));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .reverse()
        .map(([key, item]) => [key, reverseKeys(item)]),
    );
  }
  return value;
}

function stage(
  report: ControlPlaneDeploymentValidationWorkflowReport,
  name: string,
) {
  const found = report.stages.find((item) => item.stage === name);
  expect(found).toBeDefined();
  if (!found) throw new Error(`missing stage ${name}`);
  return found;
}

describe('control-plane deployment validation workflow', () => {
  it('runs preflight, mock canary, gate, atomic activation, and truthful postflight receipt', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);

    const report = runControlPlaneDeploymentValidationWorkflow(
      deploymentCandidate(fixture),
      {
        runtime,
        activationEvidence: activationEvidence(fixture),
      },
    );

    expect(validateControlPlaneDeploymentValidationWorkflowReport(report)).toBe(
      report,
    );
    expect(report.status).toBe('pass');
    expect(stage(report, 'preflight').status).toBe('pass');
    expect(stage(report, 'canary')).toMatchObject({
      status: 'pass',
      evidenceClass: 'mock',
    });
    expect(stage(report, 'activation_gate').status).toBe('pass');
    expect(stage(report, 'activation')).toMatchObject({
      status: 'pass',
      evidenceClass: 'local_runtime',
    });
    expect(stage(report, 'postflight')).toMatchObject({
      status: 'pass',
      evidenceClass: 'local_runtime',
    });
    expect(report.activation).toMatchObject({
      attempted: true,
      admittedByGate: true,
      activated: true,
      mutatedRuntime: true,
      artifact: { generation: 7 },
    });
    expect(report.postflight).toMatchObject({
      bundleGeneration: 7,
      bundleDigest: report.activation.artifact?.digest,
      authorityState: 'current_bundle_authority',
      authorityEvidenceStatus: 'pass',
      auditCaptureState: 'not_configured',
      rollbackAvailability: 'unenforced',
    });
    expect(runtime.state().current?.generation).toBe(7);
    expect(report.expiry.repeatability).toBe(
      'process_local_time_and_chain_state_dependent',
    );
    expect(report.nonClaims.join(' ')).toContain(
      'No live SAP system validation',
    );
  });

  it('fails expired preflight without touching current or highest runtime state', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateInitial(fixture, runtime);
    const before = runtime.state();
    const expired = deploymentMutation(fixture, (unsigned) => {
      unsigned.generation = 8;
      unsigned.expiresAt = CONTROL_PLANE_FIXTURE_NOW;
    });

    const report = runControlPlaneDeploymentValidationWorkflow(expired, {
      runtime,
      activationEvidence: activationEvidence(fixture),
    });

    expect(report.status).toBe('fail');
    expect(stage(report, 'preflight').status).toBe('fail');
    expect(stage(report, 'preflight').failureCodes).toContain(
      'CP_BUNDLE_EXPIRED',
    );
    expect(stage(report, 'canary').status).toBe('not_run');
    expect(stage(report, 'activation_gate').status).toBe('fail');
    expect(report.activation).toMatchObject({
      attempted: false,
      activated: false,
      mutatedRuntime: false,
    });
    expect(runtime.state()).toEqual(before);

    const unattemptedWithRejection = structuredClone(report);
    (
      unattemptedWithRejection.activation as { rejectionCode?: string }
    ).rejectionCode = 'CP_WORKFLOW_ACTIVATION_REJECTED';
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(
        unattemptedWithRejection,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_ACTIVATION_CONTRADICTION',
      }),
    );
  });

  it('rejects activation atomically when the candidate expires after rehearsal', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const before = runtime.state();
    const candidate = deploymentMutation(fixture, (unsigned) => {
      unsigned.generation = 8;
    });

    const report = runControlPlaneDeploymentValidationWorkflow(candidate, {
      runtime,
      activationEvidence: activationEvidence(fixture),
      hooks: [
        {
          hookId: 'advance-clock-after-canary',
          stage: 'canary',
          run: () => {
            time.set('2026-12-14T13:30:00Z');
            return { status: 'pass' };
          },
        },
      ],
    });

    expect(stage(report, 'preflight').status).toBe('pass');
    expect(stage(report, 'canary').status).toBe('pass');
    expect(stage(report, 'activation_gate').status).toBe('pass');
    expect(stage(report, 'activation')).toMatchObject({
      status: 'fail',
      evidenceClass: 'local_runtime',
    });
    expect(report.activation).toMatchObject({
      attempted: true,
      admittedByGate: true,
      activated: false,
      mutatedRuntime: false,
      rejectionCode: 'CP_BUNDLE_EXPIRED',
    });
    expect(runtime.state()).toEqual(before);
  });

  it('denies activation when signed validation policy forbids mock canary evidence', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const candidate = deploymentMutation(fixture, (unsigned) => {
      const payloads = unsigned.payloads as Record<string, unknown>;
      const policy = payloads.validationPolicy as Record<string, unknown>;
      policy.allowedEvidenceClasses = ['static'];
    });
    const before = runtime.state();

    const report = runControlPlaneDeploymentValidationWorkflow(candidate, {
      runtime,
      activationEvidence: activationEvidence(fixture),
    });

    expect(report.status).toBe('fail');
    expect(stage(report, 'canary').failureCodes).toContain(
      'CP_WORKFLOW_VALIDATION_POLICY_EVIDENCE_CLASS_FORBIDDEN',
    );
    expect(stage(report, 'activation_gate').status).toBe('fail');
    expect(report.activation.activated).toBe(false);
    expect(runtime.state()).toEqual(before);
  });

  it('classifies injected canary hook failure and keeps production state untouched', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateInitial(fixture, runtime);
    const before = runtime.state();
    const candidate = deploymentMutation(fixture, (unsigned) => {
      unsigned.generation = 8;
    });

    const report = runControlPlaneDeploymentValidationWorkflow(candidate, {
      runtime,
      activationEvidence: activationEvidence(fixture),
      hooks: [
        {
          hookId: 'inject-canary-failure',
          stage: 'canary',
          run: () => {
            throw new Error('injected secret hook failure text');
          },
        },
      ],
    });

    expect(report.status).toBe('fail');
    expect(stage(report, 'canary').failureCodes).toContain(
      'CP_WORKFLOW_CANARY_HOOK_EXCEPTION',
    );
    expect(stage(report, 'activation_gate').failureCodes).toContain(
      'CP_WORKFLOW_ACTIVATION_GATE_DENIED',
    );
    expect(report.activation.activated).toBe(false);
    expect(runtime.state()).toEqual(before);
    expect(JSON.stringify(report)).not.toContain(
      'injected secret hook failure text',
    );
  });

  it('denies activation when canary hook evidence is unenforced', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const before = runtime.state();
    const candidate = deploymentMutation(fixture, (unsigned) => {
      unsigned.generation = 8;
    });

    const report = runControlPlaneDeploymentValidationWorkflow(candidate, {
      runtime,
      activationEvidence: activationEvidence(fixture),
      hooks: [
        {
          hookId: 'unenforced-canary-evidence',
          stage: 'canary',
          run: () => ({ status: 'unenforced' }),
        },
      ],
    });

    expect(report.status).toBe('fail');
    expect(stage(report, 'canary').status).toBe('unenforced');
    expect(stage(report, 'activation_gate').status).toBe('fail');
    expect(report.activation.activated).toBe(false);
    expect(runtime.state()).toEqual(before);
  });

  it('denies activation when a canary hook returns no explicit evidence', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const before = runtime.state();
    const candidate = deploymentMutation(fixture, (unsigned) => {
      unsigned.generation = 8;
    });

    const report = runControlPlaneDeploymentValidationWorkflow(candidate, {
      runtime,
      activationEvidence: activationEvidence(fixture),
      hooks: [
        {
          hookId: 'empty-canary-evidence',
          stage: 'canary',
          run: (() =>
            undefined) as unknown as ControlPlaneDeploymentValidationHook['run'],
        },
      ],
    });

    expect(report.status).toBe('fail');
    expect(stage(report, 'canary').failureCodes).toContain(
      'CP_WORKFLOW_CANARY_HOOK_RESULT_INVALID',
    );
    expect(report.activation.activated).toBe(false);
    expect(runtime.state()).toEqual(before);
  });

  it('classifies async hook misuse without creating an unhandled rejection', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const candidate = deploymentMutation(fixture, (unsigned) => {
      unsigned.generation = 8;
    });

    const report = runControlPlaneDeploymentValidationWorkflow(candidate, {
      runtime,
      activationEvidence: activationEvidence(fixture),
      hooks: [
        {
          hookId: 'async-canary-hook',
          stage: 'canary',
          run: (async () => {
            throw new Error('async secret hook failure text');
          }) as unknown as ControlPlaneDeploymentValidationHook['run'],
        },
      ],
    });

    expect(report.status).toBe('fail');
    expect(stage(report, 'canary').failureCodes).toContain(
      'CP_WORKFLOW_CANARY_HOOK_RESULT_INVALID',
    );
    expect(report.activation.activated).toBe(false);
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    expect(JSON.stringify(report)).not.toContain(
      'async secret hook failure text',
    );
  });

  it('keeps activation outcome unchanged when workflow audit capture fails', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const failedCapture: ControlPlaneAuditCapture = {
      capture: () => ({
        status: 'capture-failed',
        failure: {
          code: 'CP_AUDIT_LOCAL_CAPTURE_FAILED',
          at: CONTROL_PLANE_FIXTURE_NOW,
          producerSequence: 1,
          eventId: 'failed-workflow-event',
          eventDigest: '0'.repeat(64),
        },
      }),
    };
    const runtime = createRuntime(fixture, time.clock, failedCapture);

    const report = runControlPlaneDeploymentValidationWorkflow(
      deploymentCandidate(fixture),
      {
        runtime,
        activationEvidence: activationEvidence(fixture),
      },
    );

    expect(report.status).toBe('pass');
    expect(report.activation.activated).toBe(true);
    expect(stage(report, 'preflight').auditCapture?.at(0)).toMatchObject({
      status: 'capture-failed',
    });
    expect(stage(report, 'preflight').checks).toContainEqual(
      expect.objectContaining({ code: 'CP_WORKFLOW_AUDIT_CAPTURE_FAILED' }),
    );
    expect(report.postflight?.auditCaptureState).toBe('capture_failed');
  });

  it('reflects postflight audit capture failure in the postflight receipt without changing activation', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const sink = new MemoryEnvelopeSink();
    const producer = createProducerCapture(sink);
    const selectiveFailure: ControlPlaneAuditCapture = {
      capture: (payload, options) => {
        if (
          payload.payloadFamily === 'deployment-validation' &&
          payload.action === 'postflight'
        ) {
          return {
            status: 'capture-failed',
            failure: {
              code: 'CP_AUDIT_LOCAL_CAPTURE_FAILED',
              at: CONTROL_PLANE_FIXTURE_NOW,
              producerSequence: 99,
              eventId: 'failed-postflight-event',
              eventDigest: '0'.repeat(64),
            },
          };
        }
        return producer.capture(payload, options);
      },
    };
    const runtime = createRuntime(fixture, time.clock, selectiveFailure);

    const report = runControlPlaneDeploymentValidationWorkflow(
      deploymentCandidate(fixture),
      {
        runtime,
        activationEvidence: activationEvidence(fixture),
      },
    );

    expect(report.status).toBe('pass');
    expect(report.activation.activated).toBe(true);
    expect(report.postflight?.auditCaptureState).toBe('capture_failed');
    expect(stage(report, 'postflight').auditCapture?.at(0)).toMatchObject({
      status: 'capture-failed',
    });
  });

  it('emits existing preflight, canary, and postflight audit actions when capture is configured', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const sink = new MemoryEnvelopeSink();
    const runtime = createRuntime(
      fixture,
      time.clock,
      createProducerCapture(sink),
    );

    const report = runControlPlaneDeploymentValidationWorkflow(
      deploymentCandidate(fixture),
      {
        runtime,
        activationEvidence: activationEvidence(fixture),
      },
    );

    expect(report.status).toBe('pass');
    const validationPayloads = sink.events
      .map((event) => event.payload)
      .filter(
        (payload): payload is ControlPlaneAuditDeploymentValidationPayload =>
          typeof payload === 'object' &&
          'payloadFamily' in payload &&
          payload.payloadFamily === 'deployment-validation',
      );
    expect(validationPayloads.map((payload) => payload.action)).toEqual(
      expect.arrayContaining(['preflight', 'canary', 'postflight']),
    );
    const preflightPayload = validationPayloads.find(
      (payload) => payload.action === 'preflight',
    );
    expect(preflightPayload?.reportDigest).toBe(
      controlPlaneDeploymentValidationStageDigest(stage(report, 'preflight')),
    );
    const preflightEvent = sink.events.find(
      (event) => event.payload === preflightPayload,
    );
    expect(preflightEvent?.correlation?.validationReportDigest).toBe(
      stage(report, 'preflight').validationReportDigest,
    );
    const postflightPayload = validationPayloads.find(
      (payload) => payload.action === 'postflight',
    );
    const postflightEvent = sink.events.find(
      (event) => event.payload === postflightPayload,
    );
    expect(postflightEvent?.correlation?.validationReportDigest).toBe(
      report.postflight?.activationValidationReportDigest,
    );

    const withUncontrolledEventId = structuredClone(report);
    const capture = (
      withUncontrolledEventId.stages[0] as {
        auditCapture?: Record<string, unknown>[];
      }
    ).auditCapture;
    if (capture?.[0]) {
      capture[0].eventId = 'runtime-controlled-event-id';
    }
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(
        withUncontrolledEventId,
      ),
    ).toThrowError(
      expect.objectContaining({ code: 'CP_CONTRACT_UNKNOWN_FIELD' }),
    );
  });

  it('marks immediate authority loss as explicit safe-baseline unenforced evidence rather than green health', () => {
    const fixture = createControlPlaneTestFixture();
    const holder: { runtime?: ControlPlaneBundleRuntime } = {};
    const clock = () =>
      holder.runtime?.state().current === undefined
        ? CONTROL_PLANE_FIXTURE_NOW
        : String(fixture.unsignedBundle.expiresAt);
    const runtime = createRuntime(fixture, clock);
    holder.runtime = runtime;

    const report = runControlPlaneDeploymentValidationWorkflow(
      deploymentCandidate(fixture),
      {
        runtime,
        activationEvidence: activationEvidence(fixture),
      },
    );

    expect(report.status).toBe('fail');
    expect(report.activation.activated).toBe(true);
    expect(report.postflight).toMatchObject({
      authorityState: 'safe_baseline',
      authorityEvidenceStatus: 'unenforced',
      failureBoundary: 'activation_already_mutated_no_undo_fabricated',
    });
    expect(stage(report, 'postflight').status).toBe('unenforced');
    expect(stage(report, 'postflight').checks).toContainEqual(
      expect.objectContaining({
        code: 'CP_WORKFLOW_POSTFLIGHT_AUTHORITY_UNENFORCED',
        status: 'unenforced',
      }),
    );

    const greenwashed = structuredClone(report);
    (greenwashed as { status: 'pass' | 'fail' }).status = 'pass';
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(greenwashed),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_STATUS_CONTRADICTION',
      }),
    );
  });

  it('does not fabricate undo when postflight failure injection happens after atomic activation', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);

    const report = runControlPlaneDeploymentValidationWorkflow(
      deploymentCandidate(fixture),
      {
        runtime,
        activationEvidence: activationEvidence(fixture),
        hooks: [
          {
            hookId: 'inject-postflight-failure',
            stage: 'postflight',
            run: () => ({ status: 'fail' }),
          },
        ],
      },
    );

    expect(report.status).toBe('fail');
    expect(report.activation).toMatchObject({
      activated: true,
      mutatedRuntime: true,
    });
    expect(report.postflight?.failureBoundary).toBe(
      'activation_already_mutated_no_undo_fabricated',
    );
    expect(stage(report, 'postflight').failureCodes).toContain(
      'CP_WORKFLOW_POSTFLIGHT_HOOK_FAILED',
    );
    expect(runtime.currentAuthority()?.bundle.generation).toBe(7);
  });

  it('has deterministic canonical digest across hostile key insertion order', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const report = runControlPlaneDeploymentValidationWorkflow(
      deploymentCandidate(fixture),
      {
        runtime,
        activationEvidence: activationEvidence(fixture),
      },
    );

    const hostile = reverseKeys(report);
    expect(
      canonicalizeControlPlaneDeploymentValidationWorkflowReport(hostile),
    ).toBe(canonicalizeControlPlaneDeploymentValidationWorkflowReport(report));
    expect(digestControlPlaneDeploymentValidationWorkflowReport(hostile)).toBe(
      digestControlPlaneDeploymentValidationWorkflowReport(report),
    );
    const changed = {
      ...report,
      evaluatedAt: '2026-12-14T12:00:01Z',
      expiry: {
        ...report.expiry,
        evaluatedAt: '2026-12-14T12:00:01Z',
      },
    };
    expect(
      digestControlPlaneDeploymentValidationWorkflowReport(changed),
    ).not.toBe(digestControlPlaneDeploymentValidationWorkflowReport(report));
  });

  it('strictly rejects contradictory machine-checkable report evidence', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const report = runControlPlaneDeploymentValidationWorkflow(
      deploymentCandidate(fixture),
      {
        runtime,
        activationEvidence: activationEvidence(fixture),
      },
    );

    const withoutMutation = structuredClone(report);
    (withoutMutation.activation as { mutatedRuntime: boolean }).mutatedRuntime =
      false;
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(withoutMutation),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_ACTIVATION_CONTRADICTION',
      }),
    );

    const withUnknownField = {
      ...structuredClone(report),
      operatorNote: 'uncontrolled-text',
    };
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(withUnknownField),
    ).toThrowError(
      expect.objectContaining({ code: 'CP_CONTRACT_UNKNOWN_FIELD' }),
    );

    const mismatchedPostflight = structuredClone(report);
    (mismatchedPostflight.postflight as { bundleDigest: string }).bundleDigest =
      '0'.repeat(64);
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(
        mismatchedPostflight,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_POSTFLIGHT_CONTRADICTION',
      }),
    );

    const mismatchedAuditCaptureState = structuredClone(report);
    (
      mismatchedAuditCaptureState.postflight as {
        auditCaptureState: 'not_configured' | 'captured' | 'capture_failed';
      }
    ).auditCaptureState = 'captured';
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(
        mismatchedAuditCaptureState,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_POSTFLIGHT_CONTRADICTION',
      }),
    );

    const mismatchedWrappedReport = structuredClone(report);
    (
      mismatchedWrappedReport.stages[0] as {
        validationReportStatus: 'fail';
      }
    ).validationReportStatus = 'fail';
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(
        mismatchedWrappedReport,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_STAGE_CONTRADICTION',
      }),
    );

    const successfulWithRejection = structuredClone(report);
    (
      successfulWithRejection.activation as { rejectionCode?: string }
    ).rejectionCode = 'CP_WORKFLOW_ACTIVATION_REJECTED';
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(
        successfulWithRejection,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_ACTIVATION_CONTRADICTION',
      }),
    );

    const mismatchedExpiry = structuredClone(report);
    (mismatchedExpiry.expiry as { evaluatedAt: string }).evaluatedAt =
      '2026-12-14T12:00:01Z';
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(mismatchedExpiry),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_EXPIRY_CONTRADICTION',
      }),
    );

    const mismatchedArtifactExpiry = structuredClone(report);
    (
      mismatchedArtifactExpiry.expiry as { candidateExpiresAt?: string }
    ).candidateExpiresAt = '2026-12-15T00:00:00Z';
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(
        mismatchedArtifactExpiry,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_EXPIRY_CONTRADICTION',
      }),
    );

    const missingStageAuditEvidence = structuredClone(report);
    const preflightEvidence = missingStageAuditEvidence
      .stages[0] as unknown as {
      checks: { code: string }[];
    };
    preflightEvidence.checks = preflightEvidence.checks.filter(
      (check) => check.code !== 'CP_WORKFLOW_AUDIT_CAPTURE_NOT_CONFIGURED',
    );
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(
        missingStageAuditEvidence,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_STAGE_CONTRADICTION',
      }),
    );

    const passStageWithUnenforcedEvidence = structuredClone(report);
    (
      passStageWithUnenforcedEvidence.stages[1] as unknown as {
        checks: unknown[];
      }
    ).checks.push({
      code: 'CP_WORKFLOW_CANARY_AUTHORITY_UNENFORCED',
      status: 'unenforced',
      message: 'Required rehearsal evidence unavailable.',
      evidenceClass: 'mock',
    });
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(
        passStageWithUnenforcedEvidence,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_STAGE_CONTRADICTION',
      }),
    );
  });

  it('returns classified preflight failure when synchronization evidence is missing', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const before = runtime.state();
    const evidence = activationEvidence(fixture);
    delete (evidence as Record<string, unknown>).lastSuccessfulSyncAt;

    const report = runControlPlaneDeploymentValidationWorkflow(
      deploymentMutation(fixture, (unsigned) => {
        unsigned.generation = 8;
      }),
      {
        runtime,
        activationEvidence: evidence,
      },
    );

    expect(report.status).toBe('fail');
    expect(stage(report, 'preflight').failureCodes).toContain(
      'CP_RUNTIME_SYNC_EVIDENCE_REQUIRED',
    );
    expect(stage(report, 'canary').status).toBe('not_run');
    expect(report.activation.activated).toBe(false);
    expect(runtime.state()).toEqual(before);
  });

  it('fails closed when signed policy requires a rollback gate in deployment', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const before = runtime.state();

    const report = runControlPlaneDeploymentValidationWorkflow(fixture.bundle, {
      runtime,
      activationEvidence: activationEvidence(fixture),
    });

    expect(report.status).toBe('fail');
    expect(stage(report, 'preflight').failureCodes).toContain(
      'CP_WORKFLOW_VALIDATION_POLICY_REQUIRED_GATE_UNSUPPORTED',
    );
    expect(report.activation.activated).toBe(false);
    expect(runtime.state()).toEqual(before);
  });

  it('rejects rollback-target metadata through the deployment workflow', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const pins = deploymentRollbackPins(fixture);
    const candidate = deploymentMutation(fixture, (unsigned) => {
      unsigned.generation = 8;
      unsigned.rollback = {
        targetPayloadGenerations: pins.targetPayloadGenerations,
        targetPayloadDigests: pins.targetPayloadDigests,
      };
    });

    const report = runControlPlaneDeploymentValidationWorkflow(candidate, {
      runtime,
      activationEvidence: {
        ...activationEvidence(fixture),
        rollbackValidation: {
          pins,
          lastKnownGoodBundleExpiresAt: String(
            fixture.unsignedBundle.expiresAt,
          ),
        },
      },
    });

    expect(report.status).toBe('fail');
    expect(stage(report, 'preflight').failureCodes).toContain(
      'CP_WORKFLOW_ROLLBACK_METADATA_FORBIDDEN',
    );
    expect(report.activation.activated).toBe(false);
  });

  it('snapshots hook registrations before audit callbacks can mutate them', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const sink = new MemoryEnvelopeSink();
    const producer = createProducerCapture(sink);
    const mutableHook: ControlPlaneDeploymentValidationHook = {
      hookId: 'mutated-after-registration',
      stage: 'canary',
      run: () => ({ status: 'fail' }),
    };
    const mutatingCapture: ControlPlaneAuditCapture = {
      capture: (payload, options) => {
        if (
          payload.payloadFamily === 'deployment-validation' &&
          payload.action === 'preflight'
        ) {
          (mutableHook as { stage: string }).stage = 'postflight';
        }
        return producer.capture(payload, options);
      },
    };
    const runtime = createRuntime(fixture, time.clock, mutatingCapture);

    const report = runControlPlaneDeploymentValidationWorkflow(
      deploymentCandidate(fixture),
      {
        runtime,
        activationEvidence: activationEvidence(fixture),
        hooks: [mutableHook],
      },
    );

    expect(stage(report, 'canary').failureCodes).toContain(
      'CP_WORKFLOW_CANARY_HOOK_FAILED',
    );
    expect(report.activation.activated).toBe(false);
  });

  it('rejects thenable prototype results and symbol-keyed hook results', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const inheritedThenable = Object.create({ then: () => undefined }) as {
      status: 'pass';
    };
    inheritedThenable.status = 'pass';
    const symbolKeyed: Record<string | symbol, unknown> = { status: 'pass' };
    symbolKeyed[Symbol('hidden')] = 'pass';

    const report = runControlPlaneDeploymentValidationWorkflow(
      deploymentCandidate(fixture),
      {
        runtime,
        activationEvidence: activationEvidence(fixture),
        hooks: [
          {
            hookId: 'inherited-thenable-result',
            stage: 'canary',
            run: () => inheritedThenable as unknown as { status: 'pass' },
          },
          {
            hookId: 'symbol-keyed-result',
            stage: 'canary',
            run: () => symbolKeyed as unknown as { status: 'pass' },
          },
        ],
      },
    );

    const invalidChecks = stage(report, 'canary').checks.filter(
      (check) => check.code === 'CP_WORKFLOW_CANARY_HOOK_RESULT_INVALID',
    );
    expect(invalidChecks).toHaveLength(2);
    expect(report.activation.activated).toBe(false);
  });

  it('silences rejected cross-realm promises returned by hooks', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    let unhandled = 0;
    const onUnhandled = () => {
      unhandled += 1;
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      const report = runControlPlaneDeploymentValidationWorkflow(
        deploymentCandidate(fixture),
        {
          runtime,
          activationEvidence: activationEvidence(fixture),
          hooks: [
            {
              hookId: 'cross-realm-rejected-promise',
              stage: 'canary',
              run: () =>
                runInNewContext(
                  'Promise.reject(new Error("cross realm secret"))',
                ) as unknown as { status: 'pass' },
            },
          ],
        },
      );

      expect(stage(report, 'canary').failureCodes).toContain(
        'CP_WORKFLOW_CANARY_HOOK_RESULT_INVALID',
      );
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      expect(unhandled).toBe(0);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('keeps production activation bound to the candidate and evidence that passed rehearsal', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const candidate = deploymentMutation(fixture, (unsigned) => {
      unsigned.generation = 8;
    });
    const replacement = deploymentMutation(fixture, (unsigned) => {
      unsigned.generation = 9;
    });
    const evidence = activationEvidence(fixture);

    const report = runControlPlaneDeploymentValidationWorkflow(candidate, {
      runtime,
      activationEvidence: evidence,
      hooks: [
        {
          hookId: 'mutate-candidate-and-evidence',
          stage: 'canary',
          run: () => {
            const mutableCandidate = candidate as Record<string, unknown>;
            for (const key of Object.keys(mutableCandidate)) {
              Reflect.deleteProperty(mutableCandidate, key);
            }
            Object.assign(mutableCandidate, clone(replacement));
            delete (evidence as Record<string, unknown>).lastSuccessfulSyncAt;
            return { status: 'pass' };
          },
        },
      ],
    });

    expect(report.status).toBe('pass');
    expect(report.activation.artifact?.generation).toBe(8);
    expect(runtime.state().current?.generation).toBe(8);
  });

  it('classifies authority-read failure after activation without fabricating undo', () => {
    const fixture = createControlPlaneTestFixture();
    const holder: { runtime?: ControlPlaneBundleRuntime } = {};
    const clock = () => {
      if (holder.runtime?.state().current !== undefined) {
        throw new Error('injected authority clock failure');
      }
      return CONTROL_PLANE_FIXTURE_NOW;
    };
    const runtime = createRuntime(fixture, clock);
    holder.runtime = runtime;

    const report = runControlPlaneDeploymentValidationWorkflow(
      deploymentCandidate(fixture),
      {
        runtime,
        activationEvidence: activationEvidence(fixture),
      },
    );

    expect(report.status).toBe('fail');
    expect(report.activation.activated).toBe(true);
    expect(report.postflight).toMatchObject({
      authorityState: 'unavailable',
      authorityEvidenceStatus: 'fail',
      failureBoundary: 'activation_already_mutated_no_undo_fabricated',
    });
  });

  it('refreshes authority evidence after postflight hooks finish', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);

    const report = runControlPlaneDeploymentValidationWorkflow(
      deploymentCandidate(fixture),
      {
        runtime,
        activationEvidence: activationEvidence(fixture),
        hooks: [
          {
            hookId: 'expire-authority-after-postflight',
            stage: 'postflight',
            run: () => {
              time.set('2026-12-14T13:30:00Z');
              return { status: 'pass' };
            },
          },
        ],
      },
    );

    expect(report.status).toBe('fail');
    expect(report.activation.activated).toBe(true);
    expect(report.postflight).toMatchObject({
      authorityState: 'safe_baseline',
      authorityEvidenceStatus: 'unenforced',
      failureBoundary: 'activation_already_mutated_no_undo_fabricated',
    });
    expect(stage(report, 'postflight').checks).toContainEqual(
      expect.objectContaining({
        code: 'CP_WORKFLOW_POSTFLIGHT_AUTHORITY_UNENFORCED',
        status: 'unenforced',
      }),
    );
  });

  it('classifies canary authority-read failure without escaping the workflow', () => {
    const fixture = createControlPlaneTestFixture();
    let clockCalls = 0;
    const clock = () => {
      clockCalls += 1;
      if (clockCalls >= 6) {
        throw new Error('injected canary authority clock failure');
      }
      return CONTROL_PLANE_FIXTURE_NOW;
    };
    const runtime = createRuntime(fixture, clock);

    const report = runControlPlaneDeploymentValidationWorkflow(
      deploymentCandidate(fixture),
      {
        runtime,
        activationEvidence: activationEvidence(fixture),
      },
    );

    expect(report.status).toBe('fail');
    expect(stage(report, 'canary').failureCodes).toContain(
      'CP_WORKFLOW_CANARY_AUTHORITY_UNAVAILABLE',
    );
    expect(report.activation.activated).toBe(false);
  });

  it('rejects direct rollback activation without rollback metadata', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);

    const result = runtime.activateRollbackBundle(
      deploymentCandidate(fixture),
      activationEvidence(fixture),
    );

    expect(result.activated).toBe(false);
    expect(result.rejectionCode).toBe('CP_ROLLBACK_METADATA_REQUIRED');
    expect(runtime.state().current).toBeUndefined();
  });

  it('silences rejected promises even when their catch method is overridden', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const rejected = Promise.reject(new Error('overridden catch secret'));
    void Object.defineProperty(rejected, 'catch', {
      value: () => rejected,
    });
    let unhandled = 0;
    const onUnhandled = () => {
      unhandled += 1;
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      const report = runControlPlaneDeploymentValidationWorkflow(
        deploymentCandidate(fixture),
        {
          runtime,
          activationEvidence: activationEvidence(fixture),
          hooks: [
            {
              hookId: 'overridden-catch-rejected-promise',
              stage: 'canary',
              run: () => rejected as unknown as { status: 'pass' },
            },
          ],
        },
      );

      expect(stage(report, 'canary').failureCodes).toContain(
        'CP_WORKFLOW_CANARY_HOOK_RESULT_INVALID',
      );
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      expect(unhandled).toBe(0);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('fails getter-backed activation evidence consistently before rehearsal', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    class GetterEvidence {
      get lastSuccessfulSyncAt() {
        return CONTROL_PLANE_FIXTURE_NOW;
      }
    }

    const report = runControlPlaneDeploymentValidationWorkflow(
      deploymentCandidate(fixture),
      {
        runtime,
        activationEvidence: new GetterEvidence() as unknown as ReturnType<
          typeof activationEvidence
        >,
      },
    );

    expect(report.status).toBe('fail');
    expect(stage(report, 'preflight').failureCodes).toContain(
      'CP_RUNTIME_SYNC_EVIDENCE_REQUIRED',
    );
    expect(report.activation.activated).toBe(false);
  });

  it('keeps every workflow stage bound to the runtime captured at entry', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtimeB = createRuntime(fixture, time.clock);
    const input = {
      runtime: undefined as unknown as ControlPlaneBundleRuntime,
      activationEvidence: activationEvidence(fixture),
    };
    const sink = new MemoryEnvelopeSink();
    const producer = createProducerCapture(sink);
    const mutatingCapture: ControlPlaneAuditCapture = {
      capture: (payload, options) => {
        input.runtime = runtimeB;
        return producer.capture(payload, options);
      },
    };
    const runtimeA = createRuntime(fixture, time.clock, mutatingCapture);
    input.runtime = runtimeA;

    const report = runControlPlaneDeploymentValidationWorkflow(
      deploymentCandidate(fixture),
      input,
    );

    expect(report.activation.activated).toBe(true);
    expect(runtimeA.state().current?.generation).toBe(7);
    expect(runtimeB.state().current).toBeUndefined();
  });

  it('records the postflight authority observation boundary before audit capture delay', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const sink = new MemoryEnvelopeSink();
    const producer = createProducerCapture(sink);
    const delayingCapture: ControlPlaneAuditCapture = {
      capture: (payload, options) => {
        const result = producer.capture(payload, options);
        if (
          payload.payloadFamily === 'deployment-validation' &&
          payload.action === 'postflight'
        ) {
          time.set('2026-12-14T13:30:00Z');
        }
        return result;
      },
    };
    const runtime = createRuntime(fixture, time.clock, delayingCapture);

    const report = runControlPlaneDeploymentValidationWorkflow(
      deploymentCandidate(fixture),
      {
        runtime,
        activationEvidence: activationEvidence(fixture),
      },
    );

    expect(report.postflight).toMatchObject({
      authorityState: 'current_bundle_authority',
      authorityEvidenceStatus: 'pass',
    });
    expect(
      (report.postflight as { authorityObservedAt?: string })
        .authorityObservedAt,
    ).toBe(CONTROL_PLANE_FIXTURE_NOW);
  });

  it('strictly binds postflight, gate, authority, and undefined report evidence', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const report = runControlPlaneDeploymentValidationWorkflow(
      deploymentCandidate(fixture),
      {
        runtime,
        activationEvidence: activationEvidence(fixture),
      },
    );

    const mismatchedDigest = structuredClone(report);
    (
      mismatchedDigest.postflight as {
        activationValidationReportDigest: string;
      }
    ).activationValidationReportDigest = '0'.repeat(64);
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(mismatchedDigest),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_POSTFLIGHT_CONTRADICTION',
      }),
    );

    const unenforcedAuthority = structuredClone(report);
    (
      unenforcedAuthority.postflight as {
        authorityState: string;
        authorityEvidenceStatus: string;
      }
    ).authorityState = 'safe_baseline';
    (
      unenforcedAuthority.postflight as {
        authorityState: string;
        authorityEvidenceStatus: string;
      }
    ).authorityEvidenceStatus = 'unenforced';
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(
        unenforcedAuthority,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_POSTFLIGHT_CONTRADICTION',
      }),
    );

    const explicitUndefined = {
      ...structuredClone(report),
      environmentFingerprint: undefined,
    };
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(explicitUndefined),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_UNDEFINED_VALUE',
      }),
    );

    const nestedUndefined = structuredClone(report);
    (
      nestedUndefined.postflight as { failureBoundary?: string }
    ).failureBoundary = undefined;
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(nestedUndefined),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_UNDEFINED_VALUE',
      }),
    );

    const expiredActivationArtifact = structuredClone(report);
    const artifact = expiredActivationArtifact.activation.artifact as {
      activatedAt: string;
      expiresAt: string;
    };
    artifact.activatedAt = artifact.expiresAt;
    (
      expiredActivationArtifact.postflight as { activationTime: string }
    ).activationTime = artifact.expiresAt;
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(
        expiredActivationArtifact,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_ACTIVATION_CONTRADICTION',
      }),
    );

    const accessorUndefined = structuredClone(report);
    Object.defineProperty(accessorUndefined, 'environmentFingerprint', {
      get: undefined,
      set: undefined,
      enumerable: true,
      configurable: true,
    });
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(accessorUndefined),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_CONTRACT_ACCESSOR_PROPERTY',
      }),
    );

    const missingAuthorityBoundary = structuredClone(report);
    delete (
      missingAuthorityBoundary.postflight as { authorityObservedAt?: string }
    ).authorityObservedAt;
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(
        missingAuthorityBoundary,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_POSTFLIGHT_CONTRADICTION',
      }),
    );

    const duplicateAuthority = structuredClone(report);
    (
      (duplicateAuthority.stages[4] as unknown as { checks: unknown[] })
        .checks as unknown[]
    ).push({
      code: 'CP_WORKFLOW_POSTFLIGHT_AUTHORITY_MISMATCH',
      status: 'pass',
      message: 'duplicate authority evidence',
      evidenceClass: 'static',
    });
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(
        duplicateAuthority,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_POSTFLIGHT_CONTRADICTION',
      }),
    );

    const inconsistentBundle = structuredClone(report);
    const replacementDigest = '0'.repeat(64);
    (inconsistentBundle.subject as { digest: string }).digest =
      replacementDigest;
    (inconsistentBundle.activation.artifact as { digest: string }).digest =
      replacementDigest;
    (inconsistentBundle.postflight as { bundleDigest: string }).bundleDigest =
      replacementDigest;
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(
        inconsistentBundle,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_ACTIVATION_CONTRADICTION',
      }),
    );

    const hostileNestedInput = structuredClone(report);
    const noise: Record<string, number> = {};
    for (let index = 0; index < 3000; index += 1) {
      noise[`noise${index}`] = index;
    }
    (
      hostileNestedInput.postflight as unknown as Record<string, unknown>
    ).noise = noise;
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(
        hostileNestedInput,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_UNBOUNDED_INPUT',
      }),
    );

    const gateWithoutRehearsal = structuredClone(report);
    (gateWithoutRehearsal as { status: 'pass' | 'fail' }).status = 'fail';
    const canary = gateWithoutRehearsal.stages[1] as unknown as {
      status: string;
      checks: { code: string; status: string }[];
      failureCodes: string[];
    };
    canary.status = 'fail';
    canary.checks[0].code = 'CP_WORKFLOW_CANARY_HOOK_FAILED';
    canary.checks[0].status = 'fail';
    canary.failureCodes = ['CP_WORKFLOW_CANARY_HOOK_FAILED'];
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(
        gateWithoutRehearsal,
      ),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_ACTIVATION_CONTRADICTION',
      }),
    );
  });

  it('omits credentials, raw input, source, URLs, principal claims, and hook exception text', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    const report = runControlPlaneDeploymentValidationWorkflow(
      deploymentCandidate(fixture),
      {
        runtime,
        activationEvidence: activationEvidence(fixture),
        hooks: [
          {
            hookId: 'postflight-secret-error',
            stage: 'postflight',
            run: () => {
              throw new Error(
                'password bearer raw-source https://secret.example',
              );
            },
          },
        ],
      },
    );
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain('password');
    expect(serialized).not.toContain('bearer');
    expect(serialized).not.toContain('raw-source');
    expect(serialized).not.toContain('https://');
    expect(serialized).not.toContain('subject-1');
    expect(serialized).not.toContain('issuer.example.test');
  });
});

describe('control-plane rollback validation workflow', () => {
  it('uses non-mutating mock rehearsal before activating a higher-generation pinned rollback bundle', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateInitial(fixture, runtime);
    const before = runtime.state();
    const candidate = rollbackCandidate(fixture, 8);

    const report = runControlPlaneRollbackValidationWorkflow(candidate, {
      runtime,
      activationEvidence: rollbackEvidence(fixture),
      hooks: [
        {
          hookId: 'observe-isolated-rollback-state',
          stage: 'rollback_rehearsal',
          run: (context) => {
            expect(context.runtimeState.current?.generation).toBe(8);
            return { status: 'pass' };
          },
        },
      ],
    });

    expect(report.status).toBe('pass');
    expect(stage(report, 'rollback_rehearsal')).toMatchObject({
      status: 'pass',
      evidenceClass: 'mock',
    });
    expect(report.rollback).toMatchObject({
      rehearsalRequired: true,
      rehearsalAttempted: true,
      rehearsalPassed: true,
      activatedAfterRehearsal: true,
      externalPinsSupplied: true,
      supersededGenerationReactivated: false,
      expiredLastKnownGoodResurrected: false,
    });
    expect(before.current?.generation).toBe(7);
    expect(runtime.state().current?.generation).toBe(8);
    expect(report.nonClaims.join(' ')).toContain(
      'do not undo SAP mutations, transport changes, object writes, or external side effects',
    );
  });

  it('keeps rollback rehearsal mock/non-mutating and blocks activation when rehearsal hook fails', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateInitial(fixture, runtime);
    const before = runtime.state();

    const report = runControlPlaneRollbackValidationWorkflow(
      rollbackCandidate(fixture, 8),
      {
        runtime,
        activationEvidence: rollbackEvidence(fixture),
        hooks: [
          {
            hookId: 'rollback-rehearsal-failure',
            stage: 'rollback_rehearsal',
            run: () => ({ status: 'fail' }),
          },
        ],
      },
    );

    expect(report.status).toBe('fail');
    expect(stage(report, 'rollback_rehearsal').evidenceClass).toBe('mock');
    expect(stage(report, 'rollback_rehearsal').failureCodes).toContain(
      'CP_WORKFLOW_ROLLBACK_REHEARSAL_HOOK_FAILED',
    );
    expect(report.rollback).toMatchObject({
      rehearsalAttempted: true,
      rehearsalPassed: false,
      activatedAfterRehearsal: false,
    });
    expect(runtime.state()).toEqual(before);
  });

  it('rejects a superseded rollback generation rather than reactivating it', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateInitial(fixture, runtime);
    const before = runtime.state();

    const report = runControlPlaneRollbackValidationWorkflow(
      rollbackCandidate(fixture, 6),
      {
        runtime,
        activationEvidence: rollbackEvidence(fixture),
      },
    );

    expect(report.status).toBe('fail');
    expect(stage(report, 'preflight').failureCodes).toContain(
      'CP_BUNDLE_GENERATION_DOWNGRADE',
    );
    expect(report.rollback?.supersededGenerationReactivated).toBe(false);
    expect(runtime.state()).toEqual(before);
  });

  it('rejects expired last-known-good rollback material without privilege resurrection', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateInitial(fixture, runtime);
    const before = runtime.state();

    const report = runControlPlaneRollbackValidationWorkflow(
      rollbackCandidate(fixture, 8),
      {
        runtime,
        activationEvidence: rollbackEvidence(
          fixture,
          CONTROL_PLANE_FIXTURE_NOW,
        ),
      },
    );

    expect(report.status).toBe('fail');
    expect(stage(report, 'preflight').failureCodes).toContain(
      'CP_ROLLBACK_TARGET_EXPIRED',
    );
    expect(report.rollback?.expiredLastKnownGoodResurrected).toBe(false);
    expect(runtime.state()).toEqual(before);
  });

  it('rejects replaying the latest rollback generation as forward progress', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateInitial(fixture, runtime);
    const candidate = rollbackCandidate(fixture, 8);
    const evidence = rollbackEvidence(fixture);
    const first = runControlPlaneRollbackValidationWorkflow(candidate, {
      runtime,
      activationEvidence: evidence,
    });
    expect(first.status).toBe('pass');

    const replay = runControlPlaneRollbackValidationWorkflow(candidate, {
      runtime,
      activationEvidence: evidence,
    });

    expect(replay.status).toBe('fail');
    expect(stage(replay, 'activation').failureCodes).toContain(
      'CP_ROLLBACK_GENERATION_NOT_FORWARD',
    );
    expect(replay.activation).toMatchObject({
      attempted: true,
      activated: false,
      mutatedRuntime: false,
    });
    expect(runtime.state().current?.generation).toBe(8);
  });

  it('requires external pins when rollback activates even if postflight fails', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateInitial(fixture, runtime);
    const report = runControlPlaneRollbackValidationWorkflow(
      rollbackCandidate(fixture, 8),
      {
        runtime,
        activationEvidence: rollbackEvidence(fixture),
        hooks: [
          {
            hookId: 'postflight-failure-with-activated-rollback',
            stage: 'postflight',
            run: () => ({ status: 'fail' }),
          },
        ],
      },
    );
    expect(report.status).toBe('fail');
    expect(report.rollback?.activatedAfterRehearsal).toBe(true);

    const missingPins = structuredClone(report);
    (
      missingPins.rollback as { externalPinsSupplied: boolean }
    ).externalPinsSupplied = false;
    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(missingPins),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_ROLLBACK_CONTRADICTION',
      }),
    );
  });

  it('rejects a passing rollback report that claims missing external pins', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const runtime = createRuntime(fixture, time.clock);
    activateInitial(fixture, runtime);
    const report = runControlPlaneRollbackValidationWorkflow(
      rollbackCandidate(fixture, 8),
      {
        runtime,
        activationEvidence: rollbackEvidence(fixture),
      },
    );
    const missingPins = structuredClone(report);
    (
      missingPins.rollback as { externalPinsSupplied: boolean }
    ).externalPinsSupplied = false;

    expect(() =>
      validateControlPlaneDeploymentValidationWorkflowReport(missingPins),
    ).toThrowError(
      expect.objectContaining({
        code: 'CP_WORKFLOW_REPORT_ROLLBACK_CONTRADICTION',
      }),
    );
  });
});
