import { describe, expect, it } from 'vitest';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createJsonlWriteSafetyAuditSink,
  createWriteSafetyRuntimeScope,
  evaluateWriteSafetyInvocationsWithAudit,
  evaluateWriteSafetyPolicy,
  recordWriteSafetyAuditDecision,
  resolveWriteSafetyAuditLogPath,
  runWithWriteSafetyRuntimeScope,
  setCurrentWriteSafetyRuntimeContext,
  shouldAuditWriteSafetyDecision,
  WRITE_SAFETY_AUDIT_LOG_ENV,
  WRITE_SAFETY_AUDIT_SCHEMA_VERSION,
  WriteSafetyAuditConfigError,
  WriteSafetyAuditError,
  WriteSafetyEffectiveTransportDenialError,
  writeSafetyAuditEventForDecision,
  writeSafetyEffectiveTransportRequestInterceptor,
  type WriteSafetyAuditEvent,
  type WriteSafetyAuditSink,
  type WriteSafetyOperationInvocation,
  type WriteSafetyPolicy,
} from './index';

const CORRELATION_ID = '8f4f28ee-6c4f-4f76-a6d6-7ed3b6f0920f';
const INPUT_TASK = 'DEVK900002';
const PARENT_REQUEST = 'DEVK900001';

function mutationInvocation(): WriteSafetyOperationInvocation {
  return {
    surface: 'cli',
    operation: 'source put',
    objectType: 'CLAS',
    objectName: 'ZCL_AUDIT_TEST',
    transportRequest: INPUT_TASK,
    input: {
      password: 'secret-password',
      source: 'write zsecret.',
      url: 'https://sap.example.invalid/',
    },
  };
}

function readInvocation(): WriteSafetyOperationInvocation {
  return {
    surface: 'cli',
    operation: 'source get',
    objectType: 'CLAS',
    objectName: 'ZCL_AUDIT_TEST',
  };
}

function writePolicy(
  overrides: Partial<WriteSafetyPolicy> = {},
): WriteSafetyPolicy {
  return { readOnly: false, allowWrites: true, ...overrides };
}

function memorySink(events: WriteSafetyAuditEvent[]): WriteSafetyAuditSink {
  return {
    append(event) {
      events.push(event);
    },
  };
}

function failingSink(): WriteSafetyAuditSink {
  return {
    append() {
      throw new Error('filesystem detail must stay internal');
    },
  };
}

