import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CENTRALIZED_AUDIT_ENVELOPE_SCHEMA_VERSION,
  CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS,
  ControlPlaneAuditIngestError,
  ControlPlaneContractError,
  ControlPlaneBundleRuntime,
  ControlPlaneDiscoveryProjectionCache,
  ControlPlaneQuotaAccountant,
  ControlPlaneAuditProducer,
  InMemoryControlPlaneQuotaStore,
  ReferenceControlPlaneAuditCollector,
  appendAuditCaptureFailure,
  composeControlPlaneAuditExportMode,
  controlPlaneAuditPrincipalDigest,
  controlPlaneAuditRedeliveryDigest,
  createControlPlaneAuditBatch,
  createControlPlaneDiscoveryProjection,
  captureControlPlaneRuntimeAudit,
  completeCentralizedAuditEnvelope,
  createJsonlControlPlaneAuditEnvelopeSink,
  deliverControlPlaneAuditBatchWithRetry,
  digestControlPlaneAuditPayload,
  digestControlPlaneJson,
  readJsonlControlPlaneAuditSpool,
  unwiredControlPlaneAuditPayload,
  validateCentralizedAuditEnvelope,
  validateControlPlaneAuditPayload,
  type CentralizedAuditEnvelope,
  type ControlPlaneAuditBundleLifecyclePayload,
  type ControlPlaneAuditCapture,
  type ControlPlaneAuditPayload,
  type ControlPlaneQuotaAdmissionInput,
} from './index';
import type { WriteSafetyAuditEvent } from '../write-safety/audit';
import {
  createControlPlaneTestFixture,
  CONTROL_PLANE_FIXTURE_NOW,
} from './fixtures';
import type { WriteSafetyOperationInvocation } from '../write-safety/policy-types';
import {
  controlPlaneQuotaAuditCorrelation,
  controlPlaneQuotaDecisionAuditPayload,
} from './audit-quota-evidence';

class MemoryEnvelopeSink {
  readonly events: CentralizedAuditEnvelope[] = [];
  #failNext = false;

  failNext(): void {
    this.#failNext = true;
  }

  append(envelope: CentralizedAuditEnvelope): void {
    if (this.#failNext) {
      this.#failNext = false;
      throw new Error('injected capture failure');
    }
    this.events.push(envelope);
  }
}

function createProducer(
  sink: { append(envelope: CentralizedAuditEnvelope): void },
  options: { readonly streamId?: string; readonly clock?: () => string } = {},
) {
  let nextId = 0;
  return new ControlPlaneAuditProducer({
    producer: {
      deploymentId: 'deployment-fixture',
      deploymentClass: 'mcp_http',
      environmentClass: 'test',
      nodeId: 'node-test',
      instanceId: 'instance-test',
      streamId: options.streamId ?? 'stream-test',
      surface: 'mcp_http',
      runtimeVersion: 'test-runtime',
    },
    clock: options.clock ?? (() => '2026-12-14T12:00:00Z'),
    eventIdFactory: () => `event-${++nextId}`,
    sink,
  });
}

function digest(value: unknown): string {
  return digestControlPlaneJson(value);
}

function bundlePayload(
  input: {
    readonly generation?: number;
    readonly reverseKeys?: boolean;
  } = {},
): ControlPlaneAuditBundleLifecyclePayload {
  const generation = input.generation ?? 1;
  const fields = {
    schemaVersion:
      CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS['bundle-lifecycle'],
    payloadFamily: 'bundle-lifecycle' as const,
    action: 'activation' as const,
    evidenceClass: 'static' as const,
    status: 'success' as const,
    bundleId: 'bundle-test',
    generation,
    bundleDigest: digest({ bundle: generation }),
    reportDigest: digest({ report: generation }),
    mutatedRuntime: true,
  };
  if (!input.reverseKeys) return Object.freeze(fields);
  return Object.freeze(
    Object.fromEntries(Object.entries(fields).reverse()),
  ) as unknown as ControlPlaneAuditBundleLifecyclePayload;
}

function deploymentValidationPayload(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schemaVersion:
      CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS['deployment-validation'],
    payloadFamily: 'deployment-validation',
    action: 'preflight',
    evidenceClass: 'local_runtime',
    status: 'pass',
    reportDigest: digest({ report: 'validation-fixture' }),
    artifactEvidence: [],
    failedCheckCodes: [],
    checkStatusCounts: { pass: 1, fail: 0, unenforced: 0 },
    nonClaimsDigest: digest([]),
    ...overrides,
  };
}

function capturePayload(
  producer: ControlPlaneAuditProducer,
  payload: ControlPlaneAuditPayload = bundlePayload(),
): CentralizedAuditEnvelope {
  const result = producer.capture(payload);
  expect(result.status).toBe('captured');
  if (result.status !== 'captured') {
    throw new Error('expected successful control-plane audit capture');
  }
  return result.envelope;
}

function requiredAt<T>(values: readonly T[], index: number): T {
  const value = values.at(index);
  if (value === undefined) {
    throw new Error(`test expected index ${index} to exist`);
  }
  return value;
}

function withRecovery(
  envelope: CentralizedAuditEnvelope,
  firstMissingSequence: number,
  lastMissingSequence: number,
): CentralizedAuditEnvelope {
  const { eventDigest: _eventDigest, ...preimage } = envelope;
  return completeCentralizedAuditEnvelope({
    ...preimage,
    captureRecovery: {
      firstMissingSequence,
      lastMissingSequence,
      missingCount: lastMissingSequence - firstMissingSequence + 1,
      reasonCode: 'CP_AUDIT_LOCAL_CAPTURE_FAILED',
      observedAt: '2026-12-14T12:00:00Z',
    },
  });
}

function writeSafetyEvent(correlationId = 'corr-1'): WriteSafetyAuditEvent {
  return {
    schemaVersion: 'write-safety-audit/v1',
    timestamp: '2026-12-14T12:00:00Z',
    correlationId,
    surface: 'mcp',
    operation: 'update_source',
    decision: 'deny',
    reasonCode: 'WRITE_SAFETY_MUTATION_DENIED',
    reason: 'denied',
    policyVersion: 'write-safety-policy/v1',
    evaluationPoint: 'surface',
    effectiveRiskClasses: ['write'],
    unknownOperation: false,
    inputDependent: false,
    mutationSuppressed: false,
  };
}

