/**
 * Layer-2 per-user MCP tool-call quota tests. Evidence here is unit,
 * in-memory MCP composition, mock destination infrastructure, and loopback
 * HTTP only; no live SAP or BTP system is involved.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { afterEach, describe, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createMcpServer } from '../src/lib/server.js';
import {
  createHttpMcpHandler,
  DEFAULT_MCP_USER_RATE_LIMIT_PER_MINUTE,
  MCP_USER_RATE_LIMIT_PER_MINUTE_CEILING,
  resolveMcpUserRateLimitPerMinute,
} from '../src/lib/http/server.js';
import {
  canonicalMcpUserRateLimitIdentity,
  createMcpUserRateLimitAdmission,
  encodeMcpUserRateLimitIdentity,
  mcpUserRateLimitBucketKey,
} from '../src/lib/http/user-rate-limit.js';
import { FixedWindowRateLimiter } from '../src/lib/http/rate-limit.js';
import type { TrustedMcpInvocationClaims } from '../src/lib/http/invocation.js';
import type { McpToolCallAdmissionInput } from '../src/lib/tools/tool-admission';
import { createSessionRegistry } from '../src/lib/session/registry.js';
import { createDestinationContextRegistry } from '../src/lib/session/destination-registry.js';
import { registerTools } from '../src/lib/tools/index.js';
import type { ToolContext } from '../src/lib/types.js';
import {
  createTlsTransport,
  startTestServer,
  tlsFetch,
} from './_tls-fixtures.js';

const noopLog = () => undefined;

function admissionInput(
  toolArguments: Record<string, unknown> = {},
): McpToolCallAdmissionInput {
  return { name: 'probe', toolArguments, extra: {} };
}

type ToolResultLike = {
  isError?: boolean;
  content?: Array<{ type: string; text: string }>;
};

function resultText(result: ToolResultLike): string {
  return result.content?.[0]?.text ?? '';
}

function resultJson(result: ToolResultLike): Record<string, unknown> {
  return JSON.parse(resultText(result)) as Record<string, unknown>;
}

function rateLimitPayload(result: ToolResultLike): Record<string, unknown> {
  const payload = resultJson(result);
  assert.equal(result.isError, true);
  assert.deepEqual(Object.keys(payload).sort(), [
    'error',
    'limitPerMinute',
    'message',
    'retryAfterSeconds',
  ]);
  assert.equal(payload.error, 'rate_limited');
  assert.equal(typeof payload.retryAfterSeconds, 'number');
  assert.equal(typeof payload.limitPerMinute, 'number');
  assert.equal(typeof payload.message, 'string');
  return payload;
}

describe('MCP user rate-limit configuration', () => {
  it('defaults to disabled and resolves the exact precedence chain', () => {
    assert.equal(resolveMcpUserRateLimitPerMinute(), 0);
    assert.equal(DEFAULT_MCP_USER_RATE_LIMIT_PER_MINUTE, 0);
    assert.equal(resolveMcpUserRateLimitPerMinute({ envValue: '10' }), 10);
    assert.equal(
      resolveMcpUserRateLimitPerMinute({ cliValue: '20', envValue: '10' }),
      20,
    );
    assert.equal(
      resolveMcpUserRateLimitPerMinute({
        serverOption: 30,
        cliValue: '20',
        envValue: '10',
      }),
      30,
    );
    assert.equal(
      resolveMcpUserRateLimitPerMinute({
        serverOption: 0,
        cliValue: '20',
        envValue: '10',
      }),
      0,
      'explicit embedded zero beats CLI and environment',
    );
    assert.equal(
      resolveMcpUserRateLimitPerMinute({
        serverOption: MCP_USER_RATE_LIMIT_PER_MINUTE_CEILING,
      }),
      MCP_USER_RATE_LIMIT_PER_MINUTE_CEILING,
    );
  });

  it('fails closed for malformed, negative, unsafe, and over-ceiling values', () => {
    for (const value of ['', 'abc', '1.5', '1e3', '-1', ' 100', '+5']) {
      assert.throws(
        () => resolveMcpUserRateLimitPerMinute({ envValue: value }),
        /Invalid MCP user rate limit/u,
        `env value ${JSON.stringify(value)}`,
      );
    }
    for (const value of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.throws(
        () => resolveMcpUserRateLimitPerMinute({ serverOption: value }),
        /Invalid MCP user rate limit/u,
        `server option ${String(value)}`,
      );
    }
    assert.throws(
      () =>
        resolveMcpUserRateLimitPerMinute({
          envValue: String(MCP_USER_RATE_LIMIT_PER_MINUTE_CEILING + 1),
        }),
      /Invalid MCP user rate limit/u,
    );
  });

  it('fails HTTP handler startup for an invalid effective environment value', () => {
    const previous = process.env.MCP_USER_RATE_LIMIT_PER_MINUTE;
    process.env.MCP_USER_RATE_LIMIT_PER_MINUTE = 'nope';
    try {
      assert.throws(
        () =>
          createHttpMcpHandler({
            host: '127.0.0.1',
            registry: createSessionRegistry({ ttlMs: 0 }),
            multiSystem: { systems: {}, resolve: () => undefined },
            log: noopLog,
          }),
        /Invalid MCP user rate limit/u,
      );
    } finally {
      if (previous === undefined) {
        delete process.env.MCP_USER_RATE_LIMIT_PER_MINUTE;
      } else {
        process.env.MCP_USER_RATE_LIMIT_PER_MINUTE = previous;
      }
    }
  });
});

describe('MCP user quota identity keying', () => {
  const invocation = {
    principal: 'invoked-user',
  } as TrustedMcpInvocationClaims;

  it('uses auth-mode-qualified canonical JSON tuples with anonymous fallback', () => {
    assert.deepEqual(
      canonicalMcpUserRateLimitIdentity({
        authMode: 'proxy',
        userHint: { user: 'alice' },
      }),
      ['proxy-user', 'alice'],
    );
    assert.deepEqual(
      canonicalMcpUserRateLimitIdentity({
        authMode: 'oauth',
        userHint: { user: 'alice' },
      }),
      ['oauth-user', 'alice'],
    );
    assert.deepEqual(
      canonicalMcpUserRateLimitIdentity({ authMode: 'invocation', invocation }),
      ['invocation-principal', 'invoked-user'],
    );
    assert.deepEqual(
      canonicalMcpUserRateLimitIdentity({
        authMode: 'bearer',
        userHint: { user: 'alice' },
      }),
      ['anonymous'],
      'bearer is unsupported identity even if a hint object appears',
    );
    assert.deepEqual(canonicalMcpUserRateLimitIdentity({ authMode: 'none' }), [
      'anonymous',
    ]);
    assert.deepEqual(
      canonicalMcpUserRateLimitIdentity({
        authMode: 'proxy',
        userHint: { user: 'alice ' },
      }),
      ['proxy-user', 'alice '],
      'exact authenticated identity is preserved rather than canonicalized into another user bucket',
    );
    assert.notEqual(
      mcpUserRateLimitBucketKey({
        authMode: 'proxy',
        userHint: { user: 'alice' },
      }),
      mcpUserRateLimitBucketKey({
        authMode: 'proxy',
        userHint: { user: 'alice ' },
      }),
    );
    assert.notEqual(
      mcpUserRateLimitBucketKey({
        authMode: 'proxy',
        userHint: { user: 'alice' },
      }),
      mcpUserRateLimitBucketKey({
        authMode: 'proxy',
        userHint: { user: 'Alice' },
      }),
      'letter case is exact authenticated identity evidence, not normalized away',
    );
  });

  it('uses collision-resistant JSON tuple encoding and fixed-length digest keys', () => {
    const tricky = 'a","oauth-user","b';
    const proxyEncoding = encodeMcpUserRateLimitIdentity({
      authMode: 'proxy',
      userHint: { user: tricky },
    });
    assert.equal(proxyEncoding, JSON.stringify(['proxy-user', tricky]));
    assert.deepEqual(JSON.parse(proxyEncoding), ['proxy-user', tricky]);
    assert.notEqual(
      encodeMcpUserRateLimitIdentity({
        authMode: 'proxy',
        userHint: { user: 'alice' },
      }),
      encodeMcpUserRateLimitIdentity({
        authMode: 'oauth',
        userHint: { user: 'alice' },
      }),
      'same user string in different auth-source kinds remains distinct',
    );

    const rawPrincipal = 'alice.pii@example.com';
    const key = mcpUserRateLimitBucketKey({
      authMode: 'proxy',
      userHint: { user: rawPrincipal },
    });
    assert.match(key, /^[0-9a-f]{64}$/u);
    assert.equal(key.includes(rawPrincipal), false);
    assert.notEqual(
      key,
      mcpUserRateLimitBucketKey({
        authMode: 'proxy',
        userHint: { user: 'bob@example.com' },
      }),
    );
  });

  it('stores only digest keys in the bounded limiter map', () => {
    const rawPrincipal = 'alice.pii@example.com';
    const bucketKey = mcpUserRateLimitBucketKey({
      authMode: 'proxy',
      userHint: { user: rawPrincipal },
    });
    const limiter = new FixedWindowRateLimiter({ limitPerMinute: 1 });
    const admission = createMcpUserRateLimitAdmission({ limiter, bucketKey });
    assert.equal(admission(admissionInput()), undefined);
    const keys = [
      ...(
        limiter as unknown as { entries: Map<string, unknown> }
      ).entries.keys(),
    ];
    assert.deepEqual(keys, [bucketKey]);
    assert.equal(keys[0]?.includes(rawPrincipal), false);
    assert.equal(keys[0]?.length, 64);
  });
});

describe('MCP user quota admission semantics', () => {
  it('keeps independent buckets, returns exact tool-error JSON, and rolls over with an injected clock', async () => {
    let nowMs = 30_000;
    const limiter = new FixedWindowRateLimiter({
      limitPerMinute: 1,
      now: () => nowMs,
    });
    const alice = createMcpUserRateLimitAdmission({
      limiter,
      bucketKey: 'a'.repeat(64),
    });
    const bob = createMcpUserRateLimitAdmission({
      limiter,
      bucketKey: 'b'.repeat(64),
    });
    const marker = 'secret-tool-argument-marker';

    assert.equal(await alice(admissionInput({ marker })), undefined);
    const denied = (await alice(admissionInput({ marker }))) as ToolResultLike;
    const payload = rateLimitPayload(denied);
    assert.equal(payload.retryAfterSeconds, 30);
    assert.equal(payload.limitPerMinute, 1);
    const serialized = resultText(denied);
    assert.equal(serialized.includes(marker), false);
    assert.equal(serialized.includes('a'.repeat(64)), false);

    assert.equal(await bob(admissionInput()), undefined, 'bob is independent');
    nowMs = 60_000;
    assert.equal(await alice(admissionInput()), undefined, 'window rollover');
  });

  it('does not evict or reset an established user bucket under same-window key churn', () => {
    const limiter = new FixedWindowRateLimiter({
      limitPerMinute: 1,
      maxKeys: 4,
    });
    const victim = createMcpUserRateLimitAdmission({
      limiter,
      bucketKey: 'v'.repeat(64),
    });
    assert.equal(victim(admissionInput()), undefined);
    for (const key of ['1', '2', '3', '4']) {
      const admission = createMcpUserRateLimitAdmission({
        limiter,
        bucketKey: key.repeat(64),
      });
      admission(admissionInput());
    }
    const secondVictim = victim(admissionInput()) as ToolResultLike;
    rateLimitPayload(secondVictim);
  });
});

async function connectInMemory(server: McpServer): Promise<{
  client: Client;
  close: () => Promise<void>;
}> {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'user-quota-test', version: '0.0.1' });
  await client.connect(clientTransport);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

const writeArgs = {
  objectName: 'ZCL_USER_QUOTA_TEST',
  objectType: 'CLAS',
  sourceCode: 'CLASS zcl_user_quota_test DEFINITION.\nENDCLASS.\n',
  transport: 'DEVK900001',
};

describe('MCP user quota enforcement ordering (mock/in-memory evidence)', () => {
  it('runs before write-safety audit/evaluation, counts downstream write denial, and prevents client creation', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'adt-mcp-user-quota-'));
    const auditPath = path.join(dir, 'write-safety.jsonl');
    let clientFactoryCalls = 0;
    try {
      const limiter = new FixedWindowRateLimiter({ limitPerMinute: 1 });
      const bucketKey = 'c'.repeat(64);
      const admission = createMcpUserRateLimitAdmission({
        limiter,
        bucketKey,
      });
      const server = createMcpServer({
        toolSurface: 'full',
        writeSafetyPolicy: {},
        writeSafetyAuditLogPath: auditPath,
        toolCallAdmission: admission,
        clientFactory: () => {
          clientFactoryCalls += 1;
          throw new Error('client factory must not run in this test');
        },
      });
      const { client, close } = await connectInMemory(server);
      try {
        const first = (await client.callTool({
          name: 'update_source',
          arguments: writeArgs,
        })) as ToolResultLike;
        assert.equal(first.isError, true);
        assert.notEqual(resultJson(first).error, 'rate_limited');
        assert.equal(
          existsSync(auditPath),
          true,
          'the first downstream write-safety denial is audited',
        );
        const auditAfterFirst = readFileSync(auditPath, 'utf8')
          .trim()
          .split('\n').length;

        const second = (await client.callTool({
          name: 'update_source',
          arguments: writeArgs,
        })) as ToolResultLike;
        rateLimitPayload(second);
        assert.equal(
          readFileSync(auditPath, 'utf8').trim().split('\n').length,
          auditAfterFirst,
          'quota denial must not run write-safety audit/evaluation',
        );
        assert.equal(clientFactoryCalls, 0);
      } finally {
        await close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('runs before destination scope access resolution, leases, and handler I/O', async () => {
    const stats = { leases: 0, contexts: 0, access: 0 };
    const destinations = createDestinationContextRegistry({
      leaseProvider: {
        async acquire({ destination }) {
          stats.leases += 1;
          return {
            destination,
            expiresAt: Date.now() + 60_000,
            version: 1,
            material: {},
            release: async () => undefined,
          };
        },
      },
      contextFactory: {
        async create() {
          stats.contexts += 1;
          return { client: {} as never, close: async () => undefined };
        },
      },
      ttlMs: 0,
    });
    const limiter = new FixedWindowRateLimiter({ limitPerMinute: 1 });
    const bucketKey = 'd'.repeat(64);
    const admission = createMcpUserRateLimitAdmission({
      limiter,
      bucketKey,
    });
    // Exhaust the session bucket before dispatch. The first synthetic unit is
    // test setup evidence only; no SAP/network behavior is involved.
    assert.equal(admission(admissionInput()), undefined);

    const server = createMcpServer({
      toolSurface: 'full',
      destinationRegistry: destinations,
      requestAccess: () => {
        stats.access += 1;
        return { classes: ['read'], destinationKeys: ['dev'] };
      },
      toolCallAdmission: admission,
    });
    const { client, close } = await connectInMemory(server);
    try {
      const result = (await client.callTool({
        name: 'system_info',
        arguments: { destination: 'dev' },
      })) as ToolResultLike;
      rateLimitPayload(result);
      assert.equal(stats.access, 0, 'scope access was not resolved');
      assert.equal(stats.leases, 0, 'destination lease was not acquired');
      assert.equal(stats.contexts, 0, 'destination context was not created');
    } finally {
      await close();
      await destinations.shutdown();
    }
  });

  it('does not add quota behavior to stdio-like createMcpServer or direct registerTools composition', async () => {
    async function assertWriteSafetyRemainsUnchanged(
      server: McpServer,
    ): Promise<void> {
      const { client, close } = await connectInMemory(server);
      try {
        for (let i = 0; i < 2; i++) {
          const result = (await client.callTool({
            name: 'update_source',
            arguments: writeArgs,
          })) as ToolResultLike;
          assert.equal(result.isError, true);
          assert.notEqual(
            resultJson(result).error,
            'rate_limited',
            'repeated calls remain ordinary write-safety denials',
          );
        }
      } finally {
        await close();
      }
    }

    await assertWriteSafetyRemainsUnchanged(
      createMcpServer({ toolSurface: 'full', writeSafetyPolicy: {} }),
    );

    const directServer = new McpServer(
      { name: 'direct-user-quota-test', version: '0.0.1' },
      { capabilities: { tools: {} } },
    );
    const ctx: ToolContext = {
      getClient: () => {
        throw new Error('direct registration must not create a client');
      },
    };
    registerTools(directServer, ctx, {}, 'full');
    await assertWriteSafetyRemainsUnchanged(directServer);
  });
});

describe('MCP user quota Streamable HTTP integration (loopback/mock evidence)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  type ClientHarness = {
    client: Client;
    transport: ReturnType<typeof createTlsTransport>;
    toolCallStatuses: number[];
  };

  async function connectHttpUser(input: {
    url: string;
    user?: string;
    dynamicUser?: () => string;
  }): Promise<ClientHarness> {
    const toolCallStatuses: number[] = [];
    const recordingFetch = async (
      url: string | URL,
      init: RequestInit = {},
    ): Promise<Response> => {
      const headers = new Headers(init.headers);
      if (input.dynamicUser)
        headers.set('x-forwarded-user', input.dynamicUser());
      const response = await tlsFetch(url, { ...init, headers });
      if (typeof init.body === 'string' && init.body.includes('"tools/call"')) {
        toolCallStatuses.push(response.status);
      }
      return response;
    };
    const transport = createTlsTransport(input.url, {
      fetch: recordingFetch,
      ...(input.user
        ? { requestInit: { headers: { 'X-Forwarded-User': input.user } } }
        : {}),
    });
    const client = new Client({
      name: 'user-quota-http-test',
      version: '0.0.1',
    });
    try {
      await client.connect(transport);
    } catch (error) {
      await transport.close().catch(() => undefined);
      throw error;
    }
    return { client, transport, toolCallStatuses };
  }

  async function disconnectOnce(client: Client): Promise<ToolResultLike> {
    return (await client.callTool({
      name: 'sap_disconnect',
      arguments: {},
    })) as ToolResultLike;
  }

  it('gives distinct proxy users independent buckets and returns MCP tool errors rather than HTTP 429', async () => {
    vi.spyOn(performance, 'now').mockImplementation(() => 60_000);
    let currentUser = 'alice';
    const server = await startTestServer({
      trustForwardedAuth: true,
      mcpUserRateLimitPerMinute: 1,
    });
    const aliceHarness = await connectHttpUser({
      url: server.url,
      dynamicUser: () => currentUser,
    });
    const bobHarness = await connectHttpUser({
      url: server.url,
      user: 'bob',
    });
    try {
      // initialize and tools/list do not consume the tool-call allowance.
      await aliceHarness.client.listTools();
      // Ordinary proxy mode has no cross-principal session binding; switching
      // later credentials must still use the initialization-time alice key.
      currentUser = 'bob';
      const first = await disconnectOnce(aliceHarness.client);
      assert.equal(first.isError, undefined, resultText(first));
      const second = await disconnectOnce(aliceHarness.client);
      const payload = rateLimitPayload(second);
      assert.equal(payload.retryAfterSeconds, 60);
      assert.equal(payload.limitPerMinute, 1);
      assert.equal(resultText(second).includes('alice'), false);
      assert.equal(resultText(second).includes('bob'), false);
      assert.deepEqual(
        aliceHarness.toolCallStatuses,
        [200, 200],
        'both tool calls complete as MCP HTTP exchanges, not HTTP 429',
      );

      const secondAliceHarness = await connectHttpUser({
        url: server.url,
        user: 'alice',
      });
      try {
        const sharedAlice = await disconnectOnce(secondAliceHarness.client);
        rateLimitPayload(sharedAlice);
      } finally {
        await secondAliceHarness.transport.close();
      }

      const bobFirst = await disconnectOnce(bobHarness.client);
      assert.equal(
        bobFirst.isError,
        undefined,
        'bob has an independent accepted-user bucket',
      );
    } finally {
      await aliceHarness.transport.close();
      await bobHarness.transport.close();
      await server.close();
    }
  });

  it('shares one explicit anonymous bucket for accepted identity-less sessions', async () => {
    vi.spyOn(performance, 'now').mockImplementation(() => 60_000);
    const server = await startTestServer({
      authMode: 'none',
      mcpUserRateLimitPerMinute: 1,
    });
    const firstHarness = await connectHttpUser({ url: server.url });
    const secondHarness = await connectHttpUser({ url: server.url });
    try {
      const first = await disconnectOnce(firstHarness.client);
      assert.equal(first.isError, undefined, resultText(first));
      const anonymousSecond = await disconnectOnce(secondHarness.client);
      rateLimitPayload(anonymousSecond);
      assert.deepEqual(
        secondHarness.toolCallStatuses,
        [200],
        'anonymous quota denial remains an MCP tool result',
      );
    } finally {
      await firstHarness.transport.close();
      await secondHarness.transport.close();
      await server.close();
    }
  });

  it('keeps quota state independent for multiple embedded HTTP handlers in one process', async () => {
    vi.spyOn(performance, 'now').mockImplementation(() => 60_000);
    const closers: Array<() => Promise<void>> = [];
    try {
      const firstServer = await startTestServer({
        trustForwardedAuth: true,
        mcpUserRateLimitPerMinute: 1,
      });
      closers.push(() => firstServer.close());
      const secondServer = await startTestServer({
        trustForwardedAuth: true,
        mcpUserRateLimitPerMinute: 1,
      });
      closers.push(() => secondServer.close());
      const firstHarness = await connectHttpUser({
        url: firstServer.url,
        user: 'alice',
      });
      closers.push(() => firstHarness.transport.close());
      const secondHarness = await connectHttpUser({
        url: secondServer.url,
        user: 'alice',
      });
      closers.push(() => secondHarness.transport.close());

      const first = await disconnectOnce(firstHarness.client);
      assert.equal(first.isError, undefined, resultText(first));
      rateLimitPayload(await disconnectOnce(firstHarness.client));

      const independentHandler = await disconnectOnce(secondHarness.client);
      assert.equal(
        independentHandler.isError,
        undefined,
        'a second embedded handler owns an independent in-memory allowance',
      );
    } finally {
      for (const close of closers.reverse()) {
        await close().catch(() => undefined);
      }
    }
  });

  it('keeps explicit embedded zero disabled even when the environment enables a quota', async () => {
    const previous = process.env.MCP_USER_RATE_LIMIT_PER_MINUTE;
    process.env.MCP_USER_RATE_LIMIT_PER_MINUTE = '1';
    let server: Awaited<ReturnType<typeof startTestServer>> | undefined;
    try {
      server = await startTestServer({
        authMode: 'none',
        mcpUserRateLimitPerMinute: 0,
      });
    } finally {
      if (previous === undefined) {
        delete process.env.MCP_USER_RATE_LIMIT_PER_MINUTE;
      } else {
        process.env.MCP_USER_RATE_LIMIT_PER_MINUTE = previous;
      }
    }
    const harness = await connectHttpUser({ url: server.url });
    try {
      for (let i = 0; i < 3; i++) {
        const result = await disconnectOnce(harness.client);
        assert.equal(
          resultJson(result).error,
          undefined,
          `disabled quota call ${i + 1} remains unchanged`,
        );
      }
    } finally {
      await harness.transport.close();
      await server.close();
    }
  });
});
