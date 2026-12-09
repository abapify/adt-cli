import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMockAdtServer, type MockAdtServer } from '@abapify/adt-fixtures';
import { createAdtClient, type AdtClient } from '@abapify/adt-client';
import { createMcpServer } from '../src/lib/server';
import { WRITE_ENABLED_TEST_POLICY } from './write-policy';
import type { ConnectionParams } from '../src/lib/types';

let mockAdt: MockAdtServer;
let port: number;
let client: Client;
let mcpServer: ReturnType<typeof createMcpServer>;
const password = randomBytes(16).toString('hex');

function connArgs(): Record<string, string> {
  return {
    baseUrl: `http://localhost:${port}`,
    username: 'DEVELOPER',
    password,
    client: '100',
  };
}

async function callToolOn(
  mcpClient: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<{ json: unknown; raw: { isError?: boolean; content: unknown } }> {
  const result = await mcpClient.callTool({ name, arguments: args });
  const text = (
    result.content as Array<{ type: string; text: string }> | undefined
  )?.[0]?.text;
  try {
    return { json: JSON.parse(text ?? ''), raw: result };
  } catch {
    return { json: text, raw: result };
  }
}

async function callTool(
  name: string,
  args: Record<string, unknown>,
): Promise<{ json: unknown; raw: { isError?: boolean; content: unknown } }> {
  return callToolOn(client, name, args);
}

async function connectWriteEnabledClient(
  toolSurface: 'facade' | 'both',
  name: string,
): Promise<{ server: ReturnType<typeof createMcpServer>; client: Client }> {
  const server = createMcpServer({
    toolSurface,
    writeSafetyPolicy: WRITE_ENABLED_TEST_POLICY,
    clientFactory: (params: ConnectionParams): AdtClient =>
      createAdtClient({
        baseUrl: params.baseUrl,
        username: params.username ?? '',
        password: params.password ?? '',
        client: params.client,
      }),
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const client = new Client({ name, version: '1' });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { server, client };
}

async function parity(
  fineTool: string,
  fineArgs: Record<string, unknown>,
  facadeArgs: Record<string, unknown>,
): Promise<void> {
  const fine = await callTool(fineTool, { ...connArgs(), ...fineArgs });
  const facade = await callTool('sap_transport', {
    ...connArgs(),
    ...facadeArgs,
  });
  assert.equal(facade.raw.isError, fine.raw.isError);
  assert.deepEqual(facade.json, fine.json);
}

function assertTransportLockUpdateUnlockOrder(transport: string): void {
  const objectPath = `/sap/bc/adt/cts/transportrequests/${transport}`;
  const requests = mockAdt.requests.filter((request) =>
    request.url.includes(objectPath),
  );
  const lockIndex = requests.findIndex(
    (request) =>
      request.method === 'POST' && request.url.includes('_action=LOCK'),
  );
  const updateIndex = requests.findIndex((request) => request.method === 'PUT');
  const unlockIndex = requests.findIndex(
    (request) =>
      request.method === 'POST' && request.url.includes('_action=UNLOCK'),
  );
  const postLockReadIndex = requests.findIndex(
    (request, index) =>
      index > lockIndex && index < updateIndex && request.method === 'GET',
  );
  assert.ok(lockIndex >= 0, JSON.stringify(requests));
  assert.ok(updateIndex > lockIndex, JSON.stringify(requests));
  assert.ok(postLockReadIndex > lockIndex, JSON.stringify(requests));
  assert.ok(postLockReadIndex < updateIndex, JSON.stringify(requests));
  assert.ok(unlockIndex > updateIndex, JSON.stringify(requests));
  const updateHandle = /[?&]lockHandle=([^&]+)/.exec(
    requests[updateIndex]?.url ?? '',
  )?.[1];
  const unlockHandle = /[?&]lockHandle=([^&]+)/.exec(
    requests[unlockIndex]?.url ?? '',
  )?.[1];
  assert.ok(updateHandle);
  assert.equal(updateHandle, unlockHandle);
}

describe('sap_transport canonical facade integration', () => {
  beforeAll(async () => {
    mockAdt = createMockAdtServer();
    port = (await mockAdt.start()).port;
    mcpServer = createMcpServer({
      toolSurface: 'both',
      writeSafetyPolicy: {},
      clientFactory: (params: ConnectionParams): AdtClient =>
        createAdtClient({
          baseUrl: params.baseUrl,
          username: params.username ?? '',
          password: params.password ?? '',
          client: params.client,
        }),
    });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await mcpServer.connect(serverTransport);
    client = new Client({ name: 'transport-facade-test', version: '1' });
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    await client.close().catch(() => undefined);
    await mcpServer.close().catch(() => undefined);
    await mockAdt.stop();
  });

  it('dispatches inspect_current with the deterministic composite shape', async () => {
    const result = await callTool('sap_transport', {
      ...connArgs(),
      action: 'inspect_current',
    });
    assert.notEqual(result.raw.isError, true, String(result.json));
    const payload = result.json as {
      selection: Record<string, unknown>;
      matchCount: number;
      transport: string;
      header: { number: string };
      objects: {
        transports: string[];
        filter: Record<string, unknown>;
        objects: unknown[];
      };
    };
    assert.deepEqual(Object.keys(payload), [
      'selection',
      'matchCount',
      'transport',
      'header',
      'objects',
    ]);
    assert.deepEqual(payload.selection, {
      owner: 'DEVELOPER',
      trfunction: 'K',
      status: 'D',
      ownerSource: 'current_user',
    });
    assert.equal(payload.matchCount, 1);
    assert.equal(payload.transport, 'DEVK900001');
    assert.equal(payload.header.number, 'DEVK900001');
    assert.deepEqual(payload.objects.transports, ['DEVK900001']);
    assert.deepEqual(payload.objects.filter, {
      obj_func: '*',
      pgmid: '*',
      type: '*',
    });
    assert.ok(payload.objects.objects.length > 0);
  });

  it('dispatches list with output parity to cts_list_transports', async () => {
    await parity('cts_list_transports', {}, { action: 'list' });
    await parity(
      'cts_list_transports',
      { maxResults: 1 },
      { action: 'list', maxResults: 1 },
    );
  });

  it('dispatches inspect with output parity to cts_get_transport', async () => {
    await parity(
      'cts_get_transport',
      { transport: 'DEVK900001' },
      { action: 'inspect', transport: 'DEVK900001' },
    );
  });

  it('dispatches objects with output parity to cts_transport_objects', async () => {
    await parity(
      'cts_transport_objects',
      { transport: 'DEVK900001' },
      { action: 'objects', transport: 'DEVK900001' },
    );
    await parity(
      'cts_transport_objects',
      {
        transport: 'DEVK900001',
        objFunc: 'D,K',
        pgmid: 'R3TR,LIMU',
        type: 'clas,tabl',
        alsoTransports: ['DEVK900001'],
      },
      {
        action: 'objects',
        transport: 'DEVK900001',
        objFunc: 'D,K',
        pgmid: 'R3TR,LIMU',
        type: 'clas,tabl',
        alsoTransports: ['DEVK900001'],
      },
    );
  });

  it('treats comma-only object selectors as no filter', async () => {
    for (const field of ['objFunc', 'pgmid', 'type'] as const) {
      const result = await callTool('sap_transport', {
        ...connArgs(),
        action: 'objects',
        transport: 'DEVK900001',
        [field]: ', ',
      });
      assert.notEqual(result.raw.isError, true);
      const payload = result.json as {
        filter: Record<string, unknown>;
      };
      assert.equal(
        payload.filter[field === 'objFunc' ? 'obj_func' : field],
        '*',
      );
    }
  });

  it('dispatches metadata with output parity to cts_transport_metadata', async () => {
    await parity(
      'cts_transport_metadata',
      { transport: 'DEVK900001' },
      { action: 'metadata', transport: 'DEVK900001' },
    );
    await parity(
      'cts_transport_metadata',
      { transport: 'DEVK900002' },
      { action: 'metadata', transport: 'DEVK900002' },
    );
  });

  it('dispatches create_task through the shared lifecycle result shape', async () => {
    const { server: writeServer, client: writeClient } =
      await connectWriteEnabledClient('both', 'transport-create-task-test');
    try {
      const facade = await callToolOn(writeClient, 'sap_transport', {
        ...connArgs(),
        action: 'create_task',
        transport: 'DEVK900001',
        owner: 'NEWOWNER',
      });
      assert.notEqual(facade.raw.isError, true, String(facade.json));
      assert.deepEqual(facade.json, {
        status: 'created',
        transport: 'DEVK900001',
        task: 'DEVK900004',
        owner: 'NEWOWNER',
      });
      assert.deepEqual(Object.keys(facade.json as Record<string, unknown>), [
        'status',
        'transport',
        'task',
        'owner',
      ]);

      await mockAdt.reset();
      const fine = await callToolOn(writeClient, 'cts_create_task', {
        ...connArgs(),
        transport: 'DEVK900001',
        owner: 'NEWOWNER',
      });
      assert.notEqual(fine.raw.isError, true, String(fine.json));
      assert.deepEqual(facade.json, fine.json);
    } finally {
      await writeClient.close().catch(() => undefined);
      await writeServer.close().catch(() => undefined);
      await mockAdt.reset();
    }
  });

  it('dispatches create_request_with_task through the exact CLI-compatible shape', async () => {
    const { server: writeServer, client: writeClient } =
      await connectWriteEnabledClient('both', 'transport-create-request-test');
    try {
      const result = await callToolOn(writeClient, 'sap_transport', {
        ...connArgs(),
        action: 'create_request_with_task',
        description: 'Composite facade transport',
        type: 'K',
        target: 'LOCAL',
        project: 'PROJ',
        owner: 'JOHN.DOE',
      });
      assert.notEqual(result.raw.isError, true, String(result.json));
      assert.deepEqual(result.json, {
        transport: 'DEVK900099',
        description: 'Composite facade transport',
        type: 'RQRQ',
        target: 'LOCAL',
        owner: 'TESTUSER',
        status: 'Modifiable',
        tasks: [{ number: 'DEVK900100', owner: 'JOHN.DOE' }],
      });
      assert.deepEqual(Object.keys(result.json as Record<string, unknown>), [
        'transport',
        'description',
        'type',
        'target',
        'owner',
        'status',
        'tasks',
      ]);
      assert.deepEqual(
        Object.keys(
          (result.json as { tasks: Record<string, unknown>[] }).tasks[0]!,
        ),
        ['number', 'owner'],
      );
    } finally {
      await writeClient.close().catch(() => undefined);
      await writeServer.close().catch(() => undefined);
      await mockAdt.reset();
    }
  });

  it('updates the created transport fixture without corrupting XML-escaped metadata', async () => {
    const { server: writeServer, client: writeClient } =
      await connectWriteEnabledClient('both', 'transport-update-created-test');
    try {
      const created = await callToolOn(writeClient, 'sap_transport', {
        ...connArgs(),
        action: 'create_request_with_task',
        description: 'A & B transport',
        target: 'LOCAL',
        owner: 'JOHN.DOE',
      });
      assert.notEqual(created.raw.isError, true, String(created.json));
      assert.equal(
        (created.json as { description?: unknown }).description,
        'A & B transport',
      );

      const updated = await callToolOn(writeClient, 'sap_transport', {
        ...connArgs(),
        action: 'update',
        transport: 'DEVK900099',
        description: 'Created transport update',
      });
      assert.notEqual(updated.raw.isError, true, String(updated.json));
      assert.deepEqual(updated.json, {
        status: 'updated',
        transport: 'DEVK900099',
        description: 'Created transport update',
      });

      const readback = await callToolOn(writeClient, 'cts_get_transport', {
        ...connArgs(),
        transport: 'DEVK900099',
      });
      assert.notEqual(readback.raw.isError, true, String(readback.json));
      assert.equal(
        (readback.json as { desc?: unknown }).desc,
        'Created transport update',
      );
    } finally {
      await writeClient.close().catch(() => undefined);
      await writeServer.close().catch(() => undefined);
      await mockAdt.reset();
    }
  });

  it('dispatches release through the shared lifecycle result shape', async () => {
    const { server: writeServer, client: writeClient } =
      await connectWriteEnabledClient('both', 'transport-release-test');
    try {
      const facade = await callToolOn(writeClient, 'sap_transport', {
        ...connArgs(),
        action: 'release',
        transport: 'DEVK900001',
      });
      assert.notEqual(facade.raw.isError, true, String(facade.json));
      assert.deepEqual(facade.json, {
        status: 'released',
        transport: 'DEVK900001',
        releaseAll: false,
        result: { success: true },
      });
      assert.deepEqual(Object.keys(facade.json as Record<string, unknown>), [
        'status',
        'transport',
        'releaseAll',
        'result',
      ]);

      await mockAdt.reset();
      const fine = await callToolOn(writeClient, 'cts_release_transport', {
        ...connArgs(),
        transport: 'DEVK900001',
      });
      assert.notEqual(fine.raw.isError, true, String(fine.json));
      assert.deepEqual(facade.json, fine.json);
    } finally {
      await writeClient.close().catch(() => undefined);
      await writeServer.close().catch(() => undefined);
      await mockAdt.reset();
    }
  });

  it('dispatches reassign through the shared lifecycle result shape', async () => {
    const { server: writeServer, client: writeClient } =
      await connectWriteEnabledClient('both', 'transport-reassign-test');
    try {
      const facade = await callToolOn(writeClient, 'sap_transport', {
        ...connArgs(),
        action: 'reassign',
        transport: 'DEVK900001',
        newOwner: 'NEWOWNER',
      });
      assert.notEqual(facade.raw.isError, true, String(facade.json));
      assert.deepEqual(facade.json, {
        status: 'reassigned',
        transport: 'DEVK900001',
        previousOwner: 'DEVELOPER',
        newOwner: 'NEWOWNER',
        recursive: false,
      });
      assert.deepEqual(Object.keys(facade.json as Record<string, unknown>), [
        'status',
        'transport',
        'previousOwner',
        'newOwner',
        'recursive',
      ]);

      await mockAdt.reset();
      const fine = await callToolOn(writeClient, 'cts_reassign_transport', {
        ...connArgs(),
        transportNumber: 'DEVK900001',
        targetUser: 'NEWOWNER',
      });
      assert.notEqual(fine.raw.isError, true, String(fine.json));
      assert.deepEqual(facade.json, fine.json);
    } finally {
      await writeClient.close().catch(() => undefined);
      await writeServer.close().catch(() => undefined);
      await mockAdt.reset();
    }
  });

  it('dispatches update through the shared lifecycle result shape', async () => {
    const { server: writeServer, client: writeClient } =
      await connectWriteEnabledClient('both', 'transport-update-test');
    try {
      const cases = [
        {
          input: { description: 'Facade updated description' },
          expected: {
            status: 'updated',
            transport: 'DEVK900001',
            description: 'Facade updated description',
          },
        },
        {
          input: { target: 'QAS' },
          expected: {
            status: 'updated',
            transport: 'DEVK900001',
            target: 'QAS',
          },
        },
        {
          input: {
            description: 'Project update',
            target: 'PRD',
            project: 'CTS_PROJECT',
          },
          expected: {
            status: 'updated',
            transport: 'DEVK900001',
            description: 'Project update',
            target: 'PRD',
            project: 'CTS_PROJECT',
          },
        },
      ] as const;

      for (const testCase of cases) {
        await mockAdt.reset();
        const facade = await callToolOn(writeClient, 'sap_transport', {
          ...connArgs(),
          action: 'update',
          transport: 'DEVK900001',
          ...testCase.input,
        });
        assert.notEqual(facade.raw.isError, true, String(facade.json));
        assert.deepEqual(facade.json, testCase.expected);
        assert.deepEqual(
          Object.keys(facade.json as Record<string, unknown>),
          Object.keys(testCase.expected),
        );
        assertTransportLockUpdateUnlockOrder('DEVK900001');
      }

      await mockAdt.reset();
      const input = {
        description: 'Shared update',
        target: 'QAS',
        project: 'CTS_PROJECT',
      };
      const facade = await callToolOn(writeClient, 'sap_transport', {
        ...connArgs(),
        action: 'update',
        transport: 'DEVK900001',
        ...input,
      });
      await mockAdt.reset();
      const fine = await callToolOn(writeClient, 'cts_update_transport', {
        ...connArgs(),
        transportNumber: 'DEVK900001',
        ...input,
      });
      assert.notEqual(facade.raw.isError, true, String(facade.json));
      assert.notEqual(fine.raw.isError, true, String(fine.json));
      assert.deepEqual(facade.json, fine.json);
    } finally {
      await writeClient.close().catch(() => undefined);
      await writeServer.close().catch(() => undefined);
      await mockAdt.reset();
    }
  });

  it('dispatches delete through the shared lifecycle result shape with stateful DELETE evidence', async () => {
    const { server: writeServer, client: writeClient } =
      await connectWriteEnabledClient('both', 'transport-delete-test');
    try {
      await mockAdt.reset();
      const facade = await callToolOn(writeClient, 'sap_transport', {
        ...connArgs(),
        action: 'delete',
        transport: 'DEVK900001',
      });
      assert.notEqual(facade.raw.isError, true, String(facade.json));
      assert.deepEqual(facade.json, {
        status: 'deleted',
        transport: 'DEVK900001',
      });
      assert.deepEqual(Object.keys(facade.json as Record<string, unknown>), [
        'status',
        'transport',
      ]);

      const deleteRequests = mockAdt.requests.filter(
        (request) =>
          request.method === 'DELETE' &&
          request.url.startsWith(
            '/sap/bc/adt/cts/transportrequests/DEVK900001',
          ),
      );
      assert.equal(deleteRequests.length, 1, JSON.stringify(mockAdt.requests));

      const readback = await callToolOn(writeClient, 'cts_get_transport', {
        ...connArgs(),
        transport: 'DEVK900001',
      });
      assert.equal(
        readback.raw.isError,
        true,
        'deleted transport must not read back as present',
      );

      await mockAdt.reset();
      const fine = await callToolOn(writeClient, 'cts_delete_transport', {
        ...connArgs(),
        transport: 'DEVK900001',
      });
      assert.notEqual(fine.raw.isError, true, String(fine.json));
      assert.deepEqual(facade.json, fine.json);
    } finally {
      await writeClient.close().catch(() => undefined);
      await writeServer.close().catch(() => undefined);
      await mockAdt.reset();
    }
  });

  it('passes explicit recursive false and true through the shared reassign semantics', async () => {
    const { server: writeServer, client: writeClient } =
      await connectWriteEnabledClient(
        'both',
        'transport-reassign-recursive-test',
      );
    try {
      for (const recursive of [false, true] as const) {
        await mockAdt.reset();
        const result = await callToolOn(writeClient, 'sap_transport', {
          ...connArgs(),
          action: 'reassign',
          transport: 'DEVK900001',
          newOwner: 'NEWOWNER',
          recursive,
        });
        assert.notEqual(result.raw.isError, true, String(result.json));
        assert.deepEqual(result.json, {
          status: 'reassigned',
          transport: 'DEVK900001',
          previousOwner: 'DEVELOPER',
          newOwner: 'NEWOWNER',
          recursive,
        });

        const readback = await callToolOn(writeClient, 'cts_get_transport', {
          ...connArgs(),
          transport: 'DEVK900001',
        });
        assert.notEqual(readback.raw.isError, true, String(readback.json));
        const readbackPayload = readback.json as {
          owner?: string;
          tasks?: Array<{ number: string; owner?: string }>;
        };
        assert.equal(readbackPayload.owner, 'NEWOWNER');
        const taskOwners = Object.fromEntries(
          (readbackPayload.tasks ?? []).map((task) => [
            task.number,
            task.owner,
          ]),
        );
        assert.equal(
          taskOwners.DEVK900002,
          recursive ? 'NEWOWNER' : 'DEVELOPER',
        );
        assert.equal(taskOwners.DEVK900003, 'DEVELOPER2');
      }
    } finally {
      await writeClient.close().catch(() => undefined);
      await writeServer.close().catch(() => undefined);
      await mockAdt.reset();
    }
  });

  it('passes explicit releaseAll false and true through the shared service semantics', async () => {
    const { server: writeServer, client: writeClient } =
      await connectWriteEnabledClient('facade', 'transport-release-all-test');
    try {
      for (const releaseAll of [false, true] as const) {
        await mockAdt.reset();
        const result = await callToolOn(writeClient, 'sap_transport', {
          ...connArgs(),
          action: 'release',
          transport: 'DEVK900001',
          releaseAll,
        });
        assert.notEqual(result.raw.isError, true, String(result.json));
        assert.deepEqual(result.json, {
          status: 'released',
          transport: 'DEVK900001',
          releaseAll,
          result: { success: true },
        });
      }
    } finally {
      await writeClient.close().catch(() => undefined);
      await writeServer.close().catch(() => undefined);
      await mockAdt.reset();
    }
  });

  it('preserves omitted-owner current-user behavior for create_request_with_task in typed fixtures', async () => {
    const { server: writeServer, client: writeClient } =
      await connectWriteEnabledClient('facade', 'transport-create-owner-test');
    try {
      const result = await callToolOn(writeClient, 'sap_transport', {
        ...connArgs(),
        action: 'create_request_with_task',
        description: 'Current user composite transport',
      });
      assert.notEqual(result.raw.isError, true, String(result.json));
      assert.deepEqual(
        (result.json as { tasks?: Array<{ owner: string }> }).tasks,
        [{ number: 'DEVK900100', owner: 'DEVELOPER' }],
      );
    } finally {
      await writeClient.close().catch(() => undefined);
      await writeServer.close().catch(() => undefined);
      await mockAdt.reset();
    }
  });

  it('accepts a dotted SAP owner for create_task', async () => {
    const { server: writeServer, client: writeClient } =
      await connectWriteEnabledClient('facade', 'transport-dotted-owner-test');
    try {
      const result = await callToolOn(writeClient, 'sap_transport', {
        ...connArgs(),
        action: 'create_task',
        transport: 'DEVK900001',
        owner: 'JOHN.DOE',
      });
      assert.notEqual(result.raw.isError, true, String(result.json));
      assert.equal((result.json as { owner?: string }).owner, 'JOHN.DOE');
    } finally {
      await writeClient.close().catch(() => undefined);
      await writeServer.close().catch(() => undefined);
      await mockAdt.reset();
    }
  });

  it('exposes exactly the implemented action enum in tools/list', async () => {
    const tools = await client.listTools();
    const transport = tools.tools.find((tool) => tool.name === 'sap_transport');
    assert.deepEqual(
      (transport?.inputSchema.properties?.action as { enum?: string[] })?.enum,
      [
        'inspect_current',
        'list',
        'inspect',
        'objects',
        'metadata',
        'create_task',
        'create_request_with_task',
        'release',
        'reassign',
        'update',
        'delete',
      ],
    );
  });

  it('runs valid read actions under the default read-only write-safety posture', async () => {
    for (const args of [
      { action: 'inspect_current' },
      { action: 'list' },
      { action: 'inspect', transport: 'DEVK900001' },
      { action: 'objects', transport: 'DEVK900001' },
      { action: 'metadata', transport: 'DEVK900001' },
    ]) {
      const result = await callTool('sap_transport', {
        ...connArgs(),
        ...args,
      });
      assert.notEqual(
        result.raw.isError,
        true,
        `${String(args.action)} should not be write-safety denied`,
      );
    }
  });
});

async function callFacadeWithoutClientResolution(
  args: Record<string, unknown>,
  writeSafetyPolicy: Parameters<
    typeof createMcpServer
  >[0]['writeSafetyPolicy'] = {},
): Promise<{
  result: { json: unknown; raw: { isError?: boolean; content: unknown } };
  clientFactoryCalls: number;
}> {
  let clientFactoryCalls = 0;
  const server = createMcpServer({
    toolSurface: 'facade',
    writeSafetyPolicy,
    clientFactory: () => {
      clientFactoryCalls++;
      throw new Error('client resolution must not happen');
    },
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const offlineClient = new Client({
    name: 'transport-validation-test',
    version: '1',
  });
  await server.connect(serverTransport);
  await offlineClient.connect(clientTransport);
  try {
    const result = await callToolOn(offlineClient, 'sap_transport', {
      baseUrl: 'http://offline.invalid',
      ...args,
    });
    return { result, clientFactoryCalls };
  } finally {
    await offlineClient.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}

function resultText(result: {
  json: unknown;
  raw: { isError?: boolean; content: unknown };
}): string {
  if (typeof result.json === 'string') return result.json;
  return JSON.stringify(result.json);
}

describe('sap_transport validation ordering', () => {
  it('rejects an unknown action before client resolution', async () => {
    let outcome: Awaited<ReturnType<typeof callFacadeWithoutClientResolution>>;
    try {
      outcome = await callFacadeWithoutClientResolution({
        action: 'not_a_transport_action',
      });
      assert.equal(outcome.result.raw.isError, true);
    } catch (error) {
      assert.match(String(error), /invalid|enum|action/iu);
      return;
    }
    assert.equal(outcome.clientFactoryCalls, 0);
  });

  it('rejects missing or empty transport before client resolution', async () => {
    for (const args of [
      { action: 'inspect' },
      { action: 'inspect', transport: '' },
      { action: 'inspect', transport: ' DEVK900001 ' },
      { action: 'objects' },
      { action: 'objects', transport: '   ' },
      { action: 'objects', transport: 'DEVK 900001' },
      { action: 'metadata' },
      { action: 'metadata', transport: '' },
      { action: 'metadata', transport: ' DEVK900001' },
      { action: 'inspect', transport: '..' },
      { action: 'inspect', transport: '../systeminformation' },
      { action: 'inspect', transport: '%2e%2e%2fsysteminformation' },
      { action: 'objects', transport: 'DEVK900001/../systeminformation' },
      { action: 'metadata', transport: 'DEVK900001?x=1' },
      { action: 'metadata', transport: 'DEVK900001#x' },
      { action: 'release' },
      { action: 'release', transport: '' },
      { action: 'release', transport: '   ' },
      { action: 'release', transport: ' DEVK900001 ' },
      { action: 'release', transport: '..' },
      { action: 'release', transport: '../systeminformation' },
      { action: 'release', transport: '%2e%2e%2fsysteminformation' },
      { action: 'release', transport: 'DEVK900001/../systeminformation' },
      { action: 'release', transport: 'DEVK900001?x=1' },
      { action: 'release', transport: 'DEVK900001#x' },
      { action: 'reassign', newOwner: 'NEWOWNER' },
      { action: 'reassign', transport: '', newOwner: 'NEWOWNER' },
      { action: 'reassign', transport: '   ', newOwner: 'NEWOWNER' },
      { action: 'reassign', transport: ' DEVK900001 ', newOwner: 'NEWOWNER' },
      { action: 'reassign', transport: '..', newOwner: 'NEWOWNER' },
      {
        action: 'reassign',
        transport: '../systeminformation',
        newOwner: 'NEWOWNER',
      },
      {
        action: 'reassign',
        transport: '%2e%2e%2fsysteminformation',
        newOwner: 'NEWOWNER',
      },
      {
        action: 'reassign',
        transport: 'DEVK900001/../systeminformation',
        newOwner: 'NEWOWNER',
      },
      { action: 'reassign', transport: 'DEVK900001?x=1', newOwner: 'NEWOWNER' },
      { action: 'reassign', transport: 'DEVK900001#x', newOwner: 'NEWOWNER' },
      { action: 'update', description: 'Updated' },
      { action: 'update', transport: '', description: 'Updated' },
      { action: 'update', transport: '   ', description: 'Updated' },
      { action: 'update', transport: ' DEVK900001 ', description: 'Updated' },
      { action: 'update', transport: '..', description: 'Updated' },
      {
        action: 'update',
        transport: '../systeminformation',
        description: 'Updated',
      },
      {
        action: 'update',
        transport: 'DEVK900001/../systeminformation',
        description: 'Updated',
      },
      { action: 'update', transport: 'DEVK900001?x=1', description: 'Updated' },
      { action: 'update', transport: 'DEVK900001#x', description: 'Updated' },
      { action: 'delete' },
      { action: 'delete', transport: '' },
      { action: 'delete', transport: '   ' },
      { action: 'delete', transport: ' DEVK900001 ' },
      { action: 'delete', transport: '..' },
      { action: 'delete', transport: '../systeminformation' },
      { action: 'delete', transport: '%2e%2e%2fsysteminformation' },
      { action: 'delete', transport: 'DEVK900001/../systeminformation' },
      { action: 'delete', transport: 'DEVK900001?x=1' },
      { action: 'delete', transport: 'DEVK900001#x' },
      { action: 'delete', transport: 42 },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(
          args,
          WRITE_ENABLED_TEST_POLICY,
        );
      assert.equal(result.raw.isError, true);
      assert.match(
        resultText(result),
        /Invalid sap_transport input|Input validation error/u,
      );
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects unsafe merged transport numbers before client resolution', async () => {
    for (const alsoTransports of [[' DEVK900002 '], ['../systeminformation']]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution({
          action: 'objects',
          transport: 'DEVK900001',
          alsoTransports,
        });
      assert.equal(result.raw.isError, true);
      assert.match(resultText(result), /Invalid sap_transport input/u);
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects transport and search filters for list before client resolution', async () => {
    for (const irrelevant of [
      { transport: 'DEVK900001' },
      { owner: 'DEVELOPER' },
      { status: 'D' },
      { trfunction: 'K' },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution({
          action: 'list',
          ...irrelevant,
        });
      assert.equal(result.raw.isError, true);
      assert.match(resultText(result), /action does not accept/u);
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects irrelevant union fields for every action before dispatch', async () => {
    const cases: Record<string, unknown>[] = [
      { action: 'inspect_current', transport: 'DEVK900001' },
      { action: 'inspect_current', maxResults: 1 },
      { action: 'inspect_current', objFunc: 'D' },
      { action: 'inspect_current', pgmid: 'R3TR' },
      { action: 'inspect_current', type: 'CLAS' },
      { action: 'inspect_current', alsoTransports: ['DEVK900001'] },
      { action: 'inspect_current', releaseAll: false },
      { action: 'inspect_current', newOwner: 'NEWOWNER' },
      { action: 'inspect_current', recursive: false },
      { action: 'list', releaseAll: false },
      { action: 'list', newOwner: 'NEWOWNER' },
      { action: 'list', recursive: true },
      { action: 'inspect', maxResults: 1, transport: 'DEVK900001' },
      { action: 'inspect', objFunc: 'D', transport: 'DEVK900001' },
      { action: 'inspect', releaseAll: true, transport: 'DEVK900001' },
      { action: 'inspect', newOwner: 'NEWOWNER', transport: 'DEVK900001' },
      { action: 'inspect', recursive: true, transport: 'DEVK900001' },
      { action: 'objects', maxResults: 1, transport: 'DEVK900001' },
      { action: 'objects', owner: 'DEVELOPER', transport: 'DEVK900001' },
      { action: 'objects', releaseAll: false, transport: 'DEVK900001' },
      { action: 'objects', newOwner: 'NEWOWNER', transport: 'DEVK900001' },
      { action: 'objects', recursive: false, transport: 'DEVK900001' },
      { action: 'metadata', type: 'CLAS', transport: 'DEVK900001' },
      {
        action: 'metadata',
        alsoTransports: ['DEVK900001'],
        transport: 'DEVK900001',
      },
      { action: 'metadata', releaseAll: true, transport: 'DEVK900001' },
      { action: 'metadata', newOwner: 'NEWOWNER', transport: 'DEVK900001' },
      { action: 'metadata', recursive: true, transport: 'DEVK900001' },
      { action: 'release', maxResults: 1, transport: 'DEVK900001' },
      { action: 'release', objFunc: 'D', transport: 'DEVK900001' },
      { action: 'release', pgmid: 'R3TR', transport: 'DEVK900001' },
      { action: 'release', type: 'CLAS', transport: 'DEVK900001' },
      {
        action: 'release',
        alsoTransports: ['DEVK900001'],
        transport: 'DEVK900001',
      },
      { action: 'release', owner: 'DEVELOPER', transport: 'DEVK900001' },
      { action: 'release', status: 'D', transport: 'DEVK900001' },
      { action: 'release', trfunction: 'K', transport: 'DEVK900001' },
      {
        action: 'release',
        description: 'transport description',
        transport: 'DEVK900001',
      },
      { action: 'release', target: 'TST', transport: 'DEVK900001' },
      { action: 'release', project: 'PROJ', transport: 'DEVK900001' },
    ];
    for (const args of cases) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(
          args,
          WRITE_ENABLED_TEST_POLICY,
        );
      assert.equal(result.raw.isError, true);
      assert.match(resultText(result), /action does not accept/u);
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects malformed inspect_current filters before client resolution', async () => {
    for (const malformed of [
      { owner: 'DEVELOPER,OTHER' },
      { owner: ' DEVELOPER' },
      { owner: '../USER' },
      { owner: 'USER..NAME' },
      { owner: 'USER%2F' },
      { trfunction: 'K,W' },
      { trfunction: 'Z' },
      { status: 'D,R' },
      { status: '?' },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution({
          action: 'inspect_current',
          ...malformed,
        });
      assert.equal(result.raw.isError, true);
      assert.match(resultText(result), /Invalid sap_transport input/u);
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects missing or malformed create_task transport and owner before client resolution', async () => {
    const malformedCases: Record<string, unknown>[] = [
      { action: 'create_task', owner: 'NEWOWNER' },
      { action: 'create_task', transport: '', owner: 'NEWOWNER' },
      { action: 'create_task', transport: '   ', owner: 'NEWOWNER' },
      { action: 'create_task', transport: ' DEVK900001', owner: 'NEWOWNER' },
      {
        action: 'create_task',
        transport: '../systeminformation',
        owner: 'NEWOWNER',
      },
      { action: 'create_task', transport: 'DEVK900001?x=1', owner: 'NEWOWNER' },
      { action: 'create_task', transport: 'DEVK900001#x', owner: 'NEWOWNER' },
      { action: 'create_task', transport: '%2e%2e%2f', owner: 'NEWOWNER' },
      { action: 'create_task', transport: 'DEVK900001' },
      { action: 'create_task', transport: 'DEVK900001', owner: '' },
      { action: 'create_task', transport: 'DEVK900001', owner: '   ' },
      { action: 'create_task', transport: 'DEVK900001', owner: '*' },
      {
        action: 'create_task',
        transport: 'DEVK900001',
        owner: 'NEWOWNER,OTHER',
      },
      { action: 'create_task', transport: 'DEVK900001', owner: ' NEWOWNER' },
      { action: 'create_task', transport: 'DEVK900001', owner: 'NEW OWNER' },
      { action: 'create_task', transport: 'DEVK900001', owner: 'NEWOWNER ' },
      { action: 'create_task', transport: 'DEVK900001', owner: '../USER' },
      { action: 'create_task', transport: 'DEVK900001', owner: 'USER?x=1' },
      { action: 'create_task', transport: 'DEVK900001', owner: 'USER#x' },
      { action: 'create_task', transport: 'DEVK900001', owner: 'USER%2F' },
      { action: 'create_task', transport: 'DEVK900001', owner: '.USER' },
      { action: 'create_task', transport: 'DEVK900001', owner: 'USER.' },
      { action: 'create_task', transport: 'DEVK900001', owner: 'USER..NAME' },
      {
        action: 'create_task',
        transport: 'DEVK900001',
        owner: 'A'.repeat(65),
      },
    ];
    for (const args of malformedCases) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(
          args,
          WRITE_ENABLED_TEST_POLICY,
        );
      assert.equal(result.raw.isError, true);
      assert.match(resultText(result), /Invalid sap_transport input/u);
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects irrelevant union fields for create_task before execution', async () => {
    const irrelevantCases: Record<string, unknown>[] = [
      { maxResults: 1 },
      { objFunc: 'D' },
      { pgmid: 'R3TR' },
      { type: 'CLAS' },
      { alsoTransports: ['DEVK900002'] },
      { status: 'D' },
      { trfunction: 'K' },
    ];
    for (const irrelevant of irrelevantCases) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(
          {
            action: 'create_task',
            transport: 'DEVK900001',
            owner: 'NEWOWNER',
            ...irrelevant,
          },
          WRITE_ENABLED_TEST_POLICY,
        );
      assert.equal(result.raw.isError, true, JSON.stringify(irrelevant));
      assert.match(resultText(result), /action does not accept/u);
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects mutation-shaped, raw URI, and unknown non-union fields for create_task before execution', async () => {
    const nonUnionCases: Record<string, unknown>[] = [
      { user: 'DEVELOPER' },
      { description: 'transport description' },
      { target: 'TST' },
      { project: 'PROJ' },
      { transportNumber: 'DEVK900001' },
      { newOwner: 'OTHER' },
      { releaseAll: true },
      { recursive: true },
      { objectUri: '/sap/bc/adt/oo/classes/zcl_example' },
      { objectUris: ['/sap/bc/adt/oo/classes/zcl_example'] },
      { transportUri: '/sap/bc/adt/cts/transportrequests/DEVK900001' },
      { unexpectedPayloadField: 'not-applicable' },
    ];
    for (const irrelevant of nonUnionCases) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(
          {
            action: 'create_task',
            transport: 'DEVK900001',
            owner: 'NEWOWNER',
            ...irrelevant,
          },
          WRITE_ENABLED_TEST_POLICY,
        );
      assert.equal(result.raw.isError, true, JSON.stringify(irrelevant));
      assert.match(
        resultText(result),
        /Input validation error|Unrecognized key|action does not accept/u,
      );
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects missing, blank, or malformed newOwner before client resolution', async () => {
    for (const newOwner of [
      undefined,
      '',
      '   ',
      '\t\n',
      '../OTHER',
      'NEW%2FOWNER',
      'NEWOWNER?x=1',
      'NEWOWNER,OTHER',
      'NEW..OWNER',
    ] as const) {
      const args: Record<string, unknown> = {
        action: 'reassign',
        transport: 'DEVK900001',
      };
      if (newOwner !== undefined) args.newOwner = newOwner;
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(
          args,
          WRITE_ENABLED_TEST_POLICY,
        );
      assert.equal(result.raw.isError, true, JSON.stringify(newOwner));
      assert.match(
        resultText(result),
        /Invalid sap_transport input|Input validation error/u,
      );
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects non-boolean recursive before client resolution', async () => {
    for (const recursive of ['true', 1, null, {}]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(
          {
            action: 'reassign',
            transport: 'DEVK900001',
            newOwner: 'NEWOWNER',
            recursive,
          },
          WRITE_ENABLED_TEST_POLICY,
        );
      assert.equal(result.raw.isError, true, JSON.stringify(recursive));
      assert.match(
        resultText(result),
        /Invalid sap_transport input|Input validation error/u,
      );
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects non-boolean releaseAll before client resolution', async () => {
    for (const releaseAll of ['true', 1, null, {}]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(
          {
            action: 'release',
            transport: 'DEVK900001',
            releaseAll,
          },
          WRITE_ENABLED_TEST_POLICY,
        );
      assert.equal(result.raw.isError, true, JSON.stringify(releaseAll));
      assert.match(
        resultText(result),
        /Invalid sap_transport input|Input validation error/u,
      );
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects irrelevant, mutation-shaped, raw URI, and unknown fields for reassign before execution', async () => {
    const invalidCases: Record<string, unknown>[] = [
      { maxResults: 1 },
      { objFunc: 'D' },
      { pgmid: 'R3TR' },
      { type: 'CLAS' },
      { alsoTransports: ['DEVK900002'] },
      { owner: 'DEVELOPER' },
      { status: 'D' },
      { trfunction: 'K' },
      { user: 'DEVELOPER' },
      { description: 'transport description' },
      { target: 'TST' },
      { project: 'PROJ' },
      { transportNumber: 'DEVK900001' },
      { releaseAll: true },
      { objectUri: '/sap/bc/adt/oo/classes/zcl_example' },
      { objectUris: ['/sap/bc/adt/oo/classes/zcl_example'] },
      { transportUri: '/sap/bc/adt/cts/transportrequests/DEVK900001' },
      { unexpectedPayloadField: 'not-applicable' },
    ];
    for (const invalid of invalidCases) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(
          {
            action: 'reassign',
            transport: 'DEVK900001',
            newOwner: 'NEWOWNER',
            ...invalid,
          },
          WRITE_ENABLED_TEST_POLICY,
        );
      assert.equal(result.raw.isError, true, JSON.stringify(invalid));
      assert.match(
        resultText(result),
        /Invalid sap_transport input|Input validation error|Unrecognized key|action does not accept/u,
      );
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects mutation-shaped, raw URI, and unknown non-union fields for release before execution', async () => {
    const invalidCases: Record<string, unknown>[] = [
      { user: 'DEVELOPER' },
      { transportNumber: 'DEVK900001' },
      { newOwner: 'OTHER' },
      { recursive: true },
      { objectUri: '/sap/bc/adt/oo/classes/zcl_example' },
      { objectUris: ['/sap/bc/adt/oo/classes/zcl_example'] },
      { transportUri: '/sap/bc/adt/cts/transportrequests/DEVK900001' },
      { unexpectedPayloadField: 'not-applicable' },
    ];
    for (const invalid of invalidCases) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(
          {
            action: 'release',
            transport: 'DEVK900001',
            ...invalid,
          },
          WRITE_ENABLED_TEST_POLICY,
        );
      assert.equal(result.raw.isError, true, JSON.stringify(invalid));
      assert.match(
        resultText(result),
        /Invalid sap_transport input|Input validation error|Unrecognized key|action does not accept/u,
      );
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects missing, blank, padded, and non-string update fields before client resolution', async () => {
    const malformedCases: Record<string, unknown>[] = [
      { action: 'update', transport: 'DEVK900001' },
      { action: 'update', transport: 'DEVK900001', description: '' },
      { action: 'update', transport: 'DEVK900001', description: '   ' },
      { action: 'update', transport: 'DEVK900001', description: ' padded' },
      { action: 'update', transport: 'DEVK900001', description: 'padded ' },
      { action: 'update', transport: 'DEVK900001', target: '' },
      { action: 'update', transport: 'DEVK900001', target: ' QAS' },
      { action: 'update', transport: 'DEVK900001', project: '   ' },
      { action: 'update', transport: 'DEVK900001', project: 'PROJ ' },
      { action: 'update', transport: 'DEVK900001', description: 42 },
      { action: 'update', transport: 'DEVK900001', target: null },
      { action: 'update', transport: 'DEVK900001', project: {} },
    ];
    for (const args of malformedCases) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(
          args,
          WRITE_ENABLED_TEST_POLICY,
        );
      assert.equal(result.raw.isError, true, JSON.stringify(args));
      assert.match(
        resultText(result),
        /Invalid sap_transport input|Input validation error/u,
      );
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects irrelevant, mutation-shaped, raw URI, and unknown fields for update before execution', async () => {
    const invalidCases: Record<string, unknown>[] = [
      { maxResults: 1 },
      { objFunc: 'D' },
      { pgmid: 'R3TR' },
      { type: 'K' },
      { alsoTransports: ['DEVK900002'] },
      { owner: 'DEVELOPER' },
      { status: 'D' },
      { trfunction: 'K' },
      { user: 'DEVELOPER' },
      { transportNumber: 'DEVK900001' },
      { newOwner: 'OTHER' },
      { releaseAll: true },
      { recursive: true },
      { objectUri: '/sap/bc/adt/oo/classes/zcl_example' },
      { objectUris: ['/sap/bc/adt/oo/classes/zcl_example'] },
      { transportUri: '/sap/bc/adt/cts/transportrequests/DEVK900001' },
      { unexpectedPayloadField: 'not-applicable' },
    ];
    for (const invalid of invalidCases) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(
          {
            action: 'update',
            transport: 'DEVK900001',
            description: 'Updated description',
            ...invalid,
          },
          WRITE_ENABLED_TEST_POLICY,
        );
      assert.equal(result.raw.isError, true, JSON.stringify(invalid));
      assert.match(
        resultText(result),
        /Invalid sap_transport input|Input validation error|Unrecognized key|action does not accept/u,
      );
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects update-only fields on non-update actions before execution', async () => {
    const actionInputs: Record<string, Record<string, unknown>> = {
      inspect_current: {},
      list: {},
      inspect: { transport: 'DEVK900001' },
      objects: { transport: 'DEVK900001' },
      metadata: { transport: 'DEVK900001' },
      create_task: { transport: 'DEVK900001', owner: 'NEWOWNER' },
      release: { transport: 'DEVK900001' },
      reassign: { transport: 'DEVK900001', newOwner: 'NEWOWNER' },
    };
    for (const [action, base] of Object.entries(actionInputs)) {
      for (const updateField of [
        { description: 'Updated' },
        { target: 'QAS' },
        { project: 'CTS_PROJECT' },
      ]) {
        const { result, clientFactoryCalls } =
          await callFacadeWithoutClientResolution(
            { action, ...base, ...updateField },
            WRITE_ENABLED_TEST_POLICY,
          );
        assert.equal(
          result.raw.isError,
          true,
          `${action} must reject ${JSON.stringify(updateField)}`,
        );
        assert.equal(clientFactoryCalls, 0);
      }
    }
  });

  it('rejects malformed create_request_with_task input before client resolution', async () => {
    const malformedCases: Record<string, unknown>[] = [
      { action: 'create_request_with_task' },
      { action: 'create_request_with_task', description: '' },
      { action: 'create_request_with_task', description: '   ' },
      { action: 'create_request_with_task', description: ' padded' },
      { action: 'create_request_with_task', description: 'padded ' },
      {
        action: 'create_request_with_task',
        description: 'Valid',
        type: 'T',
      },
      {
        action: 'create_request_with_task',
        description: 'Valid',
        type: 'k',
      },
      {
        action: 'create_request_with_task',
        description: 'Valid',
        target: '',
      },
      {
        action: 'create_request_with_task',
        description: 'Valid',
        target: '   ',
      },
      {
        action: 'create_request_with_task',
        description: 'Valid',
        project: '',
      },
      {
        action: 'create_request_with_task',
        description: 'Valid',
        project: '   ',
      },
      {
        action: 'create_request_with_task',
        description: 'Valid',
        owner: '*',
      },
      {
        action: 'create_request_with_task',
        description: 'Valid',
        owner: 'OWNER,OTHER',
      },
      {
        action: 'create_request_with_task',
        description: 'Valid',
        owner: ' OWNER',
      },
      {
        action: 'create_request_with_task',
        description: 'Valid',
        owner: '../USER',
      },
      {
        action: 'create_request_with_task',
        description: 'Valid',
        owner: 'USER?x=1',
      },
      {
        action: 'create_request_with_task',
        description: 'Valid',
        owner: 'USER#x',
      },
      {
        action: 'create_request_with_task',
        description: 'Valid',
        owner: 'USER%2F',
      },
      {
        action: 'create_request_with_task',
        description: 'Valid',
        owner: '.USER',
      },
      {
        action: 'create_request_with_task',
        description: 'Valid',
        owner: 'USER.',
      },
      {
        action: 'create_request_with_task',
        description: 'Valid',
        owner: 'USER..NAME',
      },
      {
        action: 'create_request_with_task',
        description: 'Valid',
        owner: 'A'.repeat(65),
      },
    ];
    for (const args of malformedCases) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(
          args,
          WRITE_ENABLED_TEST_POLICY,
        );
      assert.equal(result.raw.isError, true, JSON.stringify(args));
      assert.match(resultText(result), /Invalid sap_transport input/u);
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects server-generated transport, irrelevant, raw, and unknown fields for create_request_with_task before execution', async () => {
    const invalidCases: Record<string, unknown>[] = [
      { transport: 'DEVK900001' },
      { maxResults: 1 },
      { objFunc: 'D' },
      { pgmid: 'R3TR' },
      { alsoTransports: ['DEVK900002'] },
      { status: 'D' },
      { trfunction: 'K' },
      { user: 'DEVELOPER' },
      { transportNumber: 'DEVK900001' },
      { newOwner: 'OTHER' },
      { releaseAll: true },
      { recursive: true },
      { objectUri: '/sap/bc/adt/oo/classes/zcl_example' },
      { objectUris: ['/sap/bc/adt/oo/classes/zcl_example'] },
      { transportUri: '/sap/bc/adt/cts/transportrequests/DEVK900001' },
      { unexpectedPayloadField: 'not-applicable' },
    ];
    for (const invalid of invalidCases) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(
          {
            action: 'create_request_with_task',
            description: 'Valid composite transport',
            owner: 'JOHN.DOE',
            ...invalid,
          },
          WRITE_ENABLED_TEST_POLICY,
        );
      assert.equal(result.raw.isError, true, JSON.stringify(invalid));
      assert.match(
        resultText(result),
        /Invalid sap_transport input|Input validation error|Unrecognized key/u,
      );
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects irrelevant, mutation-shaped, raw URI, and unknown fields for delete before execution', async () => {
    const invalidCases: Record<string, unknown>[] = [
      { maxResults: 1 },
      { objFunc: 'D' },
      { pgmid: 'R3TR' },
      { type: 'K' },
      { alsoTransports: ['DEVK900002'] },
      { owner: 'DEVELOPER' },
      { status: 'D' },
      { trfunction: 'K' },
      { user: 'DEVELOPER' },
      { description: 'transport description' },
      { target: 'TST' },
      { project: 'PROJ' },
      { transportNumber: 'DEVK900001' },
      { newOwner: 'OTHER' },
      { releaseAll: true },
      { recursive: true },
      { objectUri: '/sap/bc/adt/oo/classes/zcl_example' },
      { objectUris: ['/sap/bc/adt/oo/classes/zcl_example'] },
      { transportUri: '/sap/bc/adt/cts/transportrequests/DEVK900001' },
      { unexpectedPayloadField: 'not-applicable' },
    ];
    for (const invalid of invalidCases) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(
          {
            action: 'delete',
            transport: 'DEVK900001',
            ...invalid,
          },
          WRITE_ENABLED_TEST_POLICY,
        );
      assert.equal(result.raw.isError, true, JSON.stringify(invalid));
      assert.match(
        resultText(result),
        /Invalid sap_transport input|Input validation error|Unrecognized key|action does not accept/u,
      );
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects raw object and transport URI escape hatches before client resolution', async () => {
    for (const escapeHatch of [
      { objectUri: '/sap/bc/adt/oo/classes/zcl_example' },
      { objectUris: ['/sap/bc/adt/oo/classes/zcl_example'] },
      { transportUri: '/sap/bc/adt/cts/transportrequests/DEVK900001' },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution({
          action: 'inspect',
          transport: 'DEVK900001',
          ...escapeHatch,
        });
      assert.equal(result.raw.isError, true);
      assert.equal(clientFactoryCalls, 0);
    }

    for (const escapeHatch of [
      { objectUri: '/sap/bc/adt/oo/classes/zcl_example' },
      { objectUris: ['/sap/bc/adt/oo/classes/zcl_example'] },
      { transportUri: '/sap/bc/adt/cts/transportrequests/DEVK900001' },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution({
          action: 'inspect_current',
          ...escapeHatch,
        });
      assert.equal(result.raw.isError, true);
      assert.equal(clientFactoryCalls, 0);
    }
  });
});