describe('write-safety audit contract and selection', () => {
  it('builds the versioned bounded event shape without raw invocation input', () => {
    const invocation = mutationInvocation();
    const decision = evaluateWriteSafetyPolicy(invocation, writePolicy());

    const event = writeSafetyAuditEventForDecision({
      invocation,
      decision,
      evaluationPoint: 'surface',
      correlationId: CORRELATION_ID,
      now: new Date('2026-01-02T03:04:05.000Z'),
      principal: { kind: 'connection-username', id: 'SAP_USER' },
    });

    expect(event).toEqual({
      schemaVersion: WRITE_SAFETY_AUDIT_SCHEMA_VERSION,
      timestamp: '2026-01-02T03:04:05.000Z',
      correlationId: CORRELATION_ID,
      surface: 'cli',
      operation: 'source put',
      decision: 'allow',
      reasonCode: 'WRITE_SAFETY_ALLOWED',
      reason: 'The operation is allowed by write-safety policy.',
      policyVersion: 'write-safety-policy/v1',
      evaluationPoint: 'surface',
      objectType: 'CLAS',
      objectName: 'ZCL_AUDIT_TEST',
      transportRequest: INPUT_TASK,
      inventoryEntryId: 'sap.repository.object.write',
      effectiveRiskClasses: ['write'],
      unknownOperation: false,
      inputDependent: true,
      mutationSuppressed: false,
      principal: { kind: 'connection-username', id: 'SAP_USER' },
    });
    const serialized = JSON.stringify(event);
    expect(serialized).not.toContain('secret-password');
    expect(serialized).not.toContain('write zsecret');
    expect(serialized).not.toContain('https://sap.example.invalid');
    expect(serialized).not.toContain('password');
  });

  it('copies only declared bounded principal fields', () => {
    const invocation = mutationInvocation();
    const decision = evaluateWriteSafetyPolicy(invocation, writePolicy());
    const principal = {
      kind: 'connection-username',
      id: 'SAP_USER',
      password: 'secret-password',
    } as Parameters<typeof writeSafetyAuditEventForDecision>[0]['principal'];

    const event = writeSafetyAuditEventForDecision({
      invocation,
      decision,
      evaluationPoint: 'surface',
      correlationId: CORRELATION_ID,
      principal,
    });

    expect(event.principal).toEqual({
      kind: 'connection-username',
      id: 'SAP_USER',
    });
    expect(JSON.stringify(event)).not.toContain('secret-password');
  });

  it('omits empty or overlong principal identity rather than writing unbounded metadata', () => {
    const invocation = mutationInvocation();
    const decision = evaluateWriteSafetyPolicy(invocation, writePolicy());

    const overlong = writeSafetyAuditEventForDecision({
      invocation,
      decision,
      evaluationPoint: 'surface',
      correlationId: CORRELATION_ID,
      principal: { kind: 'connection-username', id: 'u'.repeat(257) },
    });
    const empty = writeSafetyAuditEventForDecision({
      invocation,
      decision,
      evaluationPoint: 'surface',
      correlationId: CORRELATION_ID,
      principal: { kind: 'connection-username', id: '   ' },
    });

    expect(overlong.principal).toBeUndefined();
    expect(empty.principal).toBeUndefined();
  });

  it('omits empty or overlong audit subject strings rather than writing unbounded metadata', () => {
    const invocation = {
      ...mutationInvocation(),
      objectName: 'x'.repeat(257),
      packageName: '   ',
      transportRequest: 't'.repeat(257),
    };
    const decision = evaluateWriteSafetyPolicy(invocation, writePolicy());

    const event = writeSafetyAuditEventForDecision({
      invocation,
      decision,
      evaluationPoint: 'surface',
      correlationId: CORRELATION_ID,
    });

    expect(event.objectType).toBe('CLAS');
    expect(event.objectName).toBeUndefined();
    expect(event.packageName).toBeUndefined();
    expect(event.transportRequest).toBeUndefined();
  });

  it('selects denies, mutation allows, and unknown/ambiguous allows but not ordinary reads', () => {
    const mutationAllow = evaluateWriteSafetyPolicy(
      mutationInvocation(),
      writePolicy(),
    );
    const mutationDeny = evaluateWriteSafetyPolicy(mutationInvocation(), {});
    const readAllow = evaluateWriteSafetyPolicy(readInvocation(), {});
    const unknownReadShaped = evaluateWriteSafetyPolicy(
      { surface: 'cli', operation: 'probe get' },
      {},
    );

    expect(shouldAuditWriteSafetyDecision(mutationDeny)).toBe(true);
    expect(shouldAuditWriteSafetyDecision(mutationAllow)).toBe(true);
    expect(shouldAuditWriteSafetyDecision(unknownReadShaped)).toBe(true);
    expect(shouldAuditWriteSafetyDecision(readAllow)).toBe(false);
  });

  it('fails closed when an audited allow cannot be written', () => {
    const invocation = mutationInvocation();
    const decision = evaluateWriteSafetyPolicy(invocation, writePolicy());

    expect(() =>
      recordWriteSafetyAuditDecision({
        invocation,
        decision,
        evaluationPoint: 'surface',
        audit: { correlationId: CORRELATION_ID, sink: failingSink() },
      }),
    ).toThrowError(WriteSafetyAuditError);
  });

  it('keeps an audited deny denied when the audit write fails', () => {
    const invocation = mutationInvocation();
    const decision = evaluateWriteSafetyPolicy(invocation, {});
    expect(decision.decision).toBe('deny');

    const result = recordWriteSafetyAuditDecision({
      invocation,
      decision,
      evaluationPoint: 'surface',
      audit: { correlationId: CORRELATION_ID, sink: failingSink() },
    });

    expect(result.status).toBe('deny-audit-failed');
    expect(result.error).toBeInstanceOf(WriteSafetyAuditError);
  });

  it('does not touch a broken sink for an ordinary successful read', () => {
    const invocation = readInvocation();
    const decision = evaluateWriteSafetyPolicy(invocation, {});
    let calls = 0;
    const sink: WriteSafetyAuditSink = {
      append() {
        calls++;
        throw new Error('broken');
      },
    };

    const result = recordWriteSafetyAuditDecision({
      invocation,
      decision,
      evaluationPoint: 'surface',
      audit: { correlationId: CORRELATION_ID, sink },
    });

    expect(result.status).toBe('not-selected');
    expect(calls).toBe(0);
  });
});

