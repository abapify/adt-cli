import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { test, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
// eslint-disable-next-line @nx/enforce-module-boundaries
import {
  createDestinationContextRegistry,
  createMcpInvocationVerifier,
} from '../../adt-mcp/src/index.ts';
import { generateKeyPair, SignJWT } from 'jose';
import {
  createAdtAdapter,
  SourceVersionTooLargeError,
} from '@abapify/adt-client';
import { createRestBearerAuthorizer } from '../src/rest-auth.js';
import { resolveMcpFrozenSource, startAdtServer } from '../src/server.js';
import { createRestSourceCapabilityService } from '../src/source-capabilities.js';
import { createRestAtcDocumentationCapabilityService } from '../src/atc-documentation-capabilities.js';

const operations = {
  async listDestinations() {
    return [];
  },
  async listTransports() {
    return [];
  },
  async searchPackages() {
    return [];
  },
  async searchObjects() {
    return [];
  },
};

async function startTestAdtServer(
  options: Parameters<typeof startAdtServer>[0],
) {
  return startAdtServer({
    sourceCapabilitiesSecret: 'test',
    atcDocumentationCapabilitiesSecret: 'test',
    pageCursorSecret: 'test',
    ...options,
  });
}

test('redeems a sidecar-issued frozen source capability before an MCP context exists', async () => {
  const sourceCapabilities = createRestSourceCapabilityService({
    secret: 'frozen-source-test-secret',
    now: () => 1_753_000_000_000,
  });
  const sourceCapability = sourceCapabilities.issue({
    destination: 'dev',
    sourceUri:
      '/sap/bc/adt/oo/classes/zcl_scope/source/main/versions/1/content',
  });
  await assert.doesNotReject(async () => {
    assert.deepStrictEqual(
      await resolveMcpFrozenSource(
        async () => ({ sourceCapability }),
        sourceCapabilities,
        { destination: 'dev', systemSid: 'DEV', sourceRef: 'v1.adt-reference' },
      ),
      {
        sourceUri:
          '/sap/bc/adt/oo/classes/zcl_scope/source/main/versions/1/content',
      },
    );
  });
  await assert.rejects(async () =>
    resolveMcpFrozenSource(
      async () => ({ sourceCapability }),
      sourceCapabilities,
      { destination: 'qas', systemSid: 'QAS', sourceRef: 'v1.adt-reference' },
    ),
  );
});

test('mounts signed MCP only at /mcp while preserving REST endpoints', async () => {
  const { privateKey, publicKey } = await generateKeyPair('ES256');
  const destinationRegistry = createDestinationContextRegistry({
    leaseProvider: {
      async acquire({ destination }) {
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
        return { client: {} as never, close: async () => undefined };
      },
    },
    ttlMs: 0,
  });
  const shutdown = destinationRegistry.shutdown.bind(destinationRegistry);
  let registryShutdowns = 0;
  destinationRegistry.shutdown = async () => {
    registryShutdowns++;
    await shutdown();
  };
  const now = Math.floor(Date.now() / 1_000);
  const credential = await new SignJWT({
    v: 1,
    kid: 'mount-test-key',
    principal: 'mount-test-user',
    agentId: 'adt-execution',
    classes: ['server', 'read'],
    destinationKeys: ['dev'],
    correlationId: 'mount-test-correlation',
    constraint: {
      kind: 'adt-execution-v1',
      scopeId: '11111111-1111-4111-8111-111111111111',
      executionId: '22222222-2222-4222-8222-222222222222',
      systemSid: 'DEV',
      resourceKeys: ['CLAS:ZCL_MOUNT_TEST'],
      toolNames: ['get_object'],
    },
    limits: { maxToolCalls: 1 },
  })
    .setProtectedHeader({ alg: 'ES256', kid: 'mount-test-key', typ: 'JWT' })
    .setIssuer('adt-api')
    .setAudience('adt-server-mcp')
    .setIssuedAt(now)
    .setNotBefore(now)
    .setExpirationTime(now + 60)
    .setJti('mount-test-jti')
    .sign(privateKey);
  // Signed invocation constraints name exact fine-grained tools. The embedded
  // surface must remain explicit full even when the process environment asks
  // for the canonical facade default.
  const previousSurface = process.env.MCP_TOOL_SURFACE;
  process.env.MCP_TOOL_SURFACE = 'facade';
  const server = await startTestAdtServer({
    operations,
    host: '127.0.0.1',
    port: 0,
    mcp: {
      invocationVerifier: createMcpInvocationVerifier({
        publicKey,
        keyId: 'mount-test-key',
        issuer: 'adt-api',
        audience: 'adt-server-mcp',
      }),
      destinationRegistry,
      allowedHosts: ['adt-server'],
    },
  }).finally(() => {
    if (previousSurface === undefined) delete process.env.MCP_TOOL_SURFACE;
    else process.env.MCP_TOOL_SURFACE = previousSurface;
  });
  const transport = new StreamableHTTPClientTransport(
    new URL(`${server.url}/mcp`),
    {
      requestInit: { headers: { Authorization: `Bearer ${credential}` } },
    },
  );
  const client = new Client({
    name: 'adt-server-mount-test',
    version: '0.0.1',
  });

  try {
    await client.connect(transport);
    assert.deepStrictEqual(
      (await client.listTools()).tools.map((tool) => tool.name),
      ['get_object'],
    );

    const ready = await fetch(`${server.url}/readyz`);
    assert.strictEqual(ready.status, 200);
    assert.deepStrictEqual(await ready.json(), { status: 'ready' });
  } finally {
    await transport.close();
    await server.close();
  }
  assert.strictEqual(registryShutdowns, 1);
});

test('keeps MCP unavailable when no guarded handler is configured', async () => {
  const server = await startTestAdtServer({
    operations,
    host: '127.0.0.1',
    port: 0,
  });

  try {
    const response = await fetch(`${server.url}/mcp`);
    assert.strictEqual(response.status, 404);
  } finally {
    await server.close();
  }
});

test('keeps liveness available while a configured readiness probe fails without leaking its error', async () => {
  const server = await startTestAdtServer({
    operations,
    host: '127.0.0.1',
    port: 0,
    readinessProbe: async () => {
      throw new Error('broker destination summary contained secret-details');
    },
  } as Parameters<typeof startTestAdtServer>[0]);

  try {
    const ready = await fetch(`${server.url}/readyz`);
    assert.strictEqual(ready.status, 503);
    assert.doesNotMatch(
      await ready.text(),
      /broker|destination|secret-details/i,
    );

    const health = await fetch(`${server.url}/healthz`);
    assert.strictEqual(health.status, 200);
    assert.deepStrictEqual(await health.json(), { status: 'ok' });
  } finally {
    await server.close();
  }
});

test('checks a configured readiness probe only for readiness', async () => {
  let probeCalls = 0;
  const server = await startTestAdtServer({
    operations,
    host: '127.0.0.1',
    port: 0,
    readinessProbe: async () => {
      probeCalls++;
    },
  });

  try {
    const health = await fetch(`${server.url}/healthz`);
    assert.strictEqual(health.status, 200);
    assert.strictEqual(probeCalls, 0);

    const ready = await fetch(`${server.url}/readyz`);
    assert.strictEqual(ready.status, 200);
    assert.deepStrictEqual(await ready.json(), { status: 'ready' });
    assert.strictEqual(probeCalls, 1);
  } finally {
    await server.close();
  }
});

test('aborts a readiness probe that exceeds its deadline', async () => {
  let aborted = false;
  const server = await startTestAdtServer({
    operations,
    host: '127.0.0.1',
    port: 0,
    readinessTimeoutMs: 20,
    readinessProbe: async (signal) =>
      await new Promise<void>((resolve) => {
        signal.addEventListener(
          'abort',
          () => {
            aborted = true;
            resolve();
          },
          { once: true },
        );
      }),
  });

  try {
    const ready = await fetch(`${server.url}/readyz`);
    assert.strictEqual(ready.status, 503);
    assert.strictEqual(aborted, true);
  } finally {
    await server.close();
  }
});

test('keeps broker-backed REST routes disabled until S2S authentication is configured', async () => {
  let destinationReads = 0;
  const server = await startTestAdtServer({
    operations: {
      ...operations,
      async listDestinations() {
        destinationReads++;
        return [];
      },
    },
    host: '127.0.0.1',
    port: 0,
  });

  try {
    const response = await fetch(`${server.url}/v1/destinations`);
    assert.strictEqual(response.status, 404);
    assert.strictEqual(destinationReads, 0);
  } finally {
    await server.close();
  }
});

test('rejects unauthenticated REST calls before a broker-backed operation', async () => {
  let destinationReads = 0;
  const server = await startTestAdtServer({
    operations: {
      ...operations,
      async listDestinations() {
        destinationReads++;
        return [];
      },
    },
    host: '127.0.0.1',
    port: 0,
    restAuthorizer: {
      async authorize() {
        return false;
      },
    },
  });

  try {
    const response = await fetch(`${server.url}/v1/destinations`);
    assert.strictEqual(response.status, 401);
    assert.strictEqual(destinationReads, 0);
  } finally {
    await server.close();
  }
});

test('allows a trusted S2S REST request to reach the broker-backed operation', async () => {
  let destinationReads = 0;
  let authorizationHeaders: string | undefined;
  const server = await startTestAdtServer({
    operations: {
      ...operations,
      async listDestinations() {
        destinationReads++;
        return [];
      },
    },
    host: '127.0.0.1',
    port: 0,
    restAuthorizer: {
      async authorize(request) {
        authorizationHeaders = request.headers.authorization;
        return authorizationHeaders === 'Mesh trusted-service';
      },
    },
  });

  try {
    const response = await fetch(`${server.url}/v1/destinations`, {
      headers: { authorization: 'Mesh trusted-service' },
    });
    assert.strictEqual(response.status, 200);
    assert.strictEqual(destinationReads, 1);
  } finally {
    await server.close();
  }
});

test('accepts only the separately mounted REST bearer token', async () => {
  let destinationReads = 0;
  const server = await startTestAdtServer({
    operations: {
      ...operations,
      async listDestinations() {
        destinationReads++;
        return [];
      },
    },
    host: '127.0.0.1',
    port: 0,
    restAuthorizer: createRestBearerAuthorizer('local-rest-token'),
  });

  try {
    for (const authorization of [undefined, 'Bearer wrong-token']) {
      const response = await fetch(`${server.url}/v1/destinations`, {
        headers: authorization ? { authorization } : undefined,
      });
      assert.strictEqual(response.status, 401);
    }

    const response = await fetch(`${server.url}/v1/destinations`, {
      headers: { authorization: 'Bearer local-rest-token' },
    });
    assert.strictEqual(response.status, 200);
    assert.strictEqual(destinationReads, 1);
  } finally {
    await server.close();
  }
});

test('forwards validated transport search criteria only after REST authentication', async () => {
  let captured: unknown;
  const server = await startTestAdtServer({
    operations: {
      ...operations,
      async listTransports(destination, criteria) {
        captured = { destination, criteria };
        return [];
      },
    },
    host: '127.0.0.1',
    port: 0,
    restAuthorizer: {
      async authorize() {
        return true;
      },
    },
  });

  try {
    const response = await fetch(
      `${server.url}/v1/destinations/dev/transports?owner=alice&status=modifiable&includeTasks=false`,
    );
    assert.strictEqual(response.status, 200);
    assert.deepStrictEqual(captured, {
      destination: 'dev',
      criteria: {
        owner: 'alice',
        status: 'modifiable',
        includeTasks: false,
      },
    });

    const invalid = await fetch(
      `${server.url}/v1/destinations/dev/transports?includeTasks=invalid`,
    );
    assert.strictEqual(invalid.status, 400);
  } finally {
    await server.close();
  }
});

test('keeps downstream ADT work active after a REST response completes normally', async () => {
  let observedSignal: AbortSignal | undefined;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_input, init) => {
    observedSignal = init?.signal ?? undefined;
    return new Response('{}', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof globalThis.fetch;
  const adapter = createAdtAdapter({
    baseUrl: 'https://sap.example.test',
    username: 'test',
    password: 'test',
  });
  const server = await startTestAdtServer({
    operations: {
      ...operations,
      async searchPackages() {
        await adapter.request({ method: 'GET', url: '/packages' });
        return { data: [], truncated: false };
      },
    },
    host: '127.0.0.1',
    port: 0,
    restAuthorizer: {
      async authorize() {
        return true;
      },
    },
  });

  try {
    const response = await originalFetch(
      `${server.url}/v1/destinations/dev/packages?q=z`,
    );
    assert.strictEqual(response.status, 200);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.ok(observedSignal);
    assert.strictEqual(observedSignal.aborted, false);
  } finally {
    await server.close();
    globalThis.fetch = originalFetch;
  }
});

test(
  'aborts downstream ADT work when a REST client disconnects',
  { timeout: 2_000 },
  async () => {
    let observedSignal: AbortSignal | undefined;
    let markOperationStarted: (() => void) | undefined;
    let markOperationAborted: (() => void) | undefined;
    const operationStarted = new Promise<void>((resolve) => {
      markOperationStarted = resolve;
    });
    const operationAborted = new Promise<void>((resolve) => {
      markOperationAborted = resolve;
    });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = ((_input, init) => {
      observedSignal = init?.signal ?? undefined;
      markOperationStarted?.();
      return new Promise<Response>((_resolve, reject) => {
        observedSignal?.addEventListener(
          'abort',
          () => {
            markOperationAborted?.();
            reject(observedSignal?.reason);
          },
          { once: true },
        );
      });
    }) as typeof globalThis.fetch;
    const adapter = createAdtAdapter({
      baseUrl: 'https://sap.example.test',
      username: 'test',
      password: 'test',
    });
    const server = await startTestAdtServer({
      operations: {
        ...operations,
        async searchPackages() {
          await adapter.request({ method: 'GET', url: '/packages' });
          return { data: [], truncated: false };
        },
      },
      host: '127.0.0.1',
      port: 0,
      restAuthorizer: {
        async authorize() {
          return true;
        },
      },
    });

    try {
      const request = http.request(
        `${server.url}/v1/destinations/dev/packages?q=z`,
      );
      request.on('error', () => undefined);
      request.end();
      await operationStarted;
      request.destroy();
      await operationAborted;

      assert.ok(observedSignal);
      assert.strictEqual(observedSignal.aborted, true);
    } finally {
      await server.close();
      globalThis.fetch = originalFetch;
    }
  },
);

test('serves canonical transport detail and aggregated objects without SAP URI fields', async () => {
  const calls: Array<{
    operation: string;
    destination: string;
    transport: string;
  }> = [];
  const detail = {
    trkorr: 'DEVK900001',
    owner: 'ALICE',
    description: 'Safe refactor',
    status: 'modifiable',
    tasks: [
      {
        trkorr: 'DEVK900002',
        parentTrkorr: 'DEVK900001',
        owner: 'ALICE',
        description: 'Implementation task',
        status: 'modifiable',
        objects: [
          {
            canonicalKey: 'CLAS:ZCL_SAFE',
            objectType: 'CLAS',
            objectName: 'ZCL_SAFE',
            pgmid: 'R3TR',
          },
        ],
      },
    ],
    objects: [
      {
        canonicalKey: 'INTF:ZIF_SAFE',
        objectType: 'INTF',
        objectName: 'ZIF_SAFE',
      },
    ],
  };
  const server = await startTestAdtServer({
    operations: {
      ...operations,
      async getTransportDetail(destination, transport) {
        calls.push({ operation: 'detail', destination, transport });
        return detail;
      },
      async listTransportObjects(destination, transport) {
        calls.push({ operation: 'objects', destination, transport });
        return [
          ...detail.objects,
          ...detail.tasks.flatMap((task) => task.objects),
        ];
      },
    },
    host: '127.0.0.1',
    port: 0,
    restAuthorizer: {
      async authorize() {
        return true;
      },
    },
  });

  try {
    const detailResponse = await fetch(
      `${server.url}/v1/destinations/dev/transports/DEVK900001`,
    );
    assert.strictEqual(detailResponse.status, 200);
    const detailBody = await detailResponse.json();
    assert.deepStrictEqual(detailBody, detail);
    assert.ok(!JSON.stringify(detailBody).includes('uri'));

    const objectsResponse = await fetch(
      `${server.url}/v1/destinations/dev/transports/DEVK900001/objects`,
    );
    assert.strictEqual(objectsResponse.status, 200);
    const objectsBody = await objectsResponse.json();
    assert.deepStrictEqual(objectsBody, [
      ...detail.objects,
      ...detail.tasks.flatMap((task) => task.objects),
    ]);
    assert.ok(!JSON.stringify(objectsBody).includes('uri'));
    assert.deepStrictEqual(calls, [
      { operation: 'detail', destination: 'dev', transport: 'DEVK900001' },
      { operation: 'objects', destination: 'dev', transport: 'DEVK900001' },
    ]);
  } finally {
    await server.close();
  }
});

test('serves a bounded canonical package page with an opaque query-bound cursor', async () => {
  const calls: unknown[] = [];
  const server = await startTestAdtServer({
    operations: {
      ...operations,
      async searchPackages(destination, criteria) {
        calls.push({ destination, criteria });
        return {
          data: [
            { name: 'ZALPHA', description: 'Alpha' },
            { name: 'ZBETA', parent: 'ZROOT', description: 'Beta' },
          ],
          truncated: true,
        };
      },
    },
    host: '127.0.0.1',
    port: 0,
    restAuthorizer: {
      async authorize() {
        return true;
      },
    },
  });

  try {
    const first = await fetch(
      `${server.url}/v1/destinations/dev/packages?q=z&maxResults=10&limit=1`,
    );
    assert.strictEqual(first.status, 200);
    const firstBody = (await first.json()) as {
      data: unknown[];
      nextCursor: string | null;
      truncated: boolean;
      observedAt: string;
    };
    assert.deepStrictEqual(firstBody.data, [
      { name: 'ZALPHA', description: 'Alpha' },
    ]);
    assert.ok(firstBody.nextCursor);
    assert.strictEqual(firstBody.truncated, true);
    assert.ok(firstBody.observedAt.endsWith('Z'));
    assert.ok(!JSON.stringify(firstBody).includes('uri'));

    const second = await fetch(
      `${server.url}/v1/destinations/dev/packages?q=z&maxResults=10&limit=1&cursor=${encodeURIComponent(firstBody.nextCursor!)}`,
    );
    assert.strictEqual(second.status, 200);
    assert.deepStrictEqual((await second.json()).data, [
      { name: 'ZBETA', parent: 'ZROOT', description: 'Beta' },
    ]);
    assert.deepStrictEqual(calls, [
      { destination: 'dev', criteria: { q: 'z', maxResults: 10 } },
      { destination: 'dev', criteria: { q: 'z', maxResults: 10 } },
    ]);

    const invalid = await fetch(
      `${server.url}/v1/destinations/dev/packages?cursor=invalid`,
    );
    assert.strictEqual(invalid.status, 400);
  } finally {
    await server.close();
  }
});

test('serves one rooted canonical package tree with a query-bound cursor', async () => {
  const calls: unknown[] = [];
  const server = await startTestAdtServer({
    operations: {
      ...operations,
      async getPackageTree(destination, rootPackage) {
        calls.push({ destination, rootPackage });
        return {
          data: [
            { name: 'ZROOT', description: 'Root package' },
            {
              name: 'ZCHILD',
              parent: 'ZROOT',
              description: 'Child package',
            },
          ],
          truncated: false,
        };
      },
    },
    host: '127.0.0.1',
    port: 0,
    restAuthorizer: {
      async authorize() {
        return true;
      },
    },
  });

  try {
    const first = await fetch(
      `${server.url}/v1/destinations/dev/packages/tree?root=zroot&limit=1`,
    );
    assert.strictEqual(first.status, 200);
    const firstBody = (await first.json()) as {
      data: unknown[];
      nextCursor: string | null;
      truncated: boolean;
    };
    assert.deepStrictEqual(firstBody.data, [
      { name: 'ZROOT', description: 'Root package' },
    ]);
    assert.ok(firstBody.nextCursor);

    const second = await fetch(
      `${server.url}/v1/destinations/dev/packages/tree?root=zroot&limit=1&cursor=${encodeURIComponent(firstBody.nextCursor!)}`,
    );
    assert.strictEqual(second.status, 200);
    assert.deepStrictEqual((await second.json()).data, [
      {
        name: 'ZCHILD',
        parent: 'ZROOT',
        description: 'Child package',
      },
    ]);
    assert.deepStrictEqual(calls, [
      { destination: 'dev', rootPackage: 'ZROOT' },
      { destination: 'dev', rootPackage: 'ZROOT' },
    ]);

    const missingRoot = await fetch(
      `${server.url}/v1/destinations/dev/packages/tree`,
    );
    assert.strictEqual(missingRoot.status, 400);
  } finally {
    await server.close();
  }
});

test('serves a bounded canonical object page with a query-bound cursor and no ADT URI', async () => {
  const calls: unknown[] = [];
  const server = await startTestAdtServer({
    operations: {
      ...operations,
      async searchObjects(destination, criteria) {
        calls.push({ destination, criteria });
        return {
          data: [
            {
              canonicalKey: 'CLAS:ZCL_ALPHA',
              objectType: 'CLAS',
              objectName: 'ZCL_ALPHA',
              packageName: 'ZPKG',
              description: 'Alpha object',
            },
            {
              canonicalKey: 'INTF:ZIF_BETA',
              objectType: 'INTF',
              objectName: 'ZIF_BETA',
              packageName: 'ZPKG',
            },
          ],
          truncated: true,
        };
      },
    },
    host: '127.0.0.1',
    port: 0,
    restAuthorizer: {
      async authorize() {
        return true;
      },
    },
  });

  try {
    const first = await fetch(
      `${server.url}/v1/destinations/dev/objects?query=zcl&packageName=ZPKG&objectType=CLAS&maxResults=10&limit=1`,
    );
    assert.strictEqual(first.status, 200);
    const firstBody = (await first.json()) as {
      data: unknown[];
      nextCursor: string | null;
      truncated: boolean;
    };
    assert.deepStrictEqual(firstBody.data, [
      {
        canonicalKey: 'CLAS:ZCL_ALPHA',
        objectType: 'CLAS',
        objectName: 'ZCL_ALPHA',
        packageName: 'ZPKG',
        description: 'Alpha object',
      },
    ]);
    assert.ok(firstBody.nextCursor);
    assert.strictEqual(firstBody.truncated, true);
    assert.ok(!JSON.stringify(firstBody).includes('uri'));

    const second = await fetch(
      `${server.url}/v1/destinations/dev/objects?query=zcl&packageName=ZPKG&objectType=CLAS&maxResults=10&limit=1&cursor=${encodeURIComponent(firstBody.nextCursor!)}`,
    );
    assert.strictEqual(second.status, 200);
    assert.deepStrictEqual((await second.json()).data, [
      {
        canonicalKey: 'INTF:ZIF_BETA',
        objectType: 'INTF',
        objectName: 'ZIF_BETA',
        packageName: 'ZPKG',
      },
    ]);
    assert.deepStrictEqual(calls, [
      {
        destination: 'dev',
        criteria: {
          query: 'zcl',
          packageName: 'ZPKG',
          objectType: 'CLAS',
          maxResults: 10,
        },
      },
      {
        destination: 'dev',
        criteria: {
          query: 'zcl',
          packageName: 'ZPKG',
          objectType: 'CLAS',
          maxResults: 10,
        },
      },
    ]);

    const mismatched = await fetch(
      `${server.url}/v1/destinations/dev/objects?query=other&packageName=ZPKG&objectType=CLAS&maxResults=10&limit=1&cursor=${encodeURIComponent(firstBody.nextCursor!)}`,
    );
    assert.strictEqual(mismatched.status, 400);
  } finally {
    await server.close();
  }
});

test('serves canonical object metadata without exposing a raw ADT URI or href', async () => {
  const calls: unknown[] = [];
  const server = await startTestAdtServer({
    operations: {
      ...operations,
      async getObjectMetadata(destination, objectType, objectName) {
        calls.push({ destination, objectType, objectName });
        return {
          object: {
            canonicalKey: 'CLAS:ZCL_SAFE',
            objectType: 'CLAS',
            objectName: 'ZCL_SAFE',
            packageName: 'ZPKG',
            description: 'Safe class',
          },
          metadata: {
            adtObjectType: 'CLAS',
            packageName: 'ZPKG',
            description: 'Safe class',
          },
          facets: [
            {
              facet: 'package',
              name: 'ZPKG',
              displayName: 'Package',
            },
          ],
          capabilities: [
            {
              relation: 'http://www.sap.com/adt/relations/versions',
              capability: 'versions',
              title: 'Version history',
            },
          ],
        };
      },
    },
    host: '127.0.0.1',
    port: 0,
    restAuthorizer: {
      async authorize() {
        return true;
      },
    },
  });

  try {
    const response = await fetch(
      `${server.url}/v1/destinations/dev/objects/CLAS/ZCL_SAFE`,
    );
    assert.strictEqual(response.status, 200);
    const body = await response.json();
    assert.deepStrictEqual(body, {
      object: {
        canonicalKey: 'CLAS:ZCL_SAFE',
        objectType: 'CLAS',
        objectName: 'ZCL_SAFE',
        packageName: 'ZPKG',
        description: 'Safe class',
      },
      metadata: {
        adtObjectType: 'CLAS',
        packageName: 'ZPKG',
        description: 'Safe class',
      },
      facets: [
        {
          facet: 'package',
          name: 'ZPKG',
          displayName: 'Package',
        },
      ],
      capabilities: [
        {
          relation: 'http://www.sap.com/adt/relations/versions',
          capability: 'versions',
          title: 'Version history',
        },
      ],
    });
    assert.deepStrictEqual(calls, [
      { destination: 'dev', objectType: 'CLAS', objectName: 'ZCL_SAFE' },
    ]);
    assert.ok(!JSON.stringify(body).includes('uri'));
    assert.ok(!JSON.stringify(body).includes('href'));

    const invalid = await fetch(
      `${server.url}/v1/destinations/dev/objects/CLAS/ZCL_SAFE?unexpected=true`,
    );
    assert.strictEqual(invalid.status, 400);
  } finally {
    await server.close();
  }
});

test('serves metadata-only canonical object source history without ADT URIs', async () => {
  const calls: unknown[] = [];
  const server = await startTestAdtServer({
    operations: {
      ...operations,
      async getObjectSourceHistory(destination, objectType, objectName) {
        calls.push({ destination, objectType, objectName });
        return {
          available: true,
          versions: [
            {
              id: 'version-2',
              ordinal: 0,
              title: 'Latest change',
              author: 'ALICE',
              transports: ['DEVK900001'],
            },
          ],
        };
      },
    },
    host: '127.0.0.1',
    port: 0,
    restAuthorizer: {
      async authorize() {
        return true;
      },
    },
  });

  try {
    const response = await fetch(
      `${server.url}/v1/destinations/dev/objects/CLAS/ZCL_SAFE/source-history`,
    );
    assert.strictEqual(response.status, 200);
    const body = await response.json();
    assert.deepStrictEqual(body, {
      available: true,
      versions: [
        {
          id: 'version-2',
          ordinal: 0,
          title: 'Latest change',
          author: 'ALICE',
          transports: ['DEVK900001'],
        },
      ],
    });
    assert.deepStrictEqual(calls, [
      { destination: 'dev', objectType: 'CLAS', objectName: 'ZCL_SAFE' },
    ]);
    assert.ok(!JSON.stringify(body).includes('uri'));
    assert.ok(!JSON.stringify(body).includes('href'));

    const invalid = await fetch(
      `${server.url}/v1/destinations/dev/objects/CLAS/ZCL_SAFE/source-history?unexpected=true`,
    );
    assert.strictEqual(invalid.status, 400);
  } finally {
    await server.close();
  }
});

test('reads bounded canonical object source without accepting a SAP URI', async () => {
  const calls: unknown[] = [];
  const server = await startTestAdtServer({
    operations: {
      ...operations,
      async readObjectSource(input) {
        calls.push(input);
        return {
          bytes: Buffer.byteLength('CLASS zcl_safe DEFINITION.', 'utf8'),
          source: 'CLASS zcl_safe DEFINITION.',
        };
      },
    },
    host: '127.0.0.1',
    port: 0,
    restAuthorizer: {
      async authorize() {
        return true;
      },
    },
  });

  try {
    const response = await fetch(
      `${server.url}/v1/destinations/dev/objects/CLAS/ZCL_SAFE/source:read`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ version: 'inactive' }),
      },
    );
    assert.strictEqual(response.status, 200);
    const body = await response.json();
    assert.deepStrictEqual(body, {
      bytes: Buffer.byteLength('CLASS zcl_safe DEFINITION.', 'utf8'),
      source: 'CLASS zcl_safe DEFINITION.',
    });
    assert.deepStrictEqual(calls, [
      {
        destination: 'dev',
        objectType: 'CLAS',
        objectName: 'ZCL_SAFE',
        version: 'inactive',
      },
    ]);
    assert.ok(!JSON.stringify(body).includes('uri'));
    assert.ok(!JSON.stringify(body).includes('href'));

    const invalid = await fetch(
      `${server.url}/v1/destinations/dev/objects/CLAS/ZCL_SAFE/source:read`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sourceUri: '/sap/bc/adt/unsafe' }),
      },
    );
    assert.strictEqual(invalid.status, 400);
  } finally {
    await server.close();
  }
});

