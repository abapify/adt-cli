import { describe, expect, it, vi } from 'vitest';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  WRITE_SAFETY_AUDIT_LOG_ENV,
  WRITE_SAFETY_AUDIT_SCHEMA_VERSION,
  WriteSafetyAuditError,
  writeSafetyEffectiveTransportRequestInterceptor,
  type WriteSafetyAuditEvent,
  type WriteSafetyAuditSink,
  type WriteSafetyPolicy,
} from '@abapify/adt-services';
import {
  writeSafetyInterceptionWithRuntimeContext,
  writeSafetyServer,
} from '../src/lib/tools/write-safety';
import { destinationModeServer } from '../src/lib/tools/destination-mode';
import { createMcpServer } from '../src/lib/server';
import { WriteSafetyAuditConfigError } from '@abapify/adt-services';

const WRITE_OPT_IN: WriteSafetyPolicy = {
  readOnly: false,
  allowWrites: true,
};

const STRICT_POLICY: WriteSafetyPolicy = {};

type Handler = (
  args: Record<string, unknown>,
  extra: { sessionId?: string },
) => Promise<unknown>;

function captureServer(): {
  server: McpServer;
  handlers: Map<string, Handler>;
} {
  const handlers = new Map<string, Handler>();
  const server = {
    tool(...args: unknown[]): void {
      handlers.set(args[0] as string, args.at(-1) as Handler);
    },
  } as unknown as McpServer;
  return { server, handlers };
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
      throw new Error('private filesystem detail');
    },
  };
}

function updateSourceArgs(): Record<string, unknown> {
  return {
    baseUrl: 'https://sap.example.invalid',
    username: 'DEVELOPER',
    password: 'secret-password',
    objectType: 'CLAS',
    objectName: 'ZCL_AUDIT_TEST',
    sourceCode: 'CLASS zcl_audit_test DEFINITION. ENDCLASS.',
    transport: 'DEVK900002',
  };
}

function resultText(result: unknown): string {
  const typed = result as { content?: Array<{ text?: string }> };
  return typed.content?.[0]?.text ?? '';
}

