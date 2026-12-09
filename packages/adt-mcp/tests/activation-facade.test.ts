import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMockAdtServer, type MockAdtServer } from '@abapify/adt-fixtures';
import { createAdtClient, type AdtClient } from '@abapify/adt-client';
import { createMcpServer } from '../src/lib/server';
import type { ConnectionParams } from '../src/lib/types';
import type { WriteSafetyPolicy } from '@abapify/adt-services';
import { WRITE_ENABLED_TEST_POLICY } from './write-policy';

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

async function parity(
  fineArgs: Record<string, unknown>,
  facadeArgs: Record<string, unknown>,
  fineTool = 'activate_object',
): Promise<void> {
  const fine = await callTool(fineTool, { ...connArgs(), ...fineArgs });
  const facade = await callTool('sap_activate', {
    ...connArgs(),
    ...facadeArgs,
  });
  assert.equal(facade.raw.isError, fine.raw.isError);
  assert.deepEqual(facade.json, fine.json);
}

describe('sap_activate canonical facade integration', () => {
  beforeAll(async () => {
    mockAdt = createMockAdtServer();
    port = (await mockAdt.start()).port;
    mcpServer = createMcpServer({
      toolSurface: 'both',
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
    await mcpServer.connect(serverTransport);
    client = new Client({ name: 'activation-facade-test', version: '1' });
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    await client.close().catch(() => undefined);
    await mcpServer.close().catch(() => undefined);
    await mockAdt.stop();
  });

  it('dispatches object with output parity to single-object activate_object', async () => {
    await parity(
      { objectName: 'ZCL_EXAMPLE', objectType: 'CLAS' },
      {
        action: 'object',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
      },
    );
  });

  it('dispatches objects with output parity to batch activate_object', async () => {
    const objects = [
      { objectName: 'ZCL_EXAMPLE', objectType: 'CLAS' },
      { objectName: 'ZIF_EXAMPLE', objectType: 'INTF' },
    ];
    await parity({ objects }, { action: 'objects', objects });
    const facade = await callTool('sap_activate', {
      ...connArgs(),
      action: 'objects',
      objects,
    });
    assert.equal((facade.json as { count?: number }).count, 2);
  });

  it('dispatches package with output parity to activate_package', async () => {
    await parity(
      { packageName: 'ZPACKAGE' },
      { action: 'package', packageName: 'ZPACKAGE' },
      'activate_package',
    );
  });

  it('rejects raw object URI escape hatches', async () => {
    const objectResult = await callTool('sap_activate', {
      ...connArgs(),
      action: 'object',
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
      objectUri: '/sap/bc/adt/oo/classes/zcl_example',
    });
    assert.equal(objectResult.raw.isError, true);

    const batchResult = await callTool('sap_activate', {
      ...connArgs(),
      action: 'objects',
      objects: [{ objectName: 'ZCL_EXAMPLE', objectType: 'CLAS' }],
      objectUris: ['/sap/bc/adt/oo/classes/zcl_example'],
    });
    assert.equal(batchResult.raw.isError, true);
  });

  it('exposes exactly the implemented action enum in tools/list', async () => {
    const tools = await client.listTools();
    const activate = tools.tools.find((tool) => tool.name === 'sap_activate');
    assert.deepEqual(
      (activate?.inputSchema.properties?.action as { enum?: string[] })?.enum,
      ['object', 'objects', 'package'],
    );
  });
});

async function callFacadeWithoutClientResolution(
  args: Record<string, unknown>,
  writeSafetyPolicy: WriteSafetyPolicy = WRITE_ENABLED_TEST_POLICY,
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
    name: 'activation-validation-test',
    version: '1',
  });
  await server.connect(serverTransport);
  await offlineClient.connect(clientTransport);
  try {
    const result = await callToolOn(offlineClient, 'sap_activate', {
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

describe('sap_activate package empty-inventory behavior', () => {
  it('returns no_inactive_objects through the facade without activation I/O', async () => {
    let activationPosts = 0;
    const fetchUrls: string[] = [];
    const inactiveEmptyClient = {
      fetch: async (url: string) => {
        fetchUrls.push(url);
        return { objectReference: [] };
      },
      adt: {
        activation: {
          activate: {
            post: async () => {
              activationPosts++;
              return {};
            },
          },
        },
      },
    } as unknown as AdtClient;
    const server = createMcpServer({
      toolSurface: 'facade',
      writeSafetyPolicy: WRITE_ENABLED_TEST_POLICY,
      clientFactory: () => inactiveEmptyClient,
    });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const offlineClient = new Client({
      name: 'activation-empty-package-test',
      version: '1',
    });
    await server.connect(serverTransport);
    await offlineClient.connect(clientTransport);
    try {
      const result = await callToolOn(offlineClient, 'sap_activate', {
        baseUrl: 'http://offline.invalid',
        action: 'package',
        packageName: 'zempty',
      });
      assert.notEqual(result.raw.isError, true);
      assert.deepEqual(result.json, {
        status: 'no_inactive_objects',
        packageName: 'ZEMPTY',
        message: 'No inactive objects found in this package',
      });
      assert.equal(activationPosts, 0);
      assert.equal(fetchUrls.length, 1);
      assert.match(fetchUrls[0] ?? '', /packageName=ZEMPTY/u);
    } finally {
      await offlineClient.close().catch(() => undefined);
      await server.close().catch(() => undefined);
    }
  });
});

describe('sap_activate validation ordering', () => {
  it('rejects an unknown action before client resolution', async () => {
    let clientFactoryCalls = 0;
    const server = createMcpServer({
      toolSurface: 'facade',
      writeSafetyPolicy: WRITE_ENABLED_TEST_POLICY,
      clientFactory: () => {
        clientFactoryCalls++;
        throw new Error('client resolution must not happen');
      },
    });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const offlineClient = new Client({
      name: 'activation-unknown-action-test',
      version: '1',
    });
    await server.connect(serverTransport);
    await offlineClient.connect(clientTransport);
    try {
      const outcome = await offlineClient
        .callTool({
          name: 'sap_activate',
          arguments: {
            baseUrl: 'http://offline.invalid',
            action: 'transport',
          },
        })
        .then(
          (result) => ({ result }),
          (error: unknown) => ({ error }),
        );
      if ('error' in outcome) {
        assert.match(String(outcome.error), /invalid|enum|action/iu);
      } else {
        assert.equal(outcome.result.isError, true);
      }
      assert.equal(clientFactoryCalls, 0);
    } finally {
      await offlineClient.close().catch(() => undefined);
      await server.close().catch(() => undefined);
    }
  });

  it('rejects missing objectType before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'object',
        objectName: 'ZCL_EXAMPLE',
      });
    assert.equal(result.raw.isError, true);
    assert.match(resultText(result), /objectType/u);
    assert.equal(clientFactoryCalls, 0);
  });

  it('rejects empty action-specific strings before client resolution', async () => {
    for (const args of [
      { action: 'object', objectName: '', objectType: 'CLAS' },
      { action: 'object', objectName: 'ZCL_EXAMPLE', objectType: '' },
      {
        action: 'objects',
        objects: [{ objectName: 'ZCL_EXAMPLE', objectType: '' }],
      },
      { action: 'package', packageName: '' },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(args);
      assert.equal(result.raw.isError, true);
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects missing objectName before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'object',
        objectType: 'CLAS',
      });
    assert.equal(result.raw.isError, true);
    assert.match(resultText(result), /objectName/u);
    assert.equal(clientFactoryCalls, 0);
  });

  it('rejects action-irrelevant union fields before client resolution', async () => {
    for (const args of [
      {
        action: 'object',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        packageName: 'ZPACKAGE',
      },
      {
        action: 'objects',
        objects: [{ objectName: 'ZCL_EXAMPLE', objectType: 'CLAS' }],
        objectType: 'CLAS',
      },
      {
        action: 'package',
        packageName: 'ZPACKAGE',
        objectType: 'CLAS',
      },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(args);
      assert.equal(result.raw.isError, true);
      assert.match(resultText(result), /does not accept/u);
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects an empty objects array before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'objects',
        objects: [],
      });
    assert.equal(result.raw.isError, true);
    assert.match(resultText(result), /objects/u);
    assert.equal(clientFactoryCalls, 0);
  });

  it('rejects an incomplete objects item before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'objects',
        objects: [{ objectName: 'ZCL_EXAMPLE' }],
      });
    assert.equal(result.raw.isError, true);
    assert.match(resultText(result), /objectType/u);
    assert.equal(clientFactoryCalls, 0);
  });

  it('rejects raw objectUri input before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'object',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        objectUri: '/sap/bc/adt/oo/classes/zcl_example',
      });
    assert.equal(result.raw.isError, true);
    assert.equal(clientFactoryCalls, 0);
  });

  it('rejects raw objectUri inside batch items before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'objects',
        objects: [
          {
            objectName: 'ZCL_EXAMPLE',
            objectType: 'CLAS',
            objectUri: '/sap/bc/adt/oo/classes/zcl_example',
          },
        ],
      });
    assert.equal(result.raw.isError, true);
    assert.equal(clientFactoryCalls, 0);
  });

  it('rejects missing packageName before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'package',
      });
    assert.equal(result.raw.isError, true);
    assert.match(resultText(result), /packageName/u);
    assert.equal(clientFactoryCalls, 0);
  });
});

describe('sap_activate write-safety ordering', () => {
  it('denies valid activation in default read-only mode before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution(
        {
          action: 'object',
          objectName: 'ZCL_EXAMPLE',
          objectType: 'CLAS',
        },
        {},
      );
    assert.equal(result.raw.isError, true);
    assert.equal(
      (result.json as { error?: { code?: string } }).error?.code,
      'WRITE_SAFETY_READ_ONLY_MODE',
    );
    assert.equal(clientFactoryCalls, 0);
  });

  it('keeps the activation risk gate separate from ordinary write opt-in', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution(
        {
          action: 'object',
          objectName: 'ZCL_EXAMPLE',
          objectType: 'CLAS',
        },
        { readOnly: false, allowWrites: true },
      );
    assert.equal(result.raw.isError, true);
    assert.equal(
      (result.json as { error?: { code?: string } }).error?.code,
      'WRITE_SAFETY_ACTIVATION_NOT_ENABLED',
    );
    assert.equal(clientFactoryCalls, 0);
  });
});
