import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { WriteSafetyPolicy } from '@abapify/adt-services';
import { createMcpServer } from '../src/lib/server';
import { registerToolDefinitions, registerTools } from '../src/lib/tools/index';
import {
  installWriteSafetyToolListProjection,
  writeSafetyServer,
} from '../src/lib/tools/write-safety';
import type { ToolContext } from '../src/lib/types';
import { createDestinationContextRegistry } from '../src/lib/session/destination-registry';
import type { McpRequestAccess } from '../src/lib/tools/scope-catalogue';

type ListedTool = Awaited<ReturnType<Client['listTools']>>['tools'][number];

function offlineContext(counting?: { calls: number }): ToolContext {
  return {
    getClient: () => {
      if (counting) counting.calls += 1;
      throw new Error('offline test must not create an ADT client');
    },
  };
}

function actionEnum(
  tools: readonly ListedTool[],
  name: string,
): readonly string[] | undefined {
  const tool = tools.find((candidate) => candidate.name === name);
  const action = tool?.inputSchema.properties?.action as
    { enum?: readonly string[] } | undefined;
  return action?.enum;
}

function toolNames(tools: readonly ListedTool[]): string[] {
  return tools.map((tool) => tool.name);
}

function errorCode(result: { content: unknown }): string {
  const content = result.content as Array<{ type: string; text: string }>;
  const body = JSON.parse(content[0]?.text ?? '{}') as {
    error?: { code?: string };
  };
  assert.equal(typeof body.error?.code, 'string');
  return body.error.code;
}

async function withClient(
  server: McpServer,
  check: (client: Client) => Promise<void>,
): Promise<void> {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({
    name: 'write-safety-projection-test',
    version: '1',
  });
  await client.connect(clientTransport);
  try {
    await check(client);
  } finally {
    await client.close();
    await server.close();
  }
}

async function listTools(server: McpServer): Promise<ListedTool[]> {
  let tools: ListedTool[] = [];
  await withClient(server, async (client) => {
    tools = (await client.listTools()).tools;
  });
  return tools;
}

function createOfflineMcpServer(
  writeSafetyPolicy: WriteSafetyPolicy,
  toolSurface: 'facade' | 'full' | 'both' = 'facade',
  counting?: { calls: number },
): McpServer {
  return createMcpServer({
    toolSurface,
    writeSafetyPolicy,
    clientFactory: () => {
      if (counting) counting.calls += 1;
      throw new Error('offline test must not create an ADT client');
    },
  });
}

function createRawServer(): McpServer {
  return new McpServer(
    { name: 'write-safety-projection-raw', version: '1' },
    { capabilities: { tools: {} } },
  );
}