describe('centralized audit envelope contracts and producer streams', () => {
  it('produces canonical digests stable across hostile key insertion order and sensitive to content', () => {
    const leftSink = new MemoryEnvelopeSink();
    const rightSink = new MemoryEnvelopeSink();
    const left = capturePayload(
      createProducer(leftSink),
      bundlePayload({ reverseKeys: false }),
    );
    const right = capturePayload(
      createProducer(rightSink),
      bundlePayload({ reverseKeys: true }),
    );
    expect(left.eventDigest).toBe(right.eventDigest);
    expect(left.payloadDigest).toBe(right.payloadDigest);
    expect(validateCentralizedAuditEnvelope(left).eventDigest).toBe(
      left.eventDigest,
    );

    const changed = capturePayload(
      createProducer(new MemoryEnvelopeSink()),
      bundlePayload({ generation: 2 }),
    );
    expect(changed.payloadDigest).not.toBe(left.payloadDigest);
    expect(changed.eventDigest).not.toBe(left.eventDigest);
  });

  it('assigns unique monotonic sequences under async interleaving within one stream', async () => {
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    const results = await Promise.all(
      Array.from({ length: 30 }, (_, index) =>
        Promise.resolve().then(() =>
          producer.capture(bundlePayload({ generation: index + 1 })),
        ),
      ),
    );
    const sequences = results.map(
      (result) => result.envelope?.producerSequence,
    );
    expect(new Set(sequences).size).toBe(30);
    expect([...sequences].sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual(
      Array.from({ length: 30 }, (_, index) => index + 1),
    );
    expect(sink.events.map((event) => event.producerSequence)).toEqual(
      Array.from({ length: 30 }, (_, index) => index + 1),
    );
    const bySequence = sink.events;
    for (let index = 1; index < bySequence.length; index += 1) {
      expect(bySequence.at(index)?.previousEventDigest).toBe(
        bySequence.at(index - 1)?.eventDigest,
      );
    }
  });

  it('validates mutatedRuntime type for non-runtime bundle actions', () => {
    expect(() =>
      validateControlPlaneAuditPayload({
        ...bundlePayload(),
        action: 'publication',
        mutatedRuntime: { rawInput: 'untrusted' },
      }),
    ).toThrow(/mutatedRuntime/u);
  });

  it('treats asynchronous sink acceptance as capture failure with explicit recovery', () => {
    const events: CentralizedAuditEnvelope[] = [];
    let asynchronous = true;
    const sink = {
      append(envelope: CentralizedAuditEnvelope): void {
        if (asynchronous) {
          asynchronous = false;
          return Promise.resolve() as never;
        }
        events.push(envelope);
      },
    };
    const producer = createProducer(sink);
    expect(producer.capture(bundlePayload({ generation: 1 })).status).toBe(
      'capture-failed',
    );
    const recovered = producer.capture(bundlePayload({ generation: 2 }));
    expect(recovered.status).toBe('captured');
    expect(recovered.envelope?.captureRecovery).toMatchObject({
      firstMissingSequence: 1,
      lastMissingSequence: 1,
    });
  });

  it('rejects reentrant producer capture without breaking the outer chain', () => {
    const events: CentralizedAuditEnvelope[] = [];
    let nestedError: unknown;
    let reentered = false;
    const sink = {
      append(envelope: CentralizedAuditEnvelope): void {
        if (!reentered) {
          reentered = true;
          try {
            producer.capture(bundlePayload({ generation: 99 }));
          } catch (error) {
            nestedError = error;
          }
        }
        events.push(envelope);
      },
    };
    const producer = createProducer(sink);
    const first = producer.capture(bundlePayload({ generation: 1 }));
    const second = producer.capture(bundlePayload({ generation: 2 }));
    expect(first.status).toBe('captured');
    expect(second.status).toBe('captured');
    expect(nestedError).toBeInstanceOf(Error);
    expect(String(nestedError)).toContain('not reentrant');
    expect(events.map((event) => event.producerSequence)).toEqual([1, 2]);
  });

  it('does not poison write-safety retry when event id construction fails first', () => {
    const sink = new MemoryEnvelopeSink();
    let failFactory = true;
    const producer = new ControlPlaneAuditProducer({
      producer: {
        deploymentId: 'deployment-fixture',
        instanceId: 'instance-test',
        streamId: 'stream-test',
      },
      clock: () => '2026-12-14T12:00:00Z',
      eventIdFactory: () => {
        if (failFactory) {
          failFactory = false;
          throw new Error('factory outage');
        }
        return 'event-after-factory-recovery';
      },
      sink,
    });
    const event = writeSafetyEvent('corr-retry');
    expect(() => producer.captureWriteSafetyEvent(event)).toThrow(
      /factory outage/u,
    );
    expect(producer.captureWriteSafetyEvent(event).status).toBe('captured');
    expect(sink.events).toHaveLength(1);
  });

  it('normalizes explicit undefined optional principal and deployment fields before pseudonym hashing', () => {
    expect(() =>
      controlPlaneAuditPrincipalDigest({
        deployment: {
          deploymentId: 'deployment-fixture',
          environmentClass: undefined,
        },
        principal: {
          kind: 'service',
          issuer: 'issuer-test',
          subject: 'subject-test',
          tenant: undefined,
        },
      }),
    ).not.toThrow();
  });

  it('requires an explicit sink rather than treating construction as captured evidence', () => {
    expect(
      () =>
        new ControlPlaneAuditProducer({
          producer: {
            deploymentId: 'deployment-fixture',
            instanceId: 'instance-test',
            streamId: 'stream-test',
          },
          sink: undefined as never,
        }),
    ).toThrow(/explicit synchronous local sink/u);
  });

  it('rejects invalid producer identity and correlation before consuming sequence', () => {
    const sink = new MemoryEnvelopeSink();
    expect(
      () =>
        new ControlPlaneAuditProducer({
          producer: {
            deploymentId: '',
            instanceId: 'instance-test',
            streamId: 'stream-test',
          },
          sink,
        }),
    ).toThrow(/bounded string/u);

    const producer = createProducer(sink);
    expect(() =>
      producer.capture(bundlePayload(), {
        correlation: { invocationId: '' },
      }),
    ).toThrow(/bounded string/u);
    expect(sink.events).toHaveLength(0);
    const recovered = producer.capture(bundlePayload());
    expect(recovered.status).toBe('captured');
    expect(recovered.envelope?.producerSequence).toBe(1);
  });

  it('treats explicitly undefined correlation fields as absent optional evidence', () => {
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    const evidence = captureControlPlaneRuntimeAudit({
      capture: producer,
      payload: { ...bundlePayload(), rejectionCode: undefined },
      correlation: { invocationId: undefined },
    });
    expect(evidence).toMatchObject({ status: 'captured' });
    expect(sink.events).toHaveLength(1);
  });

  it('rejects a zero failure-ledger bound instead of unbounded retention', () => {
    expect(() =>
      appendAuditCaptureFailure(
        [],
        {
          status: 'capture-failed',
          errorCode: 'CP_AUDIT_CAPTURE_EXCEPTION',
        },
        0,
      ),
    ).toThrow(/positive safe integer/u);
  });

  it('rejects a custom capture result that claims success without a valid envelope', () => {
    const capture = {
      capture: () => ({ status: 'captured' }) as never,
    } as ControlPlaneAuditCapture;
    const evidence = captureControlPlaneRuntimeAudit({
      capture,
      payload: bundlePayload(),
    });
    expect(evidence).toMatchObject({
      status: 'capture-failed',
      errorCode: 'CP_AUDIT_CAPTURE_EXCEPTION',
    });
  });

  it('rejects a custom capture result whose valid envelope carries different payload evidence', () => {
    const wrongPayload = bundlePayload({ generation: 2 });
    const wrongEnvelope = completeCentralizedAuditEnvelope({
      schemaVersion: CENTRALIZED_AUDIT_ENVELOPE_SCHEMA_VERSION,
      eventId: 'wrong-payload-envelope',
      producer: {
        deploymentId: 'deployment-fixture',
        instanceId: 'instance-test',
        streamId: 'stream-test',
      },
      producerSequence: 1,
      emittedAt: '2026-12-14T12:00:00Z',
      emissionClock: { trust: 'producer-local-observation' },
      payloadSchemaVersion: wrongPayload.schemaVersion,
      payloadFamily: wrongPayload.payloadFamily,
      payloadDigest: digestControlPlaneAuditPayload(wrongPayload),
      payload: wrongPayload,
    });
    const capture = {
      capture: () => ({ status: 'captured', envelope: wrongEnvelope }),
    } as ControlPlaneAuditCapture;
    const evidence = captureControlPlaneRuntimeAudit({
      capture,
      payload: bundlePayload({ generation: 1 }),
    });
    expect(evidence).toMatchObject({
      status: 'capture-failed',
      errorCode: 'CP_AUDIT_CAPTURE_EXCEPTION',
    });
  });

  it('rejects contradictory partially unwired role assignment evidence', () => {
    expect(() =>
      validateControlPlaneAuditPayload({
        schemaVersion:
          CONTROL_PLANE_AUDIT_PAYLOAD_SCHEMA_VERSIONS['role-assignment'],
        payloadFamily: 'role-assignment',
        action: 'creation',
        evidenceClass: 'static',
        wired: false,
        outcome: 'unwired',
        principalDigest: digest('principal'),
      }),
    ).toThrow(/explicit unwired semantics/u);
  });

  it('rejects repeated trusted event ids within one producer stream', () => {
    const sink = new MemoryEnvelopeSink();
    const producer = new ControlPlaneAuditProducer({
      producer: {
        deploymentId: 'deployment-fixture',
        instanceId: 'instance-test',
        streamId: 'stream-test',
      },
      eventIdFactory: () => 'repeated-event-id',
      sink,
    });
    expect(producer.capture(bundlePayload()).status).toBe('captured');
    expect(() => producer.capture(bundlePayload())).toThrow(
      /repeated an event id/u,
    );
    expect(sink.events).toHaveLength(1);
  });

  it('wraps write-safety payloads without rewriting them and rejects rewrapping one emission object', () => {
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    const event = writeSafetyEvent();
    const wrapped = producer.captureWriteSafetyEvent(event);
    expect(wrapped.status).toBe('captured');
    expect(wrapped.envelope?.payload).toEqual(event);
    expect(wrapped.envelope?.payloadFamily).toBeUndefined();
    expect(wrapped.envelope?.correlation?.invocationId).toBe('corr-1');
    expect(() => producer.captureWriteSafetyEvent(event)).toThrow(
      /same trusted write-safety event object/u,
    );
    const distinctSameFields = writeSafetyEvent();
    expect(producer.captureWriteSafetyEvent(distinctSameFields).status).toBe(
      'captured',
    );
  });

  it('treats explicitly undefined write-safety optional fields as absent', () => {
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    const event = {
      ...writeSafetyEvent(),
      principal: { kind: 'unknown' as const, id: undefined },
    };
    const wrapped = producer.captureWriteSafetyEvent(event);
    expect(wrapped.status).toBe('captured');
    expect(wrapped.envelope?.payload).toMatchObject({
      principal: { kind: 'unknown' },
    });
  });

  it('keeps contract-only administration families explicitly unwired', () => {
    const role = unwiredControlPlaneAuditPayload(
      'role-assignment',
      'role-administration',
    );
    const operator = unwiredControlPlaneAuditPayload(
      'operator-administration',
      'operator-configuration',
    );
    expect(role).toMatchObject({
      action: 'unwired',
      wired: false,
      outcome: 'unwired',
    });
    expect(operator).toMatchObject({
      action: 'unwired',
      wired: false,
      outcome: 'unwired',
    });
  });

  it('validates write-safety surface and risk-class enums before wrapping', () => {
    const producer = createProducer(new MemoryEnvelopeSink());
    expect(() =>
      producer.captureWriteSafetyEvent({
        ...writeSafetyEvent(),
        surface: 'other',
      } as unknown as WriteSafetyAuditEvent),
    ).toThrow(/surface/u);
    expect(() =>
      producer.captureWriteSafetyEvent({
        ...writeSafetyEvent(),
        effectiveRiskClasses: ['other'],
      } as unknown as WriteSafetyAuditEvent),
    ).toThrow(/effectiveRiskClasses/u);
  });

  it('rejects sparse audit arrays before validating their entries', () => {
    const producer = createProducer(new MemoryEnvelopeSink());
    expect(() =>
      producer.captureWriteSafetyEvent({
        ...writeSafetyEvent(),
        effectiveRiskClasses: new Array(1),
      } as unknown as WriteSafetyAuditEvent),
    ).toThrow(/missing array indices/u);
    expect(() =>
      validateControlPlaneAuditPayload(
        deploymentValidationPayload({ artifactEvidence: new Array(1) }),
      ),
    ).toThrow(/missing array indices/u);
  });

  it('requires mock evidence for rollback rehearsal in both validation families', () => {
    expect(() =>
      validateControlPlaneAuditPayload({
        ...bundlePayload(),
        action: 'rollback_rehearsal',
        status: 'mock',
        mutatedRuntime: false,
        evidenceClass: 'live_service',
      }),
    ).toThrow(/mock evidence/u);
    expect(() =>
      validateControlPlaneAuditPayload(
        deploymentValidationPayload({
          action: 'rollback_rehearsal',
          evidenceClass: 'live_service',
        }),
      ),
    ).toThrow(/mock evidence/u);
  });

  it('rejects non-enumerable validation counters before serialization', () => {
    const counts = { pass: 1, fail: 0, unenforced: 0 };
    Object.defineProperty(counts, 'fail', {
      value: 0,
      enumerable: false,
      configurable: true,
      writable: true,
    });
    expect(() =>
      validateControlPlaneAuditPayload(
        deploymentValidationPayload({ checkStatusCounts: counts }),
      ),
    ).toThrow(/enumerable/u);
  });

  it('rejects passing deployment-validation evidence that contains failure evidence', () => {
    expect(() =>
      validateControlPlaneAuditPayload(
        deploymentValidationPayload({
          failedCheckCodes: ['CP_VALIDATION_FAILED'],
        }),
      ),
    ).toThrow(/contradictory/u);
    expect(() =>
      validateControlPlaneAuditPayload(
        deploymentValidationPayload({
          checkStatusCounts: { pass: 1, fail: 1, unenforced: 0 },
        }),
      ),
    ).toThrow(/contradictory/u);
  });

  it('blocks write-safety reentry from the trusted event-id factory before consuming identity', () => {
    const sink = new MemoryEnvelopeSink();
    const event = writeSafetyEvent('corr-reentrant-factory');
    let calls = 0;
    const producer: ControlPlaneAuditProducer = new ControlPlaneAuditProducer({
      producer: {
        deploymentId: 'deployment-fixture',
        instanceId: 'instance-test',
        streamId: 'stream-test',
      },
      clock: () => '2026-12-14T12:00:00Z',
      eventIdFactory: () => {
        calls += 1;
        if (calls === 1) producer.captureWriteSafetyEvent(event);
        return `event-${calls}`;
      },
      sink,
    });
    expect(() => producer.captureWriteSafetyEvent(event)).toThrow(
      /not reentrant/u,
    );
    expect(sink.events).toHaveLength(0);
    expect(producer.captureWriteSafetyEvent(event).status).toBe('captured');
    expect(sink.events).toHaveLength(1);
  });

  it('consumes rejected asynchronous sink acceptance as capture failure evidence', async () => {
    let rejectNext = true;
    const events: CentralizedAuditEnvelope[] = [];
    const sink = {
      append(envelope: CentralizedAuditEnvelope): void {
        if (rejectNext) {
          rejectNext = false;
          return Promise.reject(new Error('rejected async sink')) as never;
        }
        events.push(envelope);
      },
    };
    const producer = createProducer(sink);
    expect(producer.capture(bundlePayload()).status).toBe('capture-failed');
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    const recovered = producer.capture(bundlePayload({ generation: 2 }));
    expect(recovered.status).toBe('captured');
    expect(recovered.envelope?.captureRecovery).toMatchObject({
      firstMissingSequence: 1,
      lastMissingSequence: 1,
    });
  });

  it('preserves JSONL record boundaries when appending after an unterminated line', () => {
    const directory = mkdtempSync(join(tmpdir(), 'adt-audit-spool-newline-'));
    try {
      const path = join(directory, 'audit.jsonl');
      const memorySink = new MemoryEnvelopeSink();
      const existing = capturePayload(createProducer(memorySink));
      // Test writes the exact temporary spool path it created.
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test writes the exact temporary spool path it created.
      writeFileSync(path, JSON.stringify(existing), 'utf8');
      const fileSink = createJsonlControlPlaneAuditEnvelopeSink(path);
      capturePayload(createProducer(fileSink, { streamId: 'stream-second' }));
      expect(readJsonlControlPlaneAuditSpool(path)).toHaveLength(2);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('rejects spool appends beyond the configured event-count bound', () => {
    const directory = mkdtempSync(join(tmpdir(), 'adt-audit-spool-events-'));
    try {
      const path = join(directory, 'audit.jsonl');
      const memorySink = new MemoryEnvelopeSink();
      const existing = capturePayload(createProducer(memorySink));
      const lines = Array.from({ length: 1024 }, () =>
        JSON.stringify(existing),
      );
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test writes the exact temporary spool path it created.
      writeFileSync(path, `${lines.join('\n')}\n`, 'utf8');
      const fileSink = createJsonlControlPlaneAuditEnvelopeSink(path, {
        maxBytes: 2 * 1024 * 1024,
        maxEvents: 1024,
      });
      expect(() => fileSink.append(existing)).toThrow(/event-count/u);
      expect(
        readJsonlControlPlaneAuditSpool(path, { maxBytes: 2 * 1024 * 1024 }),
      ).toHaveLength(1024);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('rejects invalid UTF-8 before trusting decoded spool evidence', () => {
    const directory = mkdtempSync(join(tmpdir(), 'adt-audit-spool-utf8-'));
    try {
      const path = join(directory, 'audit.jsonl');
      const memorySink = new MemoryEnvelopeSink();
      const original = capturePayload(createProducer(memorySink));
      const { eventDigest: _eventDigest, ...preimage } = original;
      const replacementEvent = completeCentralizedAuditEnvelope({
        ...preimage,
        eventId: 'event-�',
      });
      const validBytes = Buffer.from(
        `${JSON.stringify(replacementEvent)}
`,
        'utf8',
      );
      // Test writes the exact temporary spool path it created.
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test writes the exact temporary spool path it created.
      writeFileSync(path, validBytes);
      expect(readJsonlControlPlaneAuditSpool(path)[0]?.eventId).toBe('event-�');

      const validReplacement = Buffer.from([0xef, 0xbf, 0xbd]);
      const index = validBytes.indexOf(validReplacement);
      expect(index).toBeGreaterThanOrEqual(0);
      const invalidBytes = Buffer.concat([
        validBytes.subarray(0, index),
        Buffer.from([0xff]),
        validBytes.subarray(index + validReplacement.length),
      ]);
      // Test writes the exact temporary spool path it created.
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test writes the exact temporary spool path it created.
      writeFileSync(path, invalidBytes);
      expect(() => readJsonlControlPlaneAuditSpool(path)).toThrow(/utf-8/iu);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')(
    'rejects a FIFO spool path without blocking in open',
    () => {
      const directory = mkdtempSync(join(tmpdir(), 'adt-audit-spool-fifo-'));
      try {
        const path = join(directory, 'audit.fifo');
        execFileSync('mkfifo', [path]);
        expect(() => readJsonlControlPlaneAuditSpool(path)).toThrow(
          /regular file/u,
        );
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    },
  );

  it('reads bounded local JSONL spool envelopes without stronger durability claims', () => {
    const directory = mkdtempSync(join(tmpdir(), 'adt-audit-spool-'));
    try {
      const path = join(directory, 'audit.jsonl');
      const fileSink = createJsonlControlPlaneAuditEnvelopeSink(path);
      const producer = new ControlPlaneAuditProducer({
        producer: {
          deploymentId: 'deployment-fixture',
          instanceId: 'instance-file',
          streamId: 'stream-file',
        },
        clock: () => '2026-12-14T12:00:00Z',
        sink: fileSink,
      });
      producer.capture(bundlePayload());
      const events = readJsonlControlPlaneAuditSpool(path);
      expect(events).toHaveLength(1);
      expect(events[0]?.schemaVersion).toBe(
        CENTRALIZED_AUDIT_ENVELOPE_SCHEMA_VERSION,
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('enforces the local spool append byte bound as capture failure evidence', () => {
    const directory = mkdtempSync(join(tmpdir(), 'adt-audit-spool-bound-'));
    try {
      const path = join(directory, 'audit.jsonl');
      const fileSink = createJsonlControlPlaneAuditEnvelopeSink(path, {
        maxBytes: 16,
      });
      const producer = new ControlPlaneAuditProducer({
        producer: {
          deploymentId: 'deployment-fixture',
          instanceId: 'instance-file',
          streamId: 'stream-file',
        },
        clock: () => '2026-12-14T12:00:00Z',
        sink: fileSink,
      });
      const result = producer.capture(bundlePayload());
      expect(result.status).toBe('capture-failed');
      // Test inspects the exact temporary spool path it created.
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- Test inspects the exact temporary spool path it created.
      expect(statSync(path).size).toBe(0);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe('deterministic batches retry and reference collector', () => {
  it('preserves event and batch identity across export retry and deduplicates exact redelivery', async () => {
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    capturePayload(producer, bundlePayload({ generation: 1 }));
    capturePayload(producer, bundlePayload({ generation: 2 }));
    const initial = createControlPlaneAuditBatch({
      events: sink.events,
      exportedAt: '2026-12-14T12:01:00Z',
      exportAttemptId: 'attempt-initial',
    });
    const collector = new ReferenceControlPlaneAuditCollector({
      clock: () => '2026-12-14T12:02:00Z',
      receiptIdFactory: () => 'receipt-1',
    });
    let deliveries = 0;
    const result = await deliverControlPlaneAuditBatchWithRetry({
      batch: initial,
      maxAttempts: 2,
      clock: () => '2026-12-14T12:03:00Z',
      attemptIdFactory: () => `attempt-${deliveries + 1}`,
      deliver: async (batch) => {
        deliveries += 1;
        if (deliveries === 1) throw new Error('retryable outage');
        return collector.ingest(batch);
      },
    });
    expect(result.delivered).toBe(true);
    expect(result.attempts).toBe(2);
    expect(result.batch.exportMetadata.retryCount).toBe(1);
    expect(result.batch.manifest.batchDigest).toBe(
      initial.manifest.batchDigest,
    );
    expect(result.batch.events.map((event) => event.eventId)).toEqual(
      initial.events.map((event) => event.eventId),
    );
    expect(result.receipt?.persisted).toBe(true);
    expect(result.receipt?.storage).toEqual({
      kind: 'in-memory-reference',
      evidenceClass: 'mock',
      durability: 'process-memory-only',
    });

    const duplicate = collector.ingest(result.batch);
    expect(duplicate.duplicateRedelivery).toBe(true);
    expect(collector.acceptedEventCount).toBe(2);
    const redeliveryDigests = result.batch.events.map((event) =>
      controlPlaneAuditRedeliveryDigest(event),
    );
    expect(new Set(redeliveryDigests).size).toBe(2);
  });

  it('does not copy raw transport error text into export failure evidence', async () => {
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    capturePayload(producer);
    const batch = createControlPlaneAuditBatch({
      events: sink.events,
      exportedAt: '2026-12-14T12:01:00Z',
      exportAttemptId: 'attempt-raw-error',
    });
    const result = await deliverControlPlaneAuditBatchWithRetry({
      batch,
      maxAttempts: 1,
      deliver: async () => {
        throw new Error('https://collector.example.test/?token=secret');
      },
    });
    expect(result.delivered).toBe(false);
    expect(result.failure?.message).toBe(
      'audit export delivery failed after bounded retry',
    );
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(JSON.stringify(result)).not.toContain('collector.example.test');
  });

  it('does not retry deterministic contract rejection as transient transport failure', async () => {
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    capturePayload(producer);
    const batch = createControlPlaneAuditBatch({
      events: sink.events,
      exportedAt: '2026-12-14T12:01:00Z',
      exportAttemptId: 'attempt-permanent-rejection',
    });
    let attempts = 0;
    await expect(
      deliverControlPlaneAuditBatchWithRetry({
        batch,
        maxAttempts: 3,
        deliver: async () => {
          attempts += 1;
          throw new ControlPlaneContractError(
            'CP_AUDIT_TEST_PERMANENT',
            'permanent rejection',
          );
        },
      }),
    ).rejects.toThrow(ControlPlaneContractError);
    expect(attempts).toBe(1);
  });

  it('does not retry deterministic reference-collector rejection', async () => {
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    capturePayload(producer, bundlePayload({ generation: 1 }));
    capturePayload(producer, bundlePayload({ generation: 2 }));
    const initial = createControlPlaneAuditBatch({
      events: [requiredAt(sink.events, 1)],
      exportedAt: '2026-12-14T12:01:00Z',
      exportAttemptId: 'attempt-deterministic-collector-rejection',
    });
    const collector = new ReferenceControlPlaneAuditCollector();
    let attempts = 0;
    await expect(
      deliverControlPlaneAuditBatchWithRetry({
        batch: initial,
        maxAttempts: 3,
        deliver: async (batch) => {
          attempts += 1;
          return collector.ingest(batch);
        },
      }),
    ).rejects.toThrow(ControlPlaneAuditIngestError);
    expect(attempts).toBe(1);
  });

  it('classifies collector rejection evidence by stable error codes', () => {
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    capturePayload(producer, bundlePayload({ generation: 1 }));
    capturePayload(producer, bundlePayload({ generation: 2 }));
    const valid = createControlPlaneAuditBatch({
      events: sink.events,
      exportedAt: '2026-12-14T12:01:00Z',
      exportAttemptId: 'attempt-classification',
    });
    const reversed = {
      ...valid,
      events: [requiredAt(valid.events, 1), requiredAt(valid.events, 0)],
    };
    const collector = new ReferenceControlPlaneAuditCollector();
    expect(() => collector.ingest(reversed)).toThrow(
      ControlPlaneAuditIngestError,
    );
    expect(collector.quarantines.at(-1)).toMatchObject({
      classification: 'conflict',
      reasonCode: 'CP_AUDIT_SEQUENCE_CONFLICT',
    });

    const invalidEnumEvent = {
      ...requiredAt(valid.events, 0),
      payload: {
        ...unwiredControlPlaneAuditPayload('role-assignment', 'role-test'),
        outcome: 'other',
      },
    };
    expect(() =>
      collector.ingest({ ...valid, events: [invalidEnumEvent] }),
    ).toThrow(ControlPlaneAuditIngestError);
    expect(collector.quarantines.at(-1)).toMatchObject({
      classification: 'malformed',
      reasonCode: 'CP_AUDIT_UNSUPPORTED_ENUM_VALUE',
    });
  });

  it('preserves quarantine rejection evidence when the collector clock fails', () => {
    const collector = new ReferenceControlPlaneAuditCollector({
      clock: () => {
        throw new Error('collector clock unavailable');
      },
    });
    const malformedBatch = {
      schemaVersion: 'centralized-audit-batch/v1',
      manifest: {},
      exportMetadata: {},
      events: [],
    };
    expect(() => collector.ingest(malformedBatch)).toThrow(
      ControlPlaneAuditIngestError,
    );
    expect(collector.quarantines).toHaveLength(1);
    expect(collector.quarantines[0]).toMatchObject({
      classification: 'malformed',
      at: 'collector-clock-unavailable',
    });
  });

  it('does not collapse distinct events sharing invocation correlation identity', () => {
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    for (const generation of [1, 2]) {
      const result = producer.capture(bundlePayload({ generation }), {
        correlation: { invocationId: 'shared-invocation' },
      });
      expect(result.status).toBe('captured');
    }
    const batch = createControlPlaneAuditBatch({
      events: sink.events,
      exportedAt: '2026-12-14T12:01:00Z',
      exportAttemptId: 'attempt-shared-correlation',
    });
    const collector = new ReferenceControlPlaneAuditCollector();
    const receipt = collector.ingest(batch);
    expect(receipt.eventCount).toBe(2);
    expect(collector.acceptedEventCount).toBe(2);
  });

  it('rejects malformed or digest-conflicting batches loudly with quarantine evidence', () => {
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    capturePayload(producer);
    const batch = createControlPlaneAuditBatch({
      events: sink.events,
      exportedAt: '2026-12-14T12:01:00Z',
      exportAttemptId: 'attempt-malformed',
    });
    const collector = new ReferenceControlPlaneAuditCollector();
    expect(() =>
      collector.ingest({ ...batch, events: batch.events.slice(1) }),
    ).toThrow(ControlPlaneAuditIngestError);
    expect(collector.quarantines.at(-1)?.classification).toBe('malformed');

    const tamperedEvent = {
      ...requiredAt(batch.events, 0),
      payload: { ...requiredAt(batch.events, 0).payload, generation: 99 },
    };
    expect(() =>
      collector.ingest({ ...batch, events: [tamperedEvent] }),
    ).toThrow(ControlPlaneAuditIngestError);
    expect(collector.quarantines.at(-1)?.classification).toBe(
      'digest-mismatch',
    );
    expect(collector.acceptedEventCount).toBe(0);
  });

  it('verifies chain digest continuity across explicitly marked capture gaps', () => {
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    capturePayload(producer, bundlePayload({ generation: 1 }));
    sink.failNext();
    expect(producer.capture(bundlePayload({ generation: 2 })).status).toBe(
      'capture-failed',
    );
    capturePayload(producer, bundlePayload({ generation: 3 }));
    expect(sink.events.map((event) => event.producerSequence)).toEqual([1, 3]);
    expect(sink.events[1]?.previousEventDigest).toBe(
      sink.events[0]?.eventDigest,
    );

    const validGapBatch = createControlPlaneAuditBatch({
      events: sink.events,
      exportedAt: '2026-12-14T12:01:00Z',
      exportAttemptId: 'attempt-valid-gap-chain',
    });
    expect(validGapBatch.manifest.producerStreams[0]?.continuity).toBe(
      'capture_gap_present',
    );

    const original = requiredAt(sink.events, 1);
    const { eventDigest: _eventDigest, ...preimage } = original;
    const tampered = completeCentralizedAuditEnvelope({
      ...preimage,
      previousEventDigest: '0'.repeat(64),
    });
    expect(() =>
      createControlPlaneAuditBatch({
        events: [requiredAt(sink.events, 0), tampered],
        exportedAt: '2026-12-14T12:01:00Z',
        exportAttemptId: 'attempt-tampered-gap-chain',
      }),
    ).toThrow(/chain digest/u);

    const validCollector = new ReferenceControlPlaneAuditCollector();
    validCollector.ingest(
      createControlPlaneAuditBatch({
        events: [requiredAt(sink.events, 0)],
        exportedAt: '2026-12-14T12:01:00Z',
        exportAttemptId: 'attempt-valid-chain-first',
      }),
    );
    const validSecondBatch = createControlPlaneAuditBatch({
      events: [requiredAt(sink.events, 1)],
      exportedAt: '2026-12-14T12:02:00Z',
      exportAttemptId: 'attempt-valid-chain-second',
    });
    expect(validCollector.ingest(validSecondBatch).chainVerification).toBe(
      'partial_capture_gap',
    );

    const collector = new ReferenceControlPlaneAuditCollector();
    collector.ingest(
      createControlPlaneAuditBatch({
        events: [requiredAt(sink.events, 0)],
        exportedAt: '2026-12-14T12:01:00Z',
        exportAttemptId: 'attempt-chain-first',
      }),
    );
    const tamperedSecondBatch = createControlPlaneAuditBatch({
      events: [tampered],
      exportedAt: '2026-12-14T12:02:00Z',
      exportAttemptId: 'attempt-chain-second',
    });
    expect(() => collector.ingest(tamperedSecondBatch)).toThrow(
      ControlPlaneAuditIngestError,
    );
    expect(collector.quarantines.at(-1)?.classification).toBe(
      'digest-mismatch',
    );
  });

  it('rejects contradictory recovery markers on contiguous transitions in batches and across batches', () => {
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    capturePayload(producer, bundlePayload({ generation: 1 }));
    capturePayload(producer, bundlePayload({ generation: 2 }));
    capturePayload(producer, bundlePayload({ generation: 3 }));
    const contradictory = withRecovery(requiredAt(sink.events, 2), 2, 2);
    expect(() =>
      createControlPlaneAuditBatch({
        events: [requiredAt(sink.events, 1), contradictory],
        exportedAt: '2026-12-14T12:01:00Z',
        exportAttemptId: 'attempt-contradictory-recovery',
      }),
    ).toThrow(/contiguous captured transition/u);

    const collector = new ReferenceControlPlaneAuditCollector();
    collector.ingest(
      createControlPlaneAuditBatch({
        events: [requiredAt(sink.events, 0), requiredAt(sink.events, 1)],
        exportedAt: '2026-12-14T12:01:00Z',
        exportAttemptId: 'attempt-contiguous-first',
      }),
    );
    const secondBatch = createControlPlaneAuditBatch({
      events: [contradictory],
      exportedAt: '2026-12-14T12:02:00Z',
      exportAttemptId: 'attempt-contiguous-second',
    });
    expect(() => collector.ingest(secondBatch)).toThrow(
      ControlPlaneAuditIngestError,
    );
    expect(collector.quarantines.at(-1)).toMatchObject({
      classification: 'conflict',
      reasonCode: 'CP_AUDIT_CAPTURE_RECOVERY_CONTRADICTION',
    });
  });

  it('blocks reentrant collector ingest from receipt callbacks before commit', () => {
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    capturePayload(producer);
    const batch = createControlPlaneAuditBatch({
      events: sink.events,
      exportedAt: '2026-12-14T12:01:00Z',
      exportAttemptId: 'attempt-reentrant-collector',
    });
    let reentryError: unknown;
    const collector = new ReferenceControlPlaneAuditCollector({
      receiptIdFactory: () => {
        try {
          collector.ingest(batch);
        } catch (error) {
          reentryError = error;
        }
        throw new Error('receipt callback failed');
      },
    });
    expect(() => collector.ingest(batch)).toThrow(/receipt callback failed/u);
    expect(reentryError).toBeInstanceOf(ControlPlaneAuditIngestError);
    expect(collector.acceptedEventCount).toBe(0);
  });

  it('does not partially commit collector redelivery state when receipt inputs fail', () => {
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    capturePayload(producer);
    const batch = createControlPlaneAuditBatch({
      events: sink.events,
      exportedAt: '2026-12-14T12:01:00Z',
      exportAttemptId: 'attempt-atomicity',
    });
    let failReceiptFactory = true;
    const collector = new ReferenceControlPlaneAuditCollector({
      receiptIdFactory: () => {
        if (failReceiptFactory) throw new Error('injected receipt failure');
        return 'receipt-after-retry';
      },
    });
    expect(() => collector.ingest(batch)).toThrow(/injected receipt failure/u);
    failReceiptFactory = false;
    expect(collector.ingest(batch).eventCount).toBe(1);
    expect(collector.acceptedEventCount).toBe(1);
  });

  it('accepts only explicitly marked capture-recovery gaps as partial chain evidence', () => {
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    sink.failNext();
    const failed = producer.capture(bundlePayload({ generation: 1 }));
    expect(failed.status).toBe('capture-failed');
    capturePayload(producer, bundlePayload({ generation: 2 }));
    expect(sink.events).toHaveLength(1);
    expect(sink.events[0]?.producerSequence).toBe(2);
    expect(sink.events[0]?.captureRecovery).toMatchObject({
      firstMissingSequence: 1,
      lastMissingSequence: 1,
      missingCount: 1,
    });
    const batch = createControlPlaneAuditBatch({
      events: sink.events,
      exportedAt: '2026-12-14T12:01:00Z',
      exportAttemptId: 'attempt-gap',
    });
    expect(batch.manifest.producerStreams[0]?.continuity).toBe(
      'capture_gap_present',
    );
    const collector = new ReferenceControlPlaneAuditCollector();
    const receipt = collector.ingest(batch);
    expect(receipt.chainVerification).toBe('partial_capture_gap');

    const contiguousSink = new MemoryEnvelopeSink();
    const contiguousProducer = createProducer(contiguousSink);
    for (const generation of [1, 2, 3]) {
      capturePayload(contiguousProducer, bundlePayload({ generation }));
    }
    const rejecting = new ReferenceControlPlaneAuditCollector();
    rejecting.ingest(
      createControlPlaneAuditBatch({
        events: [requiredAt(contiguousSink.events, 0)],
        exportedAt: '2026-12-14T12:01:00Z',
        exportAttemptId: 'attempt-unmarked-gap-first',
      }),
    );
    const unmarkedBatch = createControlPlaneAuditBatch({
      events: [requiredAt(contiguousSink.events, 2)],
      exportedAt: '2026-12-14T12:02:00Z',
      exportAttemptId: 'attempt-unmarked-gap',
    });
    expect(() => rejecting.ingest(unmarkedBatch)).toThrow(
      ControlPlaneAuditIngestError,
    );
    expect(rejecting.quarantines.at(-1)?.classification).toBe('sequence-gap');
  });

  it('rejects changed auxiliary producer identity across batches in one stream', () => {
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    capturePayload(producer, bundlePayload({ generation: 1 }));
    capturePayload(producer, bundlePayload({ generation: 2 }));
    const collector = new ReferenceControlPlaneAuditCollector();
    collector.ingest(
      createControlPlaneAuditBatch({
        events: [requiredAt(sink.events, 0)],
        exportedAt: '2026-12-14T12:01:00Z',
        exportAttemptId: 'attempt-producer-first',
      }),
    );
    const second = requiredAt(sink.events, 1);
    const { eventDigest: originalDigest, ...preimage } = second;
    expect(originalDigest).toBe(second.eventDigest);
    const changedProducerEvent = completeCentralizedAuditEnvelope({
      ...preimage,
      producer: { ...second.producer, surface: 'cli' as const },
    });
    const changedBatch = createControlPlaneAuditBatch({
      events: [changedProducerEvent],
      exportedAt: '2026-12-14T12:02:00Z',
      exportAttemptId: 'attempt-producer-changed',
    });
    expect(() => collector.ingest(changedBatch)).toThrow(
      ControlPlaneAuditIngestError,
    );
    expect(collector.quarantines.at(-1)).toMatchObject({
      classification: 'conflict',
      reasonCode: 'CP_AUDIT_PRODUCER_IDENTITY_CONFLICT',
    });
  });

  it('makes disabled export explicit and fails fast for unwired operator-configured export', () => {
    const base = {
      schemaVersion: 'control-plane-audit-export/v1' as const,
      envelopeLineage: 'centralized-audit-envelope/v1' as const,
      payloadFamilies: ['bundle-lifecycle' as const],
      sequenceGapMode: 'marker_required' as const,
      prohibitedFields: [
        'credentials',
        'signingPrivateKeys',
        'sourceCode',
        'arbitraryToolInput',
        'sapPasswords',
        'bearerTokens',
        'rawUrls',
        'unverifiedPrincipalClaims',
      ] as const,
    };
    expect(
      composeControlPlaneAuditExportMode({ ...base, exportMode: 'disabled' }),
    ).toMatchObject({
      enforced: false,
      reasonCode: 'CP_AUDIT_EXPORT_DISABLED_BY_OPERATOR',
    });
    expect(
      composeControlPlaneAuditExportMode({
        ...base,
        exportMode: 'local_spool',
      }),
    ).toMatchObject({ reasonCode: 'CP_AUDIT_EXPORT_LOCAL_SPOOL_ONLY' });
    expect(() =>
      composeControlPlaneAuditExportMode({
        ...base,
        exportMode: 'operator_configured',
        endpointRef: 'operator-endpoint',
      }),
    ).toThrow(/no remote endpoint implementation/u);
  });
});

function mutableClock(initial = CONTROL_PLANE_FIXTURE_NOW) {
  let current = initial;
  return {
    clock: () => current,
    set(value: string) {
      current = value;
    },
    addSeconds(seconds: number) {
      current = new Date(Date.parse(current) + seconds * 1000).toISOString();
    },
  };
}

type Fixture = ReturnType<typeof createControlPlaneTestFixture>;

function fixtureRuntime(
  fixture: Fixture,
  clock: () => string,
  auditCapture?: ControlPlaneAuditCapture,
) {
  return new ControlPlaneBundleRuntime({
    deployment: fixture.validationInput.deployment,
    trustAnchors: fixture.validationInput.trustAnchors,
    implementationCeilingMaxima: {
      ...fixture.validationInput.implementationCeilingMaxima,
      sap_concurrency: 1000,
      sap_request_rate: 1000,
      mutation_admission: 1000,
      session_concurrency: 1000,
      edge_admission_rate: 1000,
      queue_occupancy: 1000,
      queue_wait: 1000,
    },
    clock,
    ...(auditCapture ? { auditCapture } : {}),
  });
}

function activateFixture(
  fixture: Fixture,
  runtime: ControlPlaneBundleRuntime,
  bundle: unknown = fixture.bundle,
) {
  return runtime.activateBundle(bundle, {
    lastSuccessfulSyncAt: '2026-12-14T11:45:00Z',
  });
}

function payloadActions(sink: MemoryEnvelopeSink): readonly string[] {
  return sink.events.map((event) =>
    event.payloadFamily
      ? (event.payload as { action: string }).action
      : 'write-safety',
  );
}

describe('runtime control-plane audit emission', () => {
  it('preserves stateful plain-object audit capture hooks', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    const statefulCapture: ControlPlaneAuditCapture & { calls: number } = {
      calls: 0,
      capture(payload, options) {
        this.calls += 1;
        return producer.capture(payload, options);
      },
    };
    const runtime = fixtureRuntime(fixture, time.clock, statefulCapture);
    const activated = activateFixture(fixture, runtime);
    expect(activated.activated).toBe(true);
    expect(statefulCapture.calls).toBe(2);
    expect(activated.auditCapture?.map((entry) => entry.status)).toEqual([
      'captured',
      'captured',
    ]);
  });

  it('captures bundle activation and rejection evidence without changing runtime behavior', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    const runtime = fixtureRuntime(fixture, time.clock, producer);
    const activated = activateFixture(fixture, runtime);
    expect(activated.activated).toBe(true);
    expect(activated.auditCapture?.map((entry) => entry.status)).toEqual([
      'captured',
      'captured',
    ]);
    expect(payloadActions(sink)).toEqual([
      'activation',
      'activation_validation',
    ]);
    for (const envelope of sink.events) {
      expect(
        (envelope.payload as { evidenceClass?: string }).evidenceClass,
      ).toBe('local_runtime');
    }
    const stateAfterActivation = runtime.state();

    const invalid = structuredClone(fixture.bundle) as Record<string, unknown>;
    invalid.generation = 8;
    const rejected = activateFixture(fixture, runtime, invalid);
    expect(rejected.activated).toBe(false);
    expect(rejected.auditCapture?.map((entry) => entry.status)).toEqual([
      'captured',
      'captured',
    ]);
    expect(payloadActions(sink).slice(-2)).toEqual([
      'rejection',
      'activation_validation',
    ]);
    expect(runtime.state()).toEqual(stateAfterActivation);
  });

  it('emits only explicit mock rehearsal evidence for rollback rehearsal', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    const runtime = fixtureRuntime(fixture, time.clock, producer);
    activateFixture(fixture, runtime);
    sink.events.length = 0;
    const rehearsal = runtime.rehearseRollback(fixture.bundle, {
      lastSuccessfulSyncAt: '2026-12-14T11:45:00Z',
    });
    expect(rehearsal.activated).toBe(true);
    expect(rehearsal.evidenceClass).toBe('mock');
    expect(rehearsal.mutatedRuntime).toBe(false);
    expect(payloadActions(sink)).toEqual([
      'rollback_rehearsal',
      'rollback_rehearsal',
    ]);
    for (const envelope of sink.events) {
      const payload = envelope.payload as {
        evidenceClass?: string;
        mutatedRuntime?: boolean;
      };
      expect(payload.evidenceClass).toBe('mock');
      if ('mutatedRuntime' in payload)
        expect(payload.mutatedRuntime).toBe(false);
    }
  });

  it('captures dynamic pruning projection generation and activation evidence without invocation input', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    const runtime = fixtureRuntime(fixture, time.clock);
    activateFixture(fixture, runtime);
    const snapshot = runtime.createAuthorizationSnapshot({
      trustedPrincipalEvidence: {
        evidenceType: 'trusted-proxy',
        principal: {
          kind: 'person',
          issuer: 'https://issuer.example.test',
          subject: 'subject-1',
          tenant: 'tenant-fixture',
        },
        authenticatedAt: '2026-12-14T11:50:00Z',
      },
    });
    const cache = new ControlPlaneDiscoveryProjectionCache();
    const canonicalInputs = {
      runtimeSurface: 'mcp_http' as const,
      staticPolicyDigest: digest('static-policy'),
    };
    const projection = createControlPlaneDiscoveryProjection({
      snapshot,
      now: snapshot.createdAt,
      cache,
      auditCapture: producer,
      canonicalInputs,
    });
    expect(projection.auditCapture?.map((entry) => entry.status)).toEqual([
      'captured',
    ]);
    expect(payloadActions(sink)).toEqual(['projection_generated']);
    const cacheHitProjection = createControlPlaneDiscoveryProjection({
      snapshot,
      now: snapshot.createdAt,
      cache,
      auditCapture: producer,
      canonicalInputs,
    });
    expect(cacheHitProjection.auditCapture).toHaveLength(1);
    expect(payloadActions(sink)).toEqual([
      'projection_generated',
      'projection_cache_hit',
    ]);
    for (const envelope of sink.events) {
      expect(JSON.stringify(envelope)).not.toContain('ZFIXTURE_PROGRAM');
      expect(JSON.stringify(envelope)).not.toContain('transportRequest');
    }
  });
});

function signedQuotaFixture(
  fixture: Fixture,
  mutate: (unsigned: Record<string, unknown>) => void,
) {
  const unsigned = structuredClone(fixture.unsignedBundle) as Record<
    string,
    unknown
  >;
  mutate(unsigned);
  return fixture.signBundle(unsigned);
}

function quotaAdmissionInput(
  snapshot: ReturnType<
    ControlPlaneBundleRuntime['createAuthorizationSnapshot']
  >,
  reservationId?: string,
): ControlPlaneQuotaAdmissionInput {
  const invocation: WriteSafetyOperationInvocation = {
    surface: 'mcp',
    operation: 'update_source',
    objectType: 'PROG',
    objectName: 'ZFIXTURE_PROGRAM',
    packageName: 'ZFIXTURE_CORE',
    transportRequest: 'FIXK900001',
  };
  return {
    snapshot,
    runtimeSurface: 'mcp_http',
    invocationEvidence: { invocations: [invocation] },
    ...(reservationId ? { reservationId } : {}),
  };
}

function quotaRuntimeAndSnapshot(
  fixture: Fixture,
  time: ReturnType<typeof mutableClock>,
  bundle: unknown = fixture.bundle,
) {
  const runtime = fixtureRuntime(fixture, time.clock);
  expect(activateFixture(fixture, runtime, bundle).activated).toBe(true);
  return runtime.createAuthorizationSnapshot({
    trustedPrincipalEvidence: {
      evidenceType: 'trusted-proxy',
      principal: {
        kind: 'person',
        issuer: 'https://issuer.example.test',
        subject: 'subject-1',
        tenant: 'tenant-fixture',
      },
      authenticatedAt: '2026-12-14T11:50:00Z',
    },
  });
}

describe('quota runtime audit emission', () => {
  it('scopes quota principal correlation pseudonyms to deployment evidence', () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const snapshot = quotaRuntimeAndSnapshot(fixture, time);
    const same = controlPlaneQuotaAuditCorrelation({ snapshot });
    const otherDeployment = controlPlaneQuotaAuditCorrelation({
      snapshot: {
        ...snapshot,
        deployment: {
          ...snapshot.deployment,
          deploymentId: 'deployment-other',
        },
      },
    });
    expect(same.principalDigest).toMatch(/^[0-9a-f]{64}$/u);
    expect(same.principalDigest).not.toBe(otherDeployment.principalDigest);
  });

  it('captures invocation allow/deny decisions with typed digest evidence and no raw tool input', async () => {
    const fixture = createControlPlaneTestFixture();
    const bundle = signedQuotaFixture(fixture, (unsigned) => {
      const payloads = unsigned.payloads as {
        quotaPolicy: {
          profiles: { dimensions: Record<string, unknown>[] }[];
          weightedCosts: unknown[];
        };
      };
      requiredAt(payloads.quotaPolicy.profiles, 0).dimensions = [
        {
          dimension: 'invocation_dispatch',
          mode: 'strict_governed',
          limit: 1,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      payloads.quotaPolicy.weightedCosts = [];
    });
    const time = mutableClock();
    const snapshot = quotaRuntimeAndSnapshot(fixture, time, bundle);
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    const accountant = new ControlPlaneQuotaAccountant({
      store: new InMemoryControlPlaneQuotaStore(),
      deployment: snapshot.deployment,
      clock: time.clock,
      runtimeInstanceId: 'runtime-test',
      wiredSurfaces: ['mcp_http'],
      auditCapture: producer,
    });
    const first = await accountant.admitInvocationDispatch(
      quotaAdmissionInput(snapshot),
    );
    const second = await accountant.admitInvocationDispatch(
      quotaAdmissionInput(snapshot),
    );
    expect(first.decision).toBe('allow');
    expect(second.decision).toBe('deny');
    expect(first.auditCapture?.[0]?.status).toBe('captured');
    expect(second.auditCapture?.[0]?.status).toBe('captured');
    expect(payloadActions(sink)).toEqual([
      'invocation_admission',
      'invocation_admission',
    ]);
    const denyPayload = sink.events[1]?.payload as unknown as Record<
      string,
      unknown
    >;
    expect(denyPayload.reasonCode).toBe('CONTROL_PLANE_QUOTA_EXHAUSTED');
    expect(denyPayload.applicabilityDigest).toMatch(/^[0-9a-f]{64}$/u);
    expect(JSON.stringify(sink.events)).not.toContain('ZFIXTURE_PROGRAM');
    expect(JSON.stringify(sink.events)).not.toContain('FIXK900001');
  });

  it('classifies approximate usage only from enforced constraints in the current admission', () => {
    const applicability = [
      {
        status: 'not_applicable' as const,
        policyFamily: 'quotaPolicy' as const,
        dimension: 'sap_network_start' as const,
        profileId: 'profile-test',
        surface: 'mcp_http' as const,
        mode: 'bounded_local_approximation' as const,
        reasonCode:
          'CONTROL_PLANE_QUOTA_ADMISSION_KIND_NOT_APPLICABLE' as const,
        enforcementEvidence: 'bounded_local_approximation' as const,
      },
    ];
    const payload = controlPlaneQuotaDecisionAuditPayload({
      baseAction: 'invocation_admission',
      admissionKind: 'invocation_dispatch',
      decision: {
        decision: 'allow',
        reasonCode: 'CONTROL_PLANE_QUOTA_ALLOWED',
        reason: 'allowed',
        applicability,
      },
    });
    expect(payload.action).toBe('invocation_admission');
    const enforcedPayload = controlPlaneQuotaDecisionAuditPayload({
      baseAction: 'invocation_admission',
      admissionKind: 'invocation_dispatch',
      decision: {
        decision: 'allow',
        reasonCode: 'CONTROL_PLANE_QUOTA_ALLOWED',
        reason: 'allowed',
        applicability: [
          {
            ...requiredAt(applicability, 0),
            status: 'enforced' as const,
            reasonCode: 'CONTROL_PLANE_QUOTA_ENFORCED' as const,
          },
        ],
      },
    });
    expect(enforcedPayload.action).toBe('approximate_mode_usage');
  });

  it('preserves the earlier capture failure when the authority boundary replaces allow with denial', async () => {
    const fixture = createControlPlaneTestFixture();
    const time = mutableClock();
    const snapshot = quotaRuntimeAndSnapshot(fixture, time);
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    let expired = false;
    const expiringCapture: ControlPlaneAuditCapture = {
      capture(payload, options) {
        if (
          !expired &&
          payload.payloadFamily === 'quota-accounting' &&
          payload.action === 'network_start_admission' &&
          payload.decision === 'allow'
        ) {
          expired = true;
          time.set('2026-12-15T00:00:01Z');
          sink.failNext();
        }
        return producer.capture(payload, options);
      },
    };
    const accountant = new ControlPlaneQuotaAccountant({
      store: new InMemoryControlPlaneQuotaStore(),
      deployment: snapshot.deployment,
      clock: time.clock,
      runtimeInstanceId: 'runtime-test',
      wiredSurfaces: ['mcp_http'],
      auditCapture: expiringCapture,
    });
    const decision = await accountant.revalidateSapNetworkStartAuthority(
      quotaAdmissionInput(snapshot),
    );
    expect(decision.decision).toBe('deny');
    expect(decision.auditCapture?.map((entry) => entry.status)).toEqual([
      'capture-failed',
      'captured',
    ]);
  });

  it('captures reservation commit void reconciliation and preserves decisions when capture fails', async () => {
    const fixture = createControlPlaneTestFixture();
    const bundle = signedQuotaFixture(fixture, (unsigned) => {
      const payloads = unsigned.payloads as {
        quotaPolicy: {
          profiles: { dimensions: Record<string, unknown>[] }[];
          weightedCosts: unknown[];
        };
      };
      requiredAt(payloads.quotaPolicy.profiles, 0).dimensions = [
        {
          dimension: 'mutation_dispatch',
          mode: 'strict_governed',
          limit: 10,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
        {
          dimension: 'sap_network_start',
          mode: 'strict_governed',
          limit: 10,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
        {
          dimension: 'invocation_dispatch',
          mode: 'strict_governed',
          limit: 1,
          windowSeconds: 60,
          surfaces: ['mcp_http'],
        },
      ];
      payloads.quotaPolicy.weightedCosts = [];
    });
    const time = mutableClock();
    const snapshot = quotaRuntimeAndSnapshot(fixture, time, bundle);
    const sink = new MemoryEnvelopeSink();
    const producer = createProducer(sink);
    const store = new InMemoryControlPlaneQuotaStore();
    const accountant = new ControlPlaneQuotaAccountant({
      store,
      deployment: snapshot.deployment,
      clock: time.clock,
      runtimeInstanceId: 'runtime-test',
      wiredSurfaces: ['mcp_http'],
      auditCapture: producer,
      defaultMutationReservationTtlSeconds: 2,
    });
    expect(
      (await accountant.admitInvocationDispatch(quotaAdmissionInput(snapshot)))
        .decision,
    ).toBe('allow');
    const reserved = await accountant.reserveMutationDispatch(
      quotaAdmissionInput(snapshot),
    );
    expect(reserved.decision).toBe('allow');
    const reservationId = reserved.reservation?.reservationId;
    expect(reservationId).toBeDefined();
    const committed = await accountant.admitSapNetworkStart(
      quotaAdmissionInput(snapshot, reservationId),
    );
    expect(committed.decision).toBe('allow');
    expect(committed.auditCapture?.[0]?.status).toBe('captured');

    const secondReservation = await accountant.reserveMutationDispatch(
      quotaAdmissionInput(snapshot),
    );
    const secondId = secondReservation.reservation?.reservationId;
    expect(secondId).toBeDefined();
    expect(
      await accountant.voidMutationReservation(
        secondId ?? '',
        'voided_before_dispatch',
      ),
    ).toBe(true);

    const expiring = await accountant.reserveMutationDispatch(
      quotaAdmissionInput(snapshot),
    );
    expect(expiring.reservation).toBeDefined();
    time.addSeconds(3);
    const reconciled = await accountant.reconcileExpiredReservations();
    expect(
      reconciled.some((entry) => entry.reason === 'expired_unreconciled'),
    ).toBe(true);
    expect(payloadActions(sink)).toEqual(
      expect.arrayContaining([
        'mutation_reservation',
        'reservation_commit',
        'reservation_void',
        'reservation_reconciliation',
      ]),
    );

    sink.failNext();
    const readOnlyInput = quotaAdmissionInput(snapshot);
    const deniedCapture = await accountant.reserveMutationDispatch({
      ...readOnlyInput,
      invocationEvidence: {
        invocations: [
          {
            surface: 'mcp' as const,
            operation: 'get_source',
            objectType: 'PROG',
            objectName: 'ZFIXTURE_PROGRAM',
          },
        ],
      },
    });
    expect(deniedCapture.decision).toBe('deny');
    expect(deniedCapture.quota.decision).toBe('deny');
    expect(deniedCapture.quota.auditCapture?.[0]?.status).toBe(
      'capture-failed',
    );
    sink.failNext();
    await accountant.voidMutationReservation(
      'unknown-runtime-reservation',
      'voided_after_cancellation',
    );
    expect(accountant.auditCaptureHealth().status).toBe('capture-failed');
    expect(accountant.auditCaptureHealth().failures.length).toBeGreaterThan(0);
  });
});
