import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMockAdtServer, type MockAdtServer } from '@abapify/adt-fixtures';
import { createAdtClient, type AdtClient } from '@abapify/adt-client';
import { createMcpServer } from '../src/lib/server';
import type { ConnectionParams } from '../src/lib/types';
import { WRITE_ENABLED_TEST_POLICY } from './write-policy';

let mockAdt: MockAdtServer;
let port: number;
let client: Client;
let mcpServer: ReturnType<typeof createMcpServer>;
let clientFactoryCalls = 0;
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
  fineName: string,
  facadeAction: string,
  args: Record<string, unknown>,
): Promise<{ fine: unknown; facade: unknown }> {
  const fine = await callTool(fineName, { ...connArgs(), ...args });
  const facade = await callTool('sap_navigate', {
    ...connArgs(),
    ...args,
    action: facadeAction,
  });
  assert.equal(facade.raw.isError, fine.raw.isError);
  assert.deepEqual(facade.json, fine.json);
  return { fine: fine.json, facade: facade.json };
}

describe('sap_navigate canonical facade integration', () => {
  beforeAll(async () => {
    mockAdt = createMockAdtServer();
    port = (await mockAdt.start()).port;
    mcpServer = createMcpServer({
      toolSurface: 'both',
      writeSafetyPolicy: WRITE_ENABLED_TEST_POLICY,
      clientFactory: (params: ConnectionParams): AdtClient => {
        clientFactoryCalls++;
        return createAdtClient({
          baseUrl: params.baseUrl,
          username: params.username ?? '',
          password: params.password ?? '',
          client: params.client,
        });
      },
    });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await mcpServer.connect(serverTransport);
    client = new Client({ name: 'navigate-facade-test', version: '1' });
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    await client.close().catch(() => undefined);
    await mcpServer.close().catch(() => undefined);
    await mockAdt.stop();
  });

  it('dispatches definition with output parity to find_definition', async () => {
    await parity('find_definition', 'definition', {
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
    });
  });

  it('preserves parent-URI limitation for nested-symbol definition input', async () => {
    const result = await callTool('sap_navigate', {
      ...connArgs(),
      action: 'definition',
      objectName: 'METHOD_EXAMPLE',
      parentObjectName: 'ZCL_EXAMPLE',
      parentObjectType: 'CLAS',
    });
    assert.notEqual(result.raw.isError, true);
    const payload = result.json as { uri?: string; note?: string };
    assert.equal(payload.uri, '/sap/bc/adt/oo/classes/zcl_example');
    assert.match(payload.note ?? '', /nested symbol navigation/u);
  });

  it('dispatches references with output parity to find_references', async () => {
    await parity('find_references', 'references', {
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
    });
  });

  it('dispatches callers with output parity to get_callers_of', async () => {
    await parity('get_callers_of', 'callers', {
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
    });
  });

  it('dispatches callees with output parity to get_callees_of', async () => {
    await parity('get_callees_of', 'callees', {
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
    });
  });

  it('dispatches type hierarchy with output parity to get_type_hierarchy', async () => {
    await parity('get_type_hierarchy', 'type_hierarchy', {
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
    });
  });

  it('composes impact deterministically from references then callers', async () => {
    const references = await callTool('find_references', {
      ...connArgs(),
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
    });
    const callers = await callTool('get_callers_of', {
      ...connArgs(),
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
    });
    clientFactoryCalls = 0;
    const impact = await callTool('sap_navigate', {
      ...connArgs(),
      action: 'impact',
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
    });

    assert.notEqual(impact.raw.isError, true);
    assert.equal(clientFactoryCalls, 1);
    const payload = impact.json as {
      composition?: {
        kind?: string;
        nativeSapEndpoint?: boolean;
        deterministicOrder?: string[];
      };
      references?: unknown;
      callers?: unknown;
    };
    assert.equal(payload.composition?.kind, 'client_side_composite');
    assert.equal(payload.composition?.nativeSapEndpoint, false);
    assert.deepEqual(payload.composition?.deterministicOrder, [
      'references',
      'callers',
    ]);
    assert.deepEqual(payload.references, references.json);
    assert.deepEqual(payload.callers, callers.json);
  });

  it('rejects raw object URI escape hatches', async () => {
    const result = await callTool('sap_navigate', {
      ...connArgs(),
      action: 'references',
      objectName: 'ZCL_EXAMPLE',
      objectUri: '/sap/bc/adt/oo/classes/zcl_example',
    });
    assert.equal(result.raw.isError, true);
  });

  it('rejects zero maxResults through fine-grained navigation tools', async () => {
    for (const tool of ['find_references', 'get_callers_of'] as const) {
      const result = await callTool(tool, {
        ...connArgs(),
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        maxResults: 0,
      });
      assert.equal(result.raw.isError, true, tool);
    }
  });
});

async function callFacadeWithoutClientResolution(
  args: Record<string, unknown>,
): Promise<{
  result: { json: unknown; raw: { isError?: boolean; content: unknown } };
  clientFactoryCalls: number;
}> {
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
  const offlineClient = new Client({ name: 'validation-test', version: '1' });
  await server.connect(serverTransport);
  await offlineClient.connect(clientTransport);
  try {
    const result = await callToolOn(offlineClient, 'sap_navigate', {
      baseUrl: 'http://offline.invalid',
      ...args,
    });
    return { result, clientFactoryCalls };
  } finally {
    await offlineClient.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}

describe('sap_navigate validation ordering', () => {
  it('rejects missing action-specific input before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'references',
      });
    assert.equal(result.raw.isError, true);
    assert.match(String(result.json), /objectName/u);
    assert.equal(clientFactoryCalls, 0);
  });

  it('rejects out-of-range maxResults before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'references',
        objectName: 'ZCL_EXAMPLE',
        maxResults: 0,
      });
    assert.equal(result.raw.isError, true);
    assert.match(String(result.json), /maxResults/u);
    assert.equal(clientFactoryCalls, 0);
  });

  it('rejects maxResults for type hierarchy before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'type_hierarchy',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        maxResults: 1,
      });
    assert.equal(result.raw.isError, true);
    assert.match(String(result.json), /maxResults is not supported/u);
    assert.equal(clientFactoryCalls, 0);
  });
});