describe('write-safety audit configuration and JSONL sink', () => {
  it('is disabled by default and validates empty or relative paths fail-fast', () => {
    expect(resolveWriteSafetyAuditLogPath({ env: {} })).toBeUndefined();
    expect(() =>
      resolveWriteSafetyAuditLogPath({
        env: { [WRITE_SAFETY_AUDIT_LOG_ENV]: '' },
      }),
    ).toThrowError(WriteSafetyAuditConfigError);
    expect(() =>
      resolveWriteSafetyAuditLogPath({
        env: { [WRITE_SAFETY_AUDIT_LOG_ENV]: '   ' },
      }),
    ).toThrowError(WriteSafetyAuditConfigError);
    expect(() =>
      resolveWriteSafetyAuditLogPath({
        env: { [WRITE_SAFETY_AUDIT_LOG_ENV]: 'relative/audit.jsonl' },
      }),
    ).toThrowError(WriteSafetyAuditConfigError);
  });

  it('uses an explicit MCP path before the shared environment value', () => {
    const explicit = join(tmpdir(), 'explicit-audit.jsonl');
    expect(
      resolveWriteSafetyAuditLogPath({
        explicitPath: explicit,
        env: { [WRITE_SAFETY_AUDIT_LOG_ENV]: '' },
      }),
    ).toBe(explicit);
  });

  it('appends exact JSONL events and creates the file owner-only', () => {
    const dir = mkdtempSync(join(tmpdir(), 'adt-write-audit-'));
    try {
      const file = join(dir, 'audit.jsonl');
      const sink = createJsonlWriteSafetyAuditSink(file);
      const invocation = mutationInvocation();
      const decision = evaluateWriteSafetyPolicy(invocation, writePolicy());
      const event = writeSafetyAuditEventForDecision({
        invocation,
        decision,
        evaluationPoint: 'surface',
        correlationId: CORRELATION_ID,
      });

      sink.append(event);
      sink.append(event);

      const lines = readFileSync(file, 'utf8').trim().split('\n');
      expect(lines).toHaveLength(2);
      expect(JSON.parse(lines[0])).toEqual(event);
      expect(JSON.parse(lines[1])).toEqual(event);
      if (process.platform !== 'win32') {
        expect(statSync(file).mode & 0o777).toBe(0o600);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('does not create missing parent directories', () => {
    const dir = mkdtempSync(join(tmpdir(), 'adt-write-audit-'));
    try {
      const file = join(dir, 'missing', 'audit.jsonl');
      const sink = createJsonlWriteSafetyAuditSink(file);
      const invocation = mutationInvocation();
      const decision = evaluateWriteSafetyPolicy(invocation, writePolicy());
      const event = writeSafetyAuditEventForDecision({
        invocation,
        decision,
        evaluationPoint: 'surface',
        correlationId: CORRELATION_ID,
      });
      expect(() => sink.append(event)).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects a non-regular audit target on POSIX platforms', (context) => {
    if (process.platform === 'win32') context.skip();
    const sink = createJsonlWriteSafetyAuditSink('/dev/null');
    const invocation = mutationInvocation();
    const decision = evaluateWriteSafetyPolicy(invocation, writePolicy());
    const event = writeSafetyAuditEventForDecision({
      invocation,
      decision,
      evaluationPoint: 'surface',
      correlationId: CORRELATION_ID,
    });

    expect(() => sink.append(event)).toThrowError(WriteSafetyAuditConfigError);
  });

  it('rejects a symlinked audit path on no-follow platforms', (context) => {
    if (process.platform === 'win32') context.skip();
    const dir = mkdtempSync(join(tmpdir(), 'adt-write-audit-'));
    try {
      const target = join(dir, 'target.jsonl');
      const link = join(dir, 'audit.jsonl');
      chmodSync(dir, 0o700);
      symlinkSync(target, link);
      const sink = createJsonlWriteSafetyAuditSink(link);
      const invocation = mutationInvocation();
      const decision = evaluateWriteSafetyPolicy(invocation, writePolicy());
      const event = writeSafetyAuditEventForDecision({
        invocation,
        decision,
        evaluationPoint: 'surface',
        correlationId: CORRELATION_ID,
      });
      expect(() => sink.append(event)).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('write-safety audit effective-transport correlation', () => {
  function mutationRequest() {
    return {
      method: 'PUT',
      url: `https://sap.example.invalid/sap/bc/adt/oo/classes/zcl_audit_test/source/main?lockHandle=LOCK&corrNr=${PARENT_REQUEST}`,
      headers: {},
    };
  }

  it('emits distinct surface and pre-dispatch events with one correlation id', () => {
    const events: WriteSafetyAuditEvent[] = [];
    const audit = { correlationId: CORRELATION_ID, sink: memorySink(events) };
    const invocations = [mutationInvocation()];
    const policy = writePolicy();

    evaluateWriteSafetyInvocationsWithAudit({
      invocations,
      policy,
      evaluationPoint: 'surface',
      audit,
    });

    runWithWriteSafetyRuntimeScope(createWriteSafetyRuntimeScope(), () => {
      setCurrentWriteSafetyRuntimeContext({ policy, invocations, audit });
      writeSafetyEffectiveTransportRequestInterceptor(mutationRequest());
    });

    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      schemaVersion: WRITE_SAFETY_AUDIT_SCHEMA_VERSION,
      correlationId: CORRELATION_ID,
      evaluationPoint: 'surface',
      transportRequest: INPUT_TASK,
      decision: 'allow',
    });
    expect(events[1]).toMatchObject({
      schemaVersion: WRITE_SAFETY_AUDIT_SCHEMA_VERSION,
      correlationId: CORRELATION_ID,
      evaluationPoint: 'effective-transport',
      transportRequest: PARENT_REQUEST,
      decision: 'allow',
    });
  });

  it('emits a distinct effective event when the transport matches the surface input', () => {
    const events: WriteSafetyAuditEvent[] = [];
    const audit = { correlationId: CORRELATION_ID, sink: memorySink(events) };
    const invocations = [mutationInvocation()];
    const policy = writePolicy();

    evaluateWriteSafetyInvocationsWithAudit({
      invocations,
      policy,
      evaluationPoint: 'surface',
      audit,
    });

    runWithWriteSafetyRuntimeScope(createWriteSafetyRuntimeScope(), () => {
      setCurrentWriteSafetyRuntimeContext({ policy, invocations, audit });
      writeSafetyEffectiveTransportRequestInterceptor({
        method: 'PUT',
        url: `https://sap.example.invalid/sap/bc/adt/oo/classes/zcl_audit_test/source/main?lockHandle=LOCK&corrNr=${INPUT_TASK}`,
        headers: {},
      });
    });

    expect(events).toHaveLength(2);
    expect(events.map((event) => event.evaluationPoint)).toEqual([
      'surface',
      'effective-transport',
    ]);
    expect(events[0]?.transportRequest).toBe(INPUT_TASK);
    expect(events[1]?.transportRequest).toBe(INPUT_TASK);
  });

  it('does not duplicate the exact same effective evaluation in one invocation', () => {
    const events: WriteSafetyAuditEvent[] = [];
    const audit = { correlationId: CORRELATION_ID, sink: memorySink(events) };
    const invocations = [mutationInvocation()];
    const policy = writePolicy();

    runWithWriteSafetyRuntimeScope(createWriteSafetyRuntimeScope(), () => {
      setCurrentWriteSafetyRuntimeContext({ policy, invocations, audit });
      writeSafetyEffectiveTransportRequestInterceptor(mutationRequest());
      writeSafetyEffectiveTransportRequestInterceptor(mutationRequest());
    });

    expect(events).toHaveLength(1);
    expect(events[0]?.evaluationPoint).toBe('effective-transport');
  });

  it('records the same effective evaluation again in a separate activation', () => {
    const events: WriteSafetyAuditEvent[] = [];
    const audit = { correlationId: CORRELATION_ID, sink: memorySink(events) };
    const invocations = [mutationInvocation()];
    const policy = writePolicy();

    for (let activation = 0; activation < 2; activation++) {
      runWithWriteSafetyRuntimeScope(createWriteSafetyRuntimeScope(), () => {
        setCurrentWriteSafetyRuntimeContext({ policy, invocations, audit });
        writeSafetyEffectiveTransportRequestInterceptor(mutationRequest());
      });
    }

    expect(events).toHaveLength(2);
    expect(events.map((event) => event.evaluationPoint)).toEqual([
      'effective-transport',
      'effective-transport',
    ]);
  });

  it('fails closed before dispatch when the effective allow audit write fails', () => {
    let writes = 0;
    const sink: WriteSafetyAuditSink = {
      append() {
        writes++;
        if (writes === 2) throw new Error('disk full');
      },
    };
    const audit = { correlationId: CORRELATION_ID, sink };
    const invocations = [mutationInvocation()];
    const policy = writePolicy();

    evaluateWriteSafetyInvocationsWithAudit({
      invocations,
      policy,
      evaluationPoint: 'surface',
      audit,
    });

    expect(() =>
      runWithWriteSafetyRuntimeScope(createWriteSafetyRuntimeScope(), () => {
        setCurrentWriteSafetyRuntimeContext({ policy, invocations, audit });
        writeSafetyEffectiveTransportRequestInterceptor(mutationRequest());
      }),
    ).toThrowError(WriteSafetyAuditError);
  });

  it('keeps an effective transport denial authoritative when deny audit fails', () => {
    const audit = { correlationId: CORRELATION_ID, sink: failingSink() };
    const invocations = [mutationInvocation()];
    const policy = writePolicy({ denyTransports: [PARENT_REQUEST] });

    let caught: unknown;
    try {
      runWithWriteSafetyRuntimeScope(createWriteSafetyRuntimeScope(), () => {
        setCurrentWriteSafetyRuntimeContext({ policy, invocations, audit });
        writeSafetyEffectiveTransportRequestInterceptor(mutationRequest());
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(WriteSafetyEffectiveTransportDenialError);
    expect(caught).not.toBeInstanceOf(WriteSafetyAuditError);
  });
});