test('rejects an oversized canonical object source without a partial body', async () => {
  const server = await startTestAdtServer({
    operations: {
      ...operations,
      async readObjectSource() {
        throw new SourceVersionTooLargeError(2 * 1024 * 1024);
      },
    },
    host: '127.0.0.1',
    port: 0,
    restAuthorizer: {
      async authorize() {
        return true;
      },
    },
  });

  try {
    const response = await fetch(
      `${server.url}/v1/destinations/dev/objects/CLAS/ZCL_SAFE/source:read`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      },
    );
    assert.strictEqual(response.status, 413);
    const body = await response.json();
    assert.deepStrictEqual(body, { title: 'Source too large', status: 413 });
    assert.ok(!JSON.stringify(body).includes('source'));
  } finally {
    await server.close();
  }
});

test('runs ATC only from a canonical scope and returns an opaque documentation capability', async () => {
  const calls: unknown[] = [];
  const server = await startTestAdtServer({
    operations: {
      ...operations,
      async runAtc(input: unknown) {
        calls.push(input);
        return {
          checkVariant: 'DEFAULT',
          findings: [
            {
              checkId: '005056A509B11EEC9A8A1234567890AB',
              checkTitle: 'Safe check',
              messageText: 'Avoid unsafe access',
              priority: 2,
              objectType: 'CLAS',
              objectName: 'ZCL_SAFE',
              lineStart: 12,
              lineEnd: 12,
              documentationUri:
                '/sap/bc/adt/documentation/atc/documents/itemid/ABC/index/1',
              objectUri: '/sap/bc/adt/oo/classes/zcl_safe',
              location: '/sap/bc/adt/oo/classes/zcl_safe/source/main?start=12',
              findingId: '/sap/bc/adt/atc/findings/itemid/ABC/index/1',
            },
          ],
        };
      },
    },
    host: '127.0.0.1',
    port: 0,
    restAuthorizer: {
      async authorize() {
        return true;
      },
    },
  });

  try {
    const response = await fetch(`${server.url}/v1/destinations/dev/atc-runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        scope: {
          kind: 'objects',
          objects: [{ objectType: 'CLAS', objectName: 'ZCL_SAFE' }],
        },
      }),
    });

    assert.strictEqual(response.status, 200);
    const body = await response.json();
    assert.deepStrictEqual(calls, [
      {
        destination: 'dev',
        scope: {
          kind: 'objects',
          objects: [{ objectType: 'CLAS', objectName: 'ZCL_SAFE' }],
        },
      },
    ]);
    assert.strictEqual(body.checkVariant, 'DEFAULT');
    assert.deepStrictEqual(body.findings[0], {
      checkId: '005056A509B11EEC9A8A1234567890AB',
      checkTitle: 'Safe check',
      messageText: 'Avoid unsafe access',
      priority: 2,
      objectType: 'CLAS',
      objectName: 'ZCL_SAFE',
      lineStart: 12,
      lineEnd: 12,
      documentationCapability: body.findings[0].documentationCapability,
    });
    assert.match(body.findings[0].documentationCapability, /^atcdoc\.v1\./u);
    assert.ok(!JSON.stringify(body).includes('/sap/bc/adt/'));
  } finally {
    await server.close();
  }
});

test('reads ATC documentation only through a destination-scoped opaque capability', async () => {
  const capabilities = createRestAtcDocumentationCapabilityService({
    secret: 'test-documentation-capability-secret',
  });
  const calls: unknown[] = [];
  const server = await startTestAdtServer({
    operations: {
      ...operations,
      async readAtcFindingDocumentation(input: unknown) {
        calls.push(input);
        return {
          bytes: Buffer.byteLength('<p>Use a safe API.</p>', 'utf8'),
          html: '<p>Use a safe API.</p>',
        };
      },
    },
    host: '127.0.0.1',
    port: 0,
    restAuthorizer: {
      async authorize() {
        return true;
      },
    },
    atcDocumentationCapabilities: capabilities,
  });
  const documentationCapability = capabilities.issue({
    destination: 'dev',
    documentationUri:
      '/sap/bc/adt/documentation/atc/documents/itemid/ABC/index/1',
  });

  try {
    const response = await fetch(
      `${server.url}/v1/destinations/dev/atc-finding-documentation:read`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ documentationCapability }),
      },
    );

    assert.strictEqual(response.status, 200);
    assert.deepStrictEqual(await response.json(), {
      bytes: Buffer.byteLength('<p>Use a safe API.</p>', 'utf8'),
      html: '<p>Use a safe API.</p>',
    });
    assert.deepStrictEqual(calls, [
      {
        destination: 'dev',
        documentationUri:
          '/sap/bc/adt/documentation/atc/documents/itemid/ABC/index/1',
        maxBytes: 1024 * 1024,
      },
    ]);
    assert.ok(!JSON.stringify(calls).includes(documentationCapability));
  } finally {
    await server.close();
  }
});

test('serves direct package objects as a bounded canonical page without ADT URIs', async () => {
  const calls: unknown[] = [];
  const server = await startTestAdtServer({
    operations: {
      ...operations,
      async listPackageObjects(destination, packageName) {
        calls.push({ destination, packageName });
        return {
          data: [
            {
              canonicalKey: 'CLAS:ZCL_ALPHA',
              objectType: 'CLAS',
              objectName: 'ZCL_ALPHA',
              packageName,
              description: 'Alpha object',
            },
            {
              canonicalKey: 'INTF:ZIF_BETA',
              objectType: 'INTF',
              objectName: 'ZIF_BETA',
              packageName,
            },
          ],
          truncated: true,
        };
      },
    },
    host: '127.0.0.1',
    port: 0,
    restAuthorizer: {
      async authorize() {
        return true;
      },
    },
  });

  try {
    const first = await fetch(
      `${server.url}/v1/destinations/dev/packages/Z%20FI%2FCO/objects?limit=1`,
    );
    assert.strictEqual(first.status, 200);
    const firstBody = (await first.json()) as {
      data: unknown[];
      nextCursor: string | null;
      truncated: boolean;
    };
    assert.deepStrictEqual(firstBody.data, [
      {
        canonicalKey: 'CLAS:ZCL_ALPHA',
        objectType: 'CLAS',
        objectName: 'ZCL_ALPHA',
        packageName: 'Z FI/CO',
        description: 'Alpha object',
      },
    ]);
    assert.ok(firstBody.nextCursor);
    assert.strictEqual(firstBody.truncated, true);
    assert.ok(!JSON.stringify(firstBody).includes('uri'));

    const second = await fetch(
      `${server.url}/v1/destinations/dev/packages/Z%20FI%2FCO/objects?limit=1&cursor=${encodeURIComponent(firstBody.nextCursor!)}`,
    );
    assert.strictEqual(second.status, 200);
    assert.deepStrictEqual((await second.json()).data, [
      {
        canonicalKey: 'INTF:ZIF_BETA',
        objectType: 'INTF',
        objectName: 'ZIF_BETA',
        packageName: 'Z FI/CO',
      },
    ]);
    assert.deepStrictEqual(calls, [
      { destination: 'dev', packageName: 'Z FI/CO' },
      { destination: 'dev', packageName: 'Z FI/CO' },
    ]);

    const mismatched = await fetch(
      `${server.url}/v1/destinations/dev/packages/ZOTHER/objects?limit=1&cursor=${encodeURIComponent(firstBody.nextCursor!)}`,
    );
    assert.strictEqual(mismatched.status, 400);
  } finally {
    await server.close();
  }
});

test('REST source reads redeem an opaque destination-bound manifest capability', async () => {
  const sourceUri =
    '/sap/bc/adt/programs/programs/zsafe/source/main/versions/1';
  let immutableReads = 0;
  const server = await startTestAdtServer({
    operations: {
      ...operations,
      async buildTransportSourceManifest(destination, input) {
        assert.strictEqual(destination, 'dev');
        assert.deepStrictEqual(input, { transports: ['DEVK900001'] });
        return {
          requestedTransports: ['DEVK900001'],
          scopeTransports: ['DEVK900001'],
          inventory: [
            {
              pgmid: 'LIMU',
              type: 'METH',
              name: 'ZCL_SAFE RUN',
              wbtype: 'CLAS',
              uri: '/sap/bc/adt/oo/classes/zcl_safe',
              objFunc: '',
              sourceTransport: 'DEVK900001',
            },
          ],
          entries: [
            {
              object: {
                pgmid: 'R3TR',
                type: 'CLAS',
                name: 'ZCL_SAFE',
              },
              component: {
                id: 'main',
                sourceUri: '/sap/bc/adt/oo/classes/zcl_safe/source/main',
                versionsUri:
                  '/sap/bc/adt/oo/classes/zcl_safe/source/main/versions',
              },
              sourceTransport: 'DEVK900001',
              changeKind: 'modified',
              exact: true,
              head: {
                id: 'version-1',
                ordinal: 0,
                sourceUri,
                transports: ['DEVK900001'],
              },
            },
            {
              object: {
                pgmid: 'R3TR',
                type: 'DOMA',
                name: 'ZDOM_LEGACY_SNAPSHOT',
              },
              component: {
                id: 'metadata',
              },
              sourceTransport: 'DEVK900001',
              changeKind: 'metadata-snapshot',
              exact: false,
              diagnostic: {
                code: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
                message: 'Only active head metadata can be materialized.',
              },
            },
            {
              object: {
                pgmid: 'R3TR',
                type: 'PROG',
                name: 'ZDEMO_INCL_01',
              },
              component: {
                id: 'object',
              },
              sourceTransport: 'DEVK900001',
              changeKind: 'ambiguous',
              exact: false,
              diagnostic: {
                code: 'REPOSITORY_OBJECT_SUBTYPE_CONFLICT',
                message:
                  'Transport evidence resolves one repository object to conflicting explicit subtypes.',
                details: {
                  object: 'R3TR/PROG/ZDEMO_INCL_01',
                  subtypes: ['PROG/I', 'PROG/P'],
                },
              },
            },
          ],
        };
      },
      async readImmutableSource(input) {
        immutableReads++;
        if (input.maxBytes === 1) {
          throw new SourceVersionTooLargeError(1, 2);
        }
        assert.deepStrictEqual(input, {
          destination: 'dev',
          sourceUri,
          maxBytes: 128,
        });
        return {
          bytes: Buffer.byteLength('CLASS zcl_safe DEFINITION.', 'utf8'),
          source: 'CLASS zcl_safe DEFINITION.',
        };
      },
    },
    host: '127.0.0.1',
    port: 0,
    restAuthorizer: {
      async authorize() {
        return true;
      },
    },
    sourceCapabilities: createRestSourceCapabilityService({
      secret: 'test-secret',
    }),
  });

  try {
    const manifestResponse = await fetch(
      `${server.url}/v1/destinations/dev/transport-source-manifests`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ transports: ['DEVK900001'] }),
      },
    );
    assert.strictEqual(manifestResponse.status, 200);
    const manifest = (await manifestResponse.json()) as {
      inventory: Array<{ uri?: string; name: string }>;
      entries: Array<{ head?: { sourceCapability?: string } }>;
    };
    const encodedManifest = JSON.stringify(manifest);
    assert.ok(!encodedManifest.includes('/sap/bc/adt/'));
    assert.deepStrictEqual(manifest.inventory, [
      {
        pgmid: 'LIMU',
        type: 'METH',
        name: 'ZCL_SAFE RUN',
        wbtype: 'CLAS',
        objFunc: '',
        sourceTransport: 'DEVK900001',
      },
    ]);
    assert.strictEqual(manifest.entries.length, 3);
    const sourceCapability = manifest.entries[0]?.head?.sourceCapability;
    assert.ok(sourceCapability);
    assert.deepStrictEqual(
      manifest.entries[1] as {
        changeKind?: string;
        diagnostic?: { code?: string };
      },
      {
        object: { pgmid: 'R3TR', type: 'DOMA', name: 'ZDOM_LEGACY_SNAPSHOT' },
        component: { id: 'metadata' },
        sourceTransport: 'DEVK900001',
        changeKind: 'unsupported',
        exact: false,
        diagnostic: {
          code: 'SOURCE_COMPONENTS_UNAVAILABLE',
          message: 'The object metadata exposes no source component.',
        },
      },
    );
    assert.deepStrictEqual(
      manifest.entries[2] as {
        diagnostic?: {
          details?: { object?: string; subtypes?: readonly string[] };
        };
      },
      {
        object: { pgmid: 'R3TR', type: 'PROG', name: 'ZDEMO_INCL_01' },
        component: { id: 'object' },
        sourceTransport: 'DEVK900001',
        changeKind: 'ambiguous',
        exact: false,
        diagnostic: {
          code: 'REPOSITORY_OBJECT_SUBTYPE_CONFLICT',
          message:
            'Transport evidence resolves one repository object to conflicting explicit subtypes.',
          details: {
            object: 'R3TR/PROG/ZDEMO_INCL_01',
            subtypes: ['PROG/I', 'PROG/P'],
          },
        },
      },
    );

    const readResponse = await fetch(
      `${server.url}/v1/destinations/dev/source-versions:read`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sourceCapability, maxBytes: 128 }),
      },
    );
    assert.strictEqual(readResponse.status, 200);
    assert.deepStrictEqual(await readResponse.json(), {
      bytes: Buffer.byteLength('CLASS zcl_safe DEFINITION.', 'utf8'),
      source: 'CLASS zcl_safe DEFINITION.',
    });

    const crossDestinationResponse = await fetch(
      `${server.url}/v1/destinations/prod/source-versions:read`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sourceCapability, maxBytes: 128 }),
      },
    );
    assert.strictEqual(crossDestinationResponse.status, 404);
    assert.strictEqual(immutableReads, 1);

    const tooLargeResponse = await fetch(
      `${server.url}/v1/destinations/dev/source-versions:read`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sourceCapability, maxBytes: 1 }),
      },
    );
    assert.strictEqual(tooLargeResponse.status, 413);
    assert.ok(
      !JSON.stringify(await tooLargeResponse.json()).includes(sourceUri),
    );
    assert.strictEqual(immutableReads, 2);
  } finally {
    await server.close();
  }
});

test('coalesces pending readiness checks without caching a settled result', async () => {
  let calls = 0;
  const server = await startTestAdtServer({
    operations,
    host: '127.0.0.1',
    port: 0,
    readinessProbe: async () => {
      calls++;
      await new Promise((resolve) => setTimeout(resolve, 50));
    },
  });
  try {
    const responses = await Promise.all(
      Array.from({ length: 3 }, () => fetch(`${server.url}/readyz`)),
    );
    assert.deepStrictEqual(
      responses.map((response) => response.status),
      [200, 200, 200],
    );
    assert.strictEqual(calls, 1);
    assert.strictEqual((await fetch(`${server.url}/readyz`)).status, 200);
    assert.strictEqual(calls, 2);
  } finally {
    await server.close();
  }
});

test('one disconnected caller does not cancel the shared readiness check', async () => {
  let started!: () => void;
  const running = new Promise<void>((resolve) => {
    started = resolve;
  });
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  let probeSignal: AbortSignal | undefined;
  const createServer = vi.spyOn(http, 'createServer');
  let server: Awaited<ReturnType<typeof startTestAdtServer>>;
  let listener: http.Server;
  try {
    server = await startTestAdtServer({
      operations,
      host: '127.0.0.1',
      port: 0,
      readinessProbe: async (signal) => {
        calls++;
        probeSignal = signal;
        started();
        await new Promise<void>((resolve, reject) => {
          const onAbort = () => reject(new Error('Aborted'));
          signal.addEventListener('abort', onAbort, { once: true });
          void released.then(() => {
            signal.removeEventListener('abort', onAbort);
            resolve();
          });
        });
      },
    });
    listener = createServer.mock.results[0].value as http.Server;
  } finally {
    createServer.mockRestore();
  }
  try {
    const disconnected = new Promise<void>((resolve) => {
      listener.once('request', (request) => {
        request.socket.once('close', () => resolve());
      });
    });
    const abandoned = http.get(`${server.url}/readyz`);
    abandoned.on('error', () => undefined);
    await running;
    const survivingArrived = new Promise<void>((resolve) => {
      listener.once('request', () => resolve());
    });
    const surviving = fetch(`${server.url}/readyz`);
    await survivingArrived;
    abandoned.destroy();
    await disconnected;
    assert.strictEqual(probeSignal?.aborted, false);
    release();
    assert.strictEqual((await surviving).status, 200);
    assert.strictEqual(calls, 1);
  } finally {
    release();
    await server.close();
  }
});

test.each([0, -1, NaN, Infinity, 2_147_483_648])(
  'rejects readiness deadline %s before accessing MCP resources',
  async (readinessTimeoutMs) => {
    let mcpAccesses = 0;
    await assert.rejects(
      () =>
        startAdtServer({
          operations,
          readinessTimeoutMs,
          readinessProbe: async () => undefined,
          get mcp() {
            mcpAccesses++;
            throw new Error('MCP resource allocation reached');
          },
        }),
      /readinessTimeoutMs/u,
    );
    assert.strictEqual(mcpAccesses, 0);
  },
);

test('reports a shared deadline failure once with only a safe reason and rechecks after settlement', async () => {
  const reports: unknown[][] = [];
  let calls = 0;
  const server = await startTestAdtServer({
    operations,
    host: '127.0.0.1',
    port: 0,
    readinessTimeoutMs: 100,
    readinessProbe: async () => {
      calls++;
      await new Promise<void>(() => undefined);
    },
    onReadinessFailure: (...args) => {
      reports.push(args);
    },
  });
  try {
    const responses = await Promise.all(
      Array.from({ length: 3 }, () => fetch(`${server.url}/readyz`)),
    );
    assert.deepStrictEqual(
      responses.map((response) => response.status),
      [503, 503, 503],
    );
    assert.deepStrictEqual(reports, [['timeout']]);
    assert.strictEqual(calls, 1);
    assert.strictEqual((await fetch(`${server.url}/readyz`)).status, 503);
    assert.deepStrictEqual(reports, [['timeout'], ['timeout']]);
    assert.strictEqual(calls, 2);
  } finally {
    await server.close();
  }
});

test.each(['sync', 'async'])(
  'safe readiness reporting isolates %s reporter errors and never discloses probe secrets',
  async (mode) => {
    const reports: unknown[][] = [];
    const probeErrorMessage = `authorization=${randomUUID()} https://private.invalid/destination`;
    const server = await startTestAdtServer({
      operations,
      host: '127.0.0.1',
      port: 0,
      readinessProbe: async () => {
        throw new Error(probeErrorMessage);
      },
      onReadinessFailure: (...args) => {
        reports.push(args);
        if (mode === 'async') {
          return Promise.reject(new Error('reporter secret'));
        }
        throw new Error('reporter secret');
      },
    });
    try {
      const ready = await fetch(`${server.url}/readyz`);
      assert.strictEqual(ready.status, 503);
      assert.deepStrictEqual(await ready.json(), { status: 'not ready' });
      assert.deepStrictEqual(reports, [['probe_failed']]);
      assert.strictEqual(
        JSON.stringify(reports).includes(probeErrorMessage),
        false,
      );
      await new Promise((resolve) => setImmediate(resolve));
      assert.strictEqual((await fetch(`${server.url}/healthz`)).status, 200);
    } finally {
      await server.close();
    }
  },
);
