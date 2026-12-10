/**
 * Layer-3 SAP-bound concurrency tests. Evidence is strict parsing,
 * in-memory MCP composition, loopback HTTP composition, controlled deferred
 * fetch, and spies only; no live SAP or BTP system is involved.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, describe, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { SapRequestSemaphore } from '@abapify/adt-client';
import { createMcpServer } from '../src/lib/server';
import {
  createHttpMcpHandler,
  type RunningHttpServer,
} from '../src/lib/http/server';
import {
  DEFAULT_SAP_MAX_CONCURRENT_REQUESTS,
  SAP_MAX_CONCURRENT_REQUESTS_CEILING,
  resolveSapMaxConcurrentRequests,
} from '../src/lib/sap-concurrency';
import { createSessionRegistry } from '../src/lib/session/registry';
import { createTlsTransport, startTestServer } from './_tls-fixtures.js';

function deferred<T = void>(): {
  promise: Promise<T>;
  resolve: (value?: T | PromiseLike<T>) => void;
  reject: (error: unknown) => void;
} {
  let resolve!: (value?: T | PromiseLike<T>) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function textResponse(text = 'ok'): Response {
  return new Response(text, { headers: { 'content-type': 'text/plain' } });
}

function setSapConcurrencyEnv(value: string | undefined): () => void {
  const previous = process.env.MCP_SAP_MAX_CONCURRENT_REQUESTS;
  if (value === undefined) {
    delete process.env.MCP_SAP_MAX_CONCURRENT_REQUESTS;
  } else {
    process.env.MCP_SAP_MAX_CONCURRENT_REQUESTS = value;
  }
  return () => {
    if (previous === undefined) {
      delete process.env.MCP_SAP_MAX_CONCURRENT_REQUESTS;
    } else {
      process.env.MCP_SAP_MAX_CONCURRENT_REQUESTS = previous;
    }
  };
}

function withSapConcurrencyEnv<T>(value: string | undefined, run: () => T): T {
  const restore = setSapConcurrencyEnv(value);
  try {
    return run();
  } finally {
    restore();
  }
}

async function withSapConcurrencyEnvAsync<T>(
  value: string | undefined,
  run: () => Promise<T>,
): Promise<T> {
  const restore = setSapConcurrencyEnv(value);
  try {
    return await run();
  } finally {
    restore();
  }
}

async function connectInMemory(server: McpServer): Promise<{
  client: Client;
  close: () => Promise<void>;
}> {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'sap-concurrency-test', version: '0.0.1' });
  await client.connect(clientTransport);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

const connectionArgs = {
  baseUrl: 'https://sap-concurrency.example.test',
  username: 'test',
  password: 'test',
  client: '100',
};

function objectReadArgs(objectName: string): Record<string, unknown> {
  return {
    ...connectionArgs,
    objectName,
    objectType: 'CLAS',
  };
}

function installControlledSapFetch(): {
  fetchMock: ReturnType<typeof vi.fn>;
  firstResponse: ReturnType<typeof deferred<Response>>;
  firstStarted: ReturnType<typeof deferred>;
  secondStarted: ReturnType<typeof deferred>;
} {
  const firstResponse = deferred<Response>();
  const firstStarted = deferred();
  const secondStarted = deferred();
  let sapCalls = 0;
  const fetchMock = vi.fn().mockImplementation((input) => {
    const url = String(input);
    if (!url.startsWith(connectionArgs.baseUrl)) {
      return Promise.reject(new Error(`unexpected fetch ${url}`));
    }
    sapCalls += 1;
    if (sapCalls === 1) {
      firstStarted.resolve();
      return firstResponse.promise;
    }
    secondStarted.resolve();
    return Promise.resolve(textResponse('ok'));
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, firstResponse, firstStarted, secondStarted };
}

function spyOnSemaphoreAcquire(): {
  instances: Set<SapRequestSemaphore>;
  secondAcquire: ReturnType<typeof deferred>;
  restore: () => void;
} {
  const instances = new Set<SapRequestSemaphore>();
  const secondAcquire = deferred();
  let calls = 0;
  const original = SapRequestSemaphore.prototype.acquire;
  const spy = vi
    .spyOn(SapRequestSemaphore.prototype, 'acquire')
    .mockImplementation(function acquireSpy(
      this: SapRequestSemaphore,
      signal?: AbortSignal,
    ) {
      instances.add(this);
      calls += 1;
      if (calls === 2) secondAcquire.resolve();
      return original.call(this, signal);
    });
  return { instances, secondAcquire, restore: () => spy.mockRestore() };
}

describe('SAP concurrency configuration', () => {
  it('defaults to 10 and resolves exact precedence', () => {
    assert.equal(resolveSapMaxConcurrentRequests(), 10);
    assert.equal(DEFAULT_SAP_MAX_CONCURRENT_REQUESTS, 10);
    assert.equal(resolveSapMaxConcurrentRequests({ envValue: '20' }), 20);
    assert.equal(
      resolveSapMaxConcurrentRequests({ cliValue: '30', envValue: '20' }),
      30,
    );
    assert.equal(
      resolveSapMaxConcurrentRequests({
        serverOption: 40,
        cliValue: '30',
        envValue: '20',
      }),
      40,
    );
    assert.equal(
      resolveSapMaxConcurrentRequests({
        serverOption: SAP_MAX_CONCURRENT_REQUESTS_CEILING,
      }),
      SAP_MAX_CONCURRENT_REQUESTS_CEILING,
    );
  });

  it('fails fast for malformed, empty, signed, fractional, exponent, zero, negative, and over-ceiling values', () => {
    for (const value of [
      '',
      'abc',
      '1.5',
      '1e3',
      '-1',
      '+5',
      ' 10',
      '0',
      '1001',
    ]) {
      assert.throws(
        () => resolveSapMaxConcurrentRequests({ envValue: value }),
        /Invalid SAP max concurrent requests/u,
        `env value ${JSON.stringify(value)}`,
      );
    }
    for (const value of [
      0,
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      1001,
    ]) {
      assert.throws(
        () => resolveSapMaxConcurrentRequests({ serverOption: value }),
        /Invalid SAP max concurrent requests/u,
        `server option ${String(value)}`,
      );
    }
  });

  it('uses only the selected precedence source', () => {
    assert.equal(
      resolveSapMaxConcurrentRequests({ serverOption: 10, envValue: 'bad' }),
      10,
      'valid embedded option beats malformed lower-precedence environment',
    );
    assert.equal(
      resolveSapMaxConcurrentRequests({ cliValue: '10', envValue: 'bad' }),
      10,
      'valid CLI flag beats malformed lower-precedence environment',
    );
  });

  it('rejects ambiguous semaphore injection plus numeric server options', () => {
    const semaphore = new SapRequestSemaphore(1);
    assert.throws(
      () =>
        createMcpServer({
          sapRequestSemaphore: semaphore,
          sapMaxConcurrentRequests: 1,
        }),
      /ambiguous together/u,
    );
    assert.throws(
      () =>
        createHttpMcpHandler({
          host: '127.0.0.1',
          registry: createSessionRegistry({ ttlMs: 0 }),
          multiSystem: { systems: {}, resolve: () => undefined },
          log: () => undefined,
          sapRequestSemaphore: semaphore,
          sapMaxConcurrentRequests: 1,
        }),
      /ambiguous together/u,
    );
  });

  it('fails createMcpServer startup for an invalid effective environment value', () => {
    withSapConcurrencyEnv('0', () => {
      assert.throws(
        () => createMcpServer(),
        /Invalid SAP max concurrent requests/u,
      );
    });
  });

  it('fails HTTP handler startup for invalid effective embedded configuration', () => {
    assert.throws(
      () =>
        createHttpMcpHandler({
          host: '127.0.0.1',
          registry: createSessionRegistry({ ttlMs: 0 }),
          multiSystem: { systems: {}, resolve: () => undefined },
          log: () => undefined,
          sapMaxConcurrentRequests: 0,
        }),
      /Invalid SAP max concurrent requests/u,
    );
  });
});

describe('createMcpServer SAP concurrency composition', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('does not acquire SAP slots for initialize or tools/list transport processing', async () => {
    const acquisition = spyOnSemaphoreAcquire();
    const server = createMcpServer({ toolSurface: 'full' });
    const { client, close } = await connectInMemory(server);
    try {
      const tools = await client.listTools();
      assert.ok(tools.tools.length > 0);
      assert.equal(acquisition.instances.size, 0);
    } finally {
      await close();
    }
  });

  it('shares the env-configured server semaphore across parallel default-created clients', async () => {
    const { fetchMock, firstResponse, firstStarted, secondStarted } =
      installControlledSapFetch();
    const acquisition = spyOnSemaphoreAcquire();

    await withSapConcurrencyEnvAsync('1', async () => {
      const server = createMcpServer({ toolSurface: 'full' });
      const { client, close } = await connectInMemory(server);
      try {
        const first = client.callTool({
          name: 'get_object',
          arguments: objectReadArgs('ZCL_FIRST'),
        });
        const second = client.callTool({
          name: 'get_object',
          arguments: objectReadArgs('ZCL_SECOND'),
        });
        await firstStarted.promise;
        await acquisition.secondAcquire.promise;

        assert.equal(acquisition.instances.size, 1);
        const shared = [...acquisition.instances][0];
        assert.equal(shared.inflight, 1);
        assert.equal(shared.waiting, 1);
        assert.equal(fetchMock.mock.calls.length, 1);

        firstResponse.resolve(textResponse('first'));
        await secondStarted.promise;
        await Promise.all([first, second]);
        assert.equal(fetchMock.mock.calls.length, 2);
        assert.equal(shared.inflight, 0);
        assert.equal(shared.waiting, 0);
      } finally {
        await close();
      }
    });
  });

  it('denies before client resolution without semaphore acquisition or network I/O', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const semaphore = new SapRequestSemaphore(1);
    const acquire = vi.spyOn(semaphore, 'acquire');
    const server = createMcpServer({
      toolSurface: 'full',
      writeSafetyPolicy: {},
      sapRequestSemaphore: semaphore,
    });
    const { client, close } = await connectInMemory(server);
    try {
      const result = (await client.callTool({
        name: 'update_source',
        arguments: {
          ...connectionArgs,
          objectName: 'ZCL_DENIED',
          objectType: 'CLAS',
          sourceCode: 'CLASS zcl_denied DEFINITION.\nENDCLASS.\n',
          transport: 'DEVK900001',
        },
      })) as { isError?: boolean };
      assert.equal(result.isError, true);
      assert.equal(acquire.mock.calls.length, 0);
      assert.equal(fetchMock.mock.calls.length, 0);
      assert.equal(semaphore.inflight, 0);
      assert.equal(semaphore.waiting, 0);
    } finally {
      await close();
    }
  });
});

describe('HTTP SAP concurrency composition', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shares exactly one limiter across sessions and default-created clients', async () => {
    const originalFetch = globalThis.fetch;
    const firstResponse = deferred<Response>();
    const firstStarted = deferred();
    const secondStarted = deferred();
    let sapCalls = 0;
    const fetchMock = vi.fn().mockImplementation((input, init) => {
      const url = String(input);
      if (url.startsWith(connectionArgs.baseUrl)) {
        sapCalls += 1;
        if (sapCalls === 1) {
          firstStarted.resolve();
          return firstResponse.promise;
        }
        secondStarted.resolve();
        return Promise.resolve(textResponse('ok'));
      }
      return originalFetch(input, init);
    });
    vi.stubGlobal('fetch', fetchMock);
    const acquisition = spyOnSemaphoreAcquire();

    let server: RunningHttpServer | undefined;
    const transports: Array<{ close: () => Promise<void> }> = [];
    try {
      server = await startTestServer({ sapMaxConcurrentRequests: 1 });
      const firstTransport = createTlsTransport(server.url);
      const secondTransport = createTlsTransport(server.url);
      transports.push(firstTransport, secondTransport);
      const firstClient = new Client({
        name: 'sap-http-one',
        version: '0.0.1',
      });
      const secondClient = new Client({
        name: 'sap-http-two',
        version: '0.0.1',
      });
      await firstClient.connect(firstTransport);
      await secondClient.connect(secondTransport);

      const first = firstClient.callTool({
        name: 'get_object',
        arguments: objectReadArgs('ZCL_HTTP_FIRST'),
      });
      const second = secondClient.callTool({
        name: 'get_object',
        arguments: objectReadArgs('ZCL_HTTP_SECOND'),
      });
      await firstStarted.promise;
      await acquisition.secondAcquire.promise;

      assert.equal(acquisition.instances.size, 1);
      const shared = [...acquisition.instances][0];
      assert.equal(shared.inflight, 1);
      assert.equal(shared.waiting, 1);
      assert.equal(sapCalls, 1);

      firstResponse.resolve(textResponse('first'));
      await secondStarted.promise;
      await Promise.all([first, second]);
      assert.equal(sapCalls, 2);
      assert.equal(shared.inflight, 0);
      assert.equal(shared.waiting, 0);
    } finally {
      firstResponse.resolve(textResponse('cleanup'));
      await Promise.allSettled(
        transports.map((transport) => transport.close()),
      );
      await server?.close();
    }
  });
});

describe('composition boundary documentation', () => {
  it('keeps the stdio binary on the protected createMcpServer composition', () => {
    const stdioBin = readFileSync(
      new URL('../src/bin/adt-mcp.ts', import.meta.url),
      'utf8',
    );
    assert.match(
      stdioBin,
      /import \{ createMcpServer \} from '\.\.\/lib\/server';[\s\S]*createMcpServer\(\)/u,
    );
  });

  it('documents direct registerTools and custom clientFactory ownership truthfully', () => {
    const readme = readFileSync(
      new URL('../README.md', import.meta.url),
      'utf8',
    );
    assert.match(
      readme,
      /direct `registerTools` composition[\s\S]*does not silently acquire semaphore semantics/u,
    );
    assert.match(
      readme,
      /custom `clientFactory`[\s\S]*must preserve or inject the shared semaphore/u,
    );
  });
});