describe('MCP write-safety audit wrapper', () => {
  it('audits an allowed mutation with bounded metadata and connection-user labeling', async () => {
    const events: WriteSafetyAuditEvent[] = [];
    const { server, handlers } = captureServer();
    const guarded = writeSafetyServer(server, WRITE_OPT_IN, {
      sink: memorySink(events),
    });
    let handlerCalls = 0;
    guarded.tool('update_source', {}, async () => {
      handlerCalls++;
      return { content: [{ type: 'text', text: '{}' }] };
    });

    const handler = handlers.get('update_source');
    expect(handler).toBeDefined();
    const result = await handler?.(updateSourceArgs(), {});

    expect(result).not.toMatchObject({ isError: true });
    expect(handlerCalls).toBe(1);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      schemaVersion: WRITE_SAFETY_AUDIT_SCHEMA_VERSION,
      surface: 'mcp',
      operation: 'update_source',
      decision: 'allow',
      evaluationPoint: 'surface',
      objectType: 'CLAS',
      objectName: 'ZCL_AUDIT_TEST',
      transportRequest: 'DEVK900002',
      principal: { kind: 'connection-username', id: 'DEVELOPER' },
    });
    expect(events[0]?.correlationId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u,
    );
    const serialized = JSON.stringify(events[0]);
    expect(serialized).not.toContain('secret-password');
    expect(serialized).not.toContain('CLASS zcl_audit_test');
    expect(serialized).not.toContain('https://sap.example.invalid');
  });

  it('audits a deny and does not invoke the tool handler', async () => {
    const events: WriteSafetyAuditEvent[] = [];
    const { server, handlers } = captureServer();
    const guarded = writeSafetyServer(server, STRICT_POLICY, {
      sink: memorySink(events),
    });
    let handlerCalls = 0;
    guarded.tool('update_source', {}, async () => {
      handlerCalls++;
      return { content: [{ type: 'text', text: '{}' }] };
    });

    const result = (await handlers.get('update_source')?.(updateSourceArgs(), {
      sessionId: 'session-1',
    })) as { isError?: boolean };

    expect(result.isError).toBe(true);
    expect(handlerCalls).toBe(0);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      surface: 'mcp',
      operation: 'update_source',
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_READ_ONLY_MODE',
      evaluationPoint: 'surface',
    });
  });

  it('audits an explicit action deny with bounded secret-free evidence', async () => {
    const events: WriteSafetyAuditEvent[] = [];
    const { server, handlers } = captureServer();
    const guarded = writeSafetyServer(
      server,
      { ...WRITE_OPT_IN, denyActions: ['update_source'] },
      { sink: memorySink(events) },
    );
    let handlerCalls = 0;
    guarded.tool('update_source', {}, async () => {
      handlerCalls++;
      return { content: [{ type: 'text', text: '{}' }] };
    });

    const sensitiveInputMarkers = {
      pem: 'certificate-pem-non-credential-marker',
      rfcPayload: 'rfc-payload-non-credential-marker',
      vcsToken: 'redacted-non-credential-marker',
      value: 'redacted-config-value-marker',
      message: 'commit-message-non-secret-marker',
      description: 'commit-description-non-secret-marker',
    };
    const sensitiveInput = {
      ...updateSourceArgs(),
      activate: true,
      ...sensitiveInputMarkers,
    };
    const result = (await handlers.get('update_source')?.(sensitiveInput, {
      sessionId: 'session-1',
    })) as { isError?: boolean };

    expect(result.isError).toBe(true);
    expect(handlerCalls).toBe(0);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      surface: 'mcp',
      operation: 'update_source',
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_ACTION_DENIED',
      evaluationPoint: 'surface',
      objectType: 'CLAS',
      objectName: 'ZCL_AUDIT_TEST',
      transportRequest: 'DEVK900002',
      effectiveRiskClasses: ['write', 'activation'],
    });
    expect(events[0]?.reason).toContain('"update_source"');
    const serialized = JSON.stringify(events[0]);
    expect(serialized).not.toContain('secret-password');
    expect(serialized).not.toContain('CLASS zcl_audit_test');
    expect(serialized).not.toContain('https://sap.example.invalid');
    for (const marker of Object.values(sensitiveInputMarkers)) {
      expect(serialized).not.toContain(marker);
    }
  });

  it('audits an explicit lifecycle denial instead of applying the carveout', () => {
    const events: WriteSafetyAuditEvent[] = [];
    const result = writeSafetyInterceptionWithRuntimeContext(
      'sap_admin',
      { action: 'connect', username: 'DEVELOPER' },
      { denyActions: ['sap_admin.connect'] },
      { sink: memorySink(events) },
    );

    expect(result).toMatchObject({ isError: true });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      surface: 'mcp',
      operation: 'sap_admin',
      action: 'connect',
      decision: 'deny',
      reasonCode: 'WRITE_SAFETY_ACTION_DENIED',
      evaluationPoint: 'surface',
    });
    expect(JSON.stringify(events[0])).not.toContain('secret-password');
  });

  it('audits the facade lifecycle carveout as a bounded local-state mutation allowance', () => {
    const events: WriteSafetyAuditEvent[] = [];
    const result = writeSafetyInterceptionWithRuntimeContext(
      'sap_admin',
      { action: 'connect', username: 'DEVELOPER' },
      STRICT_POLICY,
      { sink: memorySink(events) },
    );

    expect(result).toBeUndefined();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      surface: 'mcp',
      operation: 'sap_admin',
      action: 'connect',
      decision: 'allow',
      reasonCode: 'WRITE_SAFETY_ALLOWED',
      inventoryEntryId: 'sap.session.connect',
      effectiveRiskClasses: ['write'],
      unknownOperation: false,
      evaluationPoint: 'surface',
      principal: { kind: 'connection-username', id: 'DEVELOPER' },
    });
  });

  it('fails closed when a lifecycle carveout allowance cannot be audited', () => {
    const result = writeSafetyInterceptionWithRuntimeContext(
      'sap_disconnect',
      {},
      STRICT_POLICY,
      { sink: failingSink() },
    );

    expect(resultText(result)).toContain('WRITE_SAFETY_AUDIT_FAILED');
    expect(resultText(result)).not.toContain('private filesystem detail');
  });

  it('does not audit an ordinary successful read', async () => {
    const events: WriteSafetyAuditEvent[] = [];
    const { server, handlers } = captureServer();
    const guarded = writeSafetyServer(server, STRICT_POLICY, {
      sink: memorySink(events),
    });
    guarded.tool('get_source', {}, async () => ({
      content: [{ type: 'text', text: '{}' }],
    }));

    const result = await handlers.get('get_source')?.(
      { objectType: 'CLAS', objectName: 'ZCL_AUDIT_TEST' },
      { sessionId: 'session-1' },
    );

    expect(result).not.toMatchObject({ isError: true });
    expect(events).toEqual([]);
  });

  it('audits a sparse catalogued read allowed through shared unknown-operation evaluation', async () => {
    const events: WriteSafetyAuditEvent[] = [];
    const { server, handlers } = captureServer();
    const guarded = writeSafetyServer(server, STRICT_POLICY, {
      sink: memorySink(events),
    });
    guarded.tool('pretty_print', {}, async () => ({
      content: [{ type: 'text', text: '{}' }],
    }));

    const result = await handlers.get('pretty_print')?.(
      { objectType: 'CLAS', objectName: 'ZCL_AUDIT_TEST' },
      { sessionId: 'session-1' },
    );

    expect(result).not.toMatchObject({ isError: true });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      surface: 'mcp',
      operation: 'pretty_print',
      decision: 'allow',
      reasonCode: 'WRITE_SAFETY_ALLOWED_UNKNOWN_READ_SHAPED',
      unknownOperation: true,
      evaluationPoint: 'surface',
    });
  });

  it('fails closed with a bounded result when an allowed mutation cannot be audited', async () => {
    const { server, handlers } = captureServer();
    const guarded = writeSafetyServer(server, WRITE_OPT_IN, {
      sink: failingSink(),
    });
    let handlerCalls = 0;
    guarded.tool('update_source', {}, async () => {
      handlerCalls++;
      return { content: [{ type: 'text', text: '{}' }] };
    });

    const result = (await handlers.get('update_source')?.(updateSourceArgs(), {
      sessionId: 'session-1',
    })) as { isError?: boolean };

    expect(result.isError).toBe(true);
    expect(handlerCalls).toBe(0);
    expect(resultText(result)).toContain('WRITE_SAFETY_AUDIT_FAILED');
    expect(resultText(result)).not.toContain('private filesystem detail');
    expect(resultText(result)).not.toContain('secret-password');
  });

  it('keeps a deny authoritative when the deny audit write fails', async () => {
    const { server, handlers } = captureServer();
    const guarded = writeSafetyServer(server, STRICT_POLICY, {
      sink: failingSink(),
    });
    let handlerCalls = 0;
    guarded.tool('update_source', {}, async () => {
      handlerCalls++;
      return { content: [{ type: 'text', text: '{}' }] };
    });

    const result = (await handlers.get('update_source')?.(updateSourceArgs(), {
      sessionId: 'session-1',
    })) as { isError?: boolean };

    expect(result.isError).toBe(true);
    expect(handlerCalls).toBe(0);
    expect(resultText(result)).toContain('WRITE_SAFETY_READ_ONLY_MODE');
    expect(resultText(result)).not.toContain('WRITE_SAFETY_AUDIT_FAILED');
  });

  it('omits a per-tool username when HTTP session resolution would ignore it', async () => {
    const events: WriteSafetyAuditEvent[] = [];
    const { server, handlers } = captureServer();
    const guarded = writeSafetyServer(server, WRITE_OPT_IN, {
      sink: memorySink(events),
    });
    guarded.tool('update_source', {}, async () => ({
      content: [{ type: 'text', text: '{}' }],
    }));

    await handlers.get('update_source')?.(updateSourceArgs(), {
      sessionId: 'session-1',
    });

    expect(events).toHaveLength(1);
    expect(events[0]?.principal).toBeUndefined();
  });

  it('uses trusted transport identity instead of connection username when available', async () => {
    const events: WriteSafetyAuditEvent[] = [];
    const { server, handlers } = captureServer();
    const guarded = writeSafetyServer(server, WRITE_OPT_IN, {
      sink: memorySink(events),
      requestIdentity: () => ({
        principal: 'engineer@example.invalid',
        agentId: 'agent-1',
      }),
    });
    guarded.tool('update_source', {}, async () => ({
      content: [{ type: 'text', text: '{}' }],
    }));

    await handlers.get('update_source')?.(updateSourceArgs(), {
      sessionId: 'session-1',
    });

    expect(events[0]?.principal).toEqual({
      kind: 'trusted-transport',
      id: 'engineer@example.invalid',
      agentId: 'agent-1',
    });
  });
});

