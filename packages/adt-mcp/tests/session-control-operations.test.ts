import { describe, expect, it } from 'vitest';
import type { AdtClient } from '@abapify/adt-client';
import { createSessionRegistry } from '../src/lib/session/registry';
import type { ToolContext } from '../src/lib/types';
import {
  executeSessionConnect,
  type SessionConnectArgs,
} from '../src/lib/tools/session-control-operations';

function textPayload(result: unknown): string {
  const typed = result as { content?: Array<{ text?: string }> };
  return typed.content?.[0]?.text ?? '';
}

function jsonPayload(result: unknown): Record<string, unknown> {
  return JSON.parse(textPayload(result)) as Record<string, unknown>;
}

function discoveryClient(getDiscovery: () => Promise<unknown>): AdtClient {
  return {
    adt: {
      discovery: {
        getDiscovery,
      },
    },
  } as unknown as AdtClient;
}

async function flushAsyncStarts(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve));
}

describe('session-control operations', () => {
  it('does not overwrite an active session when concurrent connects race after discovery verification', async () => {
    const registry = createSessionRegistry({ ttlMs: 0 });
    const discoveryResolvers: Array<(value: unknown) => void> = [];
    const ctx: ToolContext = {
      registry,
      getClient: () =>
        discoveryClient(
          () =>
            new Promise((resolve) => {
              discoveryResolvers.push(resolve);
            }),
        ),
    };
    const args: SessionConnectArgs = {
      baseUrl: 'https://sap.example.invalid',
      username: 'DEVELOPER',
      password: 'secret',
    };

    try {
      const firstPromise = executeSessionConnect(ctx, args, {
        sessionId: 'mcp-session',
      });
      const secondPromise = executeSessionConnect(ctx, args, {
        sessionId: 'mcp-session',
      });
      await flushAsyncStarts();
      expect(discoveryResolvers).toHaveLength(2);

      discoveryResolvers[0]?.({ discovery: true });
      const first = await firstPromise;
      discoveryResolvers[1]?.({ discovery: true });
      const second = await secondPromise;

      expect(jsonPayload(first)).toMatchObject({ ok: true });
      expect(jsonPayload(second)).toMatchObject({
        ok: true,
        alreadyConnected: true,
      });
      expect(registry.list()).toHaveLength(1);
    } finally {
      await registry.shutdown();
    }
  });

  it('rejects cross-target rebinding while preserving exact same-target idempotency', async () => {
    const registry = createSessionRegistry({ ttlMs: 0 });
    const ctx: ToolContext = {
      registry,
      getClient: () => discoveryClient(async () => ({ discovery: true })),
      resolveSystem: (systemId) =>
        systemId === 'MOCK'
          ? {
              baseUrl: 'https://mock.example.invalid',
              username: 'DEVELOPER',
              password: 'secret',
            }
          : undefined,
    };

    try {
      const explicitArgs = {
        baseUrl: 'https://sap.example.invalid',
        username: 'DEVELOPER',
        password: 'secret',
      };
      const first = await executeSessionConnect(ctx, explicitArgs, {
        sessionId: 'mcp-session',
      });
      expect(jsonPayload(first)).toMatchObject({ ok: true });

      const sameTarget = await executeSessionConnect(ctx, explicitArgs, {
        sessionId: 'mcp-session',
      });
      expect(jsonPayload(sameTarget)).toMatchObject({
        ok: true,
        alreadyConnected: true,
      });

      const systemTarget = await executeSessionConnect(
        ctx,
        { systemId: 'MOCK' },
        { sessionId: 'mcp-session' },
      );
      expect(textPayload(systemTarget)).toContain(
        'already bound to a different SAP target',
      );

      await registry.delete('mcp-session');
      const systemConnect = await executeSessionConnect(
        ctx,
        { systemId: 'MOCK' },
        { sessionId: 'mcp-session' },
      );
      expect(jsonPayload(systemConnect)).toMatchObject({
        ok: true,
        systemId: 'MOCK',
      });

      const explicitTarget = await executeSessionConnect(ctx, explicitArgs, {
        sessionId: 'mcp-session',
      });
      expect(textPayload(explicitTarget)).toContain(
        'already bound to a different SAP target',
      );
    } finally {
      await registry.shutdown();
    }
  });
});