function destinationRegistry() {
  return createDestinationContextRegistry({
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
}

function scopedQualityAccess(): McpRequestAccess {
  return {
    classes: ['server', 'safe_execute'],
    destinationKeys: ['tst-adt'],
    scoped: {
      tokenId: 'invocation-jti',
      principal: 'engineer@example.invalid',
      correlationId: 'scoped:execution:001',
      scopeId: '11111111-1111-4111-8111-111111111111',
      executionId: '22222222-2222-4222-8222-222222222222',
      systemSid: 'TST',
      resourceKeys: ['CLAS:ZCL_RELEASE_GATE'],
      toolNames: ['sap_quality'],
      operationClass: 'safe_execute',
      maxToolCalls: 1,
      safeExecutePolicy: {
        operationId: 'run_unit_tests',
        check: 'aunit',
        effectiveWithCoverage: false,
        effectiveCoverageFormat: null,
        maxDurationMs: 30_000,
        maxResultBytes: 1_024,
        maxFindings: 10,
        maxObjects: 1,
        maxTestClasses: 10,
        maxTestMethods: 100,
      },
      authorizationId: '33333333-3333-4333-8333-333333333333',
      authorizationToken: 'header.payload.signature',
    },
  };
}

describe('write-safety deny-action tools/list projection', () => {
  it('projects exact, prefix, read, and lifecycle denies in the default facade surface while preserving direct-call enforcement', async () => {
    const counting = { calls: 0 };
    const server = createOfflineMcpServer(
      {
        denyActions: [
          'sap_write.delete_object',
          'sap_admin.gcts_*',
          'sap_admin.connect',
          'sap_read.source',
        ],
      },
      'facade',
      counting,
    );

    await withClient(server, async (client) => {
      const tools = (await client.listTools()).tools;

      assert.deepEqual(actionEnum(tools, 'sap_write'), [
        'create_object_with_source',
        'update_source',
        'edit_method',
        'clone_object',
        'checkin_dry_run',
        'checkin_apply',
      ]);
      assert.deepEqual(actionEnum(tools, 'sap_read'), [
        'object',
        'object_structure',
        'package_overview',
        'system_info',
      ]);

      const adminActions = actionEnum(tools, 'sap_admin') ?? [];
      assert.equal(adminActions.includes('connect'), false);
      assert.equal(
        adminActions.some((action) => action.startsWith('gcts_')),
        false,
      );
      assert.equal(adminActions.includes('system_info'), true);
      assert.equal(adminActions.includes('certificates_upload'), true);

      const hiddenDirectCall = await client.callTool({
        name: 'sap_write',
        arguments: {
          action: 'delete_object',
          objectName: 'ZCL_EXAMPLE',
          objectType: 'CLAS',
          baseUrl: 'https://offline.invalid',
        },
      });
      assert.equal(hiddenDirectCall.isError, true);
      assert.equal(errorCode(hiddenDirectCall), 'WRITE_SAFETY_ACTION_DENIED');

      const hiddenReadCall = await client.callTool({
        name: 'sap_read',
        arguments: {
          action: 'source',
          objectName: 'ZCL_EXAMPLE',
          objectType: 'CLAS',
          baseUrl: 'https://offline.invalid',
        },
      });
      assert.equal(hiddenReadCall.isError, true);
      assert.equal(errorCode(hiddenReadCall), 'WRITE_SAFETY_ACTION_DENIED');
    });
    assert.equal(counting.calls, 0);
  });

  it('preserves unchanged facade tools byte-for-byte apart from the denied projections', async () => {
    const baselineTools = await listTools(
      createOfflineMcpServer({ denyActions: [] }, 'facade'),
    );
    const projectedTools = await listTools(
      createOfflineMcpServer(
        {
          denyActions: [
            'sap_write.delete_object',
            'sap_admin.gcts_*',
            'sap_read.source',
          ],
        },
        'facade',
      ),
    );

    assert.deepEqual(toolNames(projectedTools), toolNames(baselineTools));
    for (const unchanged of [
      'sap_search',
      'sap_navigate',
      'sap_quality',
      'sap_activate',
      'sap_transport',
    ] as const) {
      assert.deepEqual(
        projectedTools.find((tool) => tool.name === unchanged),
        baselineTools.find((tool) => tool.name === unchanged),
      );
    }
  });

  it('keeps empty denyActions discovery byte-equivalent to the unprojected registration baseline', async () => {
    const rawServer = createRawServer();
    registerToolDefinitions(rawServer, offlineContext(), 'facade');
    const baselineTools = await listTools(rawServer);

    const guardedTools = await listTools(
      createOfflineMcpServer({ denyActions: [] }, 'facade'),
    );

    assert.deepEqual(guardedTools, baselineTools);
    assert.equal(JSON.stringify(guardedTools), JSON.stringify(baselineTools));
  });

  it('hides operation-only fine-grained tools in explicit full direct registration and still denies direct calls authoritatively', async () => {
    const counting = { calls: 0 };
    const server = createRawServer();
    registerTools(
      server,
      offlineContext(counting),
      { denyActions: ['update_source', 'gcts_config.set'] },
      'full',
    );

    await withClient(server, async (client) => {
      const tools = (await client.listTools()).tools;
      assert.equal(toolNames(tools).includes('update_source'), false);
      assert.deepEqual(actionEnum(tools, 'gcts_config'), [
        'get',
        'unset',
        'list',
      ]);

      const hiddenDirectCall = await client.callTool({
        name: 'update_source',
        arguments: {
          objectName: 'ZCL_EXAMPLE',
          objectType: 'CLAS',
          sourceCode: 'CLASS zcl_example DEFINITION.\nENDCLASS.\n',
          baseUrl: 'https://offline.invalid',
        },
      });
      assert.equal(hiddenDirectCall.isError, true);
      assert.equal(errorCode(hiddenDirectCall), 'WRITE_SAFETY_ACTION_DENIED');
    });
    assert.equal(counting.calls, 0);
  });

  it('preserves embedding-owned tools outside ADT registration in direct composition', async () => {
    const baselineServer = createRawServer();
    baselineServer.tool('embedding_before', {}, async () => ({
      content: [{ type: 'text' as const, text: 'before' }],
    }));
    baselineServer.tool('embedding_after', {}, async () => ({
      content: [{ type: 'text' as const, text: 'after' }],
    }));
    const baselineTools = await listTools(baselineServer);

    const server = createRawServer();
    server.tool('embedding_before', {}, async () => ({
      content: [{ type: 'text' as const, text: 'before' }],
    }));
    registerTools(
      server,
      offlineContext(),
      { denyActions: ['update_source'] },
      'full',
    );
    server.tool('embedding_after', {}, async () => ({
      content: [{ type: 'text' as const, text: 'after' }],
    }));

    const tools = await listTools(server);
    for (const embeddingTool of ['embedding_before', 'embedding_after']) {
      assert.deepEqual(
        tools.find((tool) => tool.name === embeddingTool),
        baselineTools.find((tool) => tool.name === embeddingTool),
      );
    }
    assert.equal(toolNames(tools).includes('update_source'), false);
  });

  it('preserves a same-named embedding-owned tool outside low-level wrapper ownership', async () => {
    const server = createRawServer();
    server.tool('update_source', {}, async () => ({
      content: [{ type: 'text' as const, text: 'embedding-owned' }],
    }));
    const guarded = writeSafetyServer(server, {
      denyActions: ['update_source'],
    });

    await withClient(guarded, async (client) => {
      const tools = (await client.listTools()).tools;
      assert.ok(toolNames(tools).includes('update_source'));

      const directCall = await client.callTool({
        name: 'update_source',
        arguments: {},
      });
      assert.equal(directCall.isError, undefined);
      assert.deepEqual(directCall.content[0], {
        type: 'text',
        text: 'embedding-owned',
      });
    });
  });

  it('treats an unregistered catalogued rule as a defensive projection no-op only in low-level composition', async () => {
    const server = createRawServer();
    const guarded = writeSafetyServer(server, {
      denyActions: ['update_source'],
    });
    guarded.tool('embedding_action', {}, async () => ({
      content: [{ type: 'text' as const, text: 'embedding-owned' }],
    }));

    await withClient(guarded, async (client) => {
      const tools = (await client.listTools()).tools;
      assert.deepEqual(toolNames(tools), ['embedding_action']);
    });
  });

  it('keeps facade and fine-grained delete_object identities distinct in explicit both mode', async () => {
    const tools = await listTools(
      createOfflineMcpServer(
        { denyActions: ['sap_write.delete_object'] },
        'both',
      ),
    );

    assert.ok(
      tools.some((tool) => tool.name === 'delete_object'),
      'the fine-grained operation remains advertised because only the facade action identity is denied',
    );
    assert.deepEqual(actionEnum(tools, 'sap_write'), [
      'create_object_with_source',
      'update_source',
      'edit_method',
      'clone_object',
      'checkin_dry_run',
      'checkin_apply',
    ]);
  });

  it('fails loudly when the non-destination list projection is installed before write-safety registration tracking', () => {
    assert.throws(
      () => installWriteSafetyToolListProjection(createRawServer()),
      /Write-safety MCP tool inventory is not initialized/,
    );
  });

  it('accepts explicit projection installation on the write-safety server wrapper', () => {
    const guarded = writeSafetyServer(createRawServer(), {
      denyActions: ['update_source'],
    });

    assert.doesNotThrow(() => installWriteSafetyToolListProjection(guarded));
  });

  it('fails closed instead of nesting write-safety server wrappers', () => {
    const guarded = writeSafetyServer(createRawServer(), { denyActions: [] });

    assert.throws(
      () => writeSafetyServer(guarded, { denyActions: ['update_source'] }),
      /must not be nested or repeated/,
    );
  });

  it('installs discovery projection at the serving boundary for direct writeSafetyServer embeddings', async () => {
    const server = createRawServer();
    const guarded = writeSafetyServer(server, {
      denyActions: ['update_source'],
    });
    let handlerCalls = 0;
    guarded.tool('update_source', {}, async () => {
      handlerCalls += 1;
      return { content: [{ type: 'text' as const, text: 'unexpected' }] };
    });

    await withClient(guarded, async (client) => {
      const tools = (await client.listTools()).tools;
      assert.deepEqual(toolNames(tools), []);

      const hiddenDirectCall = await client.callTool({
        name: 'update_source',
        arguments: {},
      });
      assert.equal(hiddenDirectCall.isError, true);
      assert.equal(errorCode(hiddenDirectCall), 'WRITE_SAFETY_ACTION_DENIED');
    });
    assert.equal(handlerCalls, 0);
  });

  it('composes write-safety pruning with destination read/class projection and keeps direct lifecycle denial authoritative', async () => {
    const destinations = destinationRegistry();
    const server = createMcpServer({
      toolSurface: 'facade',
      destinationRegistry: destinations,
      requestAccess: () => ({ classes: ['read'], destinationKeys: ['dev'] }),
      writeSafetyPolicy: {
        denyActions: ['sap_admin.connect', 'sap_admin.gcts_*'],
      },
      clientFactory: () => {
        throw new Error('offline destination test must not create a client');
      },
    });

    try {
      await withClient(server, async (client) => {
        const tools = (await client.listTools()).tools;
        assert.deepEqual(actionEnum(tools, 'sap_admin'), [
          'disconnect',
          'system_info',
          'discovery',
          'flp_list_catalogs',
          'flp_list_groups',
          'flp_list_tiles',
          'flp_get_tile',
          'certificates_list_pses',
          'certificates_list',
        ]);
        assert.equal(
          toolNames(tools).includes('sap_write'),
          false,
          'read-only destination class filtering still hides the write-only facade',
        );

        const hiddenDirectCall = await client.callTool({
          name: 'sap_admin',
          arguments: { destination: 'dev', action: 'connect' },
        });
        assert.equal(hiddenDirectCall.isError, true);
        assert.equal(errorCode(hiddenDirectCall), 'WRITE_SAFETY_ACTION_DENIED');
      });
    } finally {
      await destinations.shutdown();
    }
  });

  it('composes write-safety pruning with signed safe-execute projection and does not consume a grant for a hidden direct call', async () => {
    const controlDestinations = destinationRegistry();
    const controlServer = createMcpServer({
      toolSurface: 'facade',
      destinationRegistry: controlDestinations,
      requestAccess: scopedQualityAccess,
      consumeExecutionAuthorization: async () => true,
      reportExecutionOutcome: async () => true,
      executeWithDeadline: async ({ operation }) => await operation(),
      writeSafetyPolicy: { denyActions: [] },
      clientFactory: () => {
        throw new Error('offline destination test must not create a client');
      },
    });

    let consumes = 0;
    const destinations = destinationRegistry();
    const server = createMcpServer({
      toolSurface: 'facade',
      destinationRegistry: destinations,
      requestAccess: scopedQualityAccess,
      consumeExecutionAuthorization: async () => {
        consumes += 1;
        return true;
      },
      reportExecutionOutcome: async () => true,
      executeWithDeadline: async ({ operation }) => await operation(),
      writeSafetyPolicy: { denyActions: ['sap_quality.unit_tests'] },
      clientFactory: () => {
        throw new Error('offline destination test must not create a client');
      },
    });

    try {
      await withClient(controlServer, async (client) => {
        const controlTools = (await client.listTools()).tools;
        assert.deepEqual(actionEnum(controlTools, 'sap_quality'), [
          'unit_tests',
        ]);
      });

      await withClient(server, async (client) => {
        const tools = (await client.listTools()).tools;
        assert.equal(
          toolNames(tools).includes('sap_quality'),
          false,
          'the only access-visible safe-execute action is denied, so the dynamic tool is omitted',
        );

        const hiddenDirectCall = await client.callTool({
          name: 'sap_quality',
          arguments: {
            destination: 'tst-adt',
            action: 'unit_tests',
            objectType: 'CLAS',
            objectName: 'ZCL_RELEASE_GATE',
            withCoverage: false,
          },
        });
        assert.equal(hiddenDirectCall.isError, true);
        assert.equal(errorCode(hiddenDirectCall), 'WRITE_SAFETY_ACTION_DENIED');
      });
      assert.equal(consumes, 0);
    } finally {
      await controlDestinations.shutdown();
      await destinations.shutdown();
    }
  });
});