describe('MCP destination write-safety audit composition', () => {
  it('correlates surface and effective pre-dispatch events with trusted identity', async () => {
    const events: WriteSafetyAuditEvent[] = [];
    const { server, handlers } = captureServer();
    const scoped = destinationModeServer(server, {
      requestAccess: () => ({
        classes: ['write'],
        destinationKeys: ['dev'],
      }),
      beforeExecution: ({ name, toolArguments, extra }) =>
        writeSafetyInterceptionWithRuntimeContext(
          name,
          toolArguments,
          WRITE_OPT_IN,
          {
            sink: memorySink(events),
            requestIdentity: () => ({ principal: 'engineer@example.invalid' }),
          },
          extra,
        ),
    });

    scoped.tool('update_source', {}, async () => {
      writeSafetyEffectiveTransportRequestInterceptor({
        method: 'PUT',
        url: 'https://sap.example.invalid/sap/bc/adt/oo/classes/zcl_audit_test/source/main?lockHandle=LOCK&corrNr=DEVK900001',
        headers: {},
      });
      return { content: [{ type: 'text', text: '{}' }] };
    });

    const result = await handlers.get('update_source')?.(
      { ...updateSourceArgs(), destination: 'dev' },
      { sessionId: 'session-1' },
    );

    expect(result).not.toMatchObject({ isError: true });
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      evaluationPoint: 'surface',
      transportRequest: 'DEVK900002',
      principal: { kind: 'trusted-transport', id: 'engineer@example.invalid' },
    });
    expect(events[1]).toMatchObject({
      evaluationPoint: 'effective-transport',
      transportRequest: 'DEVK900001',
      principal: { kind: 'trusted-transport', id: 'engineer@example.invalid' },
    });
    expect(events[0]?.correlationId).toBe(events[1]?.correlationId);
  });
});

describe('MCP audit server configuration', () => {
  it('fails fast for an explicitly empty server audit path', () => {
    expect(() => createMcpServer({ writeSafetyAuditLogPath: '' })).toThrowError(
      WriteSafetyAuditConfigError,
    );
  });

  it('fails fast for a relative server audit path', () => {
    expect(() =>
      createMcpServer({ writeSafetyAuditLogPath: 'tmp/audit.jsonl' }),
    ).toThrowError(WriteSafetyAuditConfigError);
  });

  it('treats null as a resolved disabled audit state instead of re-reading env', () => {
    vi.stubEnv(WRITE_SAFETY_AUDIT_LOG_ENV, 'relative/audit.jsonl');
    try {
      expect(() =>
        createMcpServer({ writeSafetyAuditLogPath: null }),
      ).not.toThrow();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('exposes the bounded audit error type for fail-closed surfaces', () => {
    expect(new WriteSafetyAuditError().message).not.toContain('audit.jsonl');
  });
});
