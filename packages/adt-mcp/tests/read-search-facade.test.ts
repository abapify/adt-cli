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
const password = randomBytes(16).toString('hex');

function connArgs(): Record<string, string> {
  return {
    baseUrl: `http://localhost:${port}`,
    username: 'DEVELOPER',
    password,
    client: '100',
  };
}

async function callTool(
  name: string,
  args: Record<string, unknown>,
): Promise<{ json: unknown; raw: { isError?: boolean; content: unknown } }> {
  const result = await client.callTool({ name, arguments: args });
  const text = (
    result.content as Array<{ type: string; text: string }> | undefined
  )?.[0]?.text;
  try {
    return { json: JSON.parse(text ?? ''), raw: result };
  } catch {
    return { json: text, raw: result };
  }
}

async function parity(
  fineName: string,
  fineArgs: Record<string, unknown>,
  facadeName: 'sap_read' | 'sap_search',
  facadeArgs: Record<string, unknown>,
): Promise<{ fine: unknown; facade: unknown }> {
  const fine = await callTool(fineName, { ...connArgs(), ...fineArgs });
  const facade = await callTool(facadeName, {
    ...connArgs(),
    ...facadeArgs,
  });
  assert.equal(facade.raw.isError, fine.raw.isError);
  assert.deepEqual(facade.json, fine.json);
  return { fine: fine.json, facade: facade.json };
}

describe('sap_read/sap_search canonical facade integration', () => {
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
    client = new Client({ name: 'facade-test', version: '1' });
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    await client.close().catch(() => undefined);
    await mcpServer.close().catch(() => undefined);
    await mockAdt.stop();
  });

  it('dispatches source with output parity to get_source', async () => {
    await parity(
      'get_source',
      { objectName: 'ZCL_EXAMPLE', objectType: 'CLAS' },
      'sap_read',
      { action: 'source', objectName: 'ZCL_EXAMPLE', objectType: 'CLAS' },
    );
  });

  it('dispatches object with output parity', async () => {
    await parity(
      'get_object',
      { objectName: 'ZCL_EXAMPLE', objectType: 'CLAS' },
      'sap_read',
      {
        action: 'object',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
      },
    );
  });

  it('dispatches object_structure with output parity', async () => {
    await parity(
      'get_object_structure',
      { objectName: 'ZCL_EXAMPLE', objectType: 'CLAS' },
      'sap_read',
      {
        action: 'object_structure',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
      },
    );
  });

  it('dispatches package_overview as an include-objects package read', async () => {
    const { facade } = await parity(
      'get_package',
      { packageName: 'ZPACKAGE', includeObjects: true },
      'sap_read',
      { action: 'package_overview', packageName: 'ZPACKAGE' },
    );
    const payload = facade as {
      count?: number;
      objectListing?: { returnedCount?: number; completeness?: string };
    };
    assert.equal(payload.objectListing?.returnedCount, payload.count);
    assert.equal(payload.objectListing?.completeness, 'complete');
  });

  it('dispatches system_info with output parity', async () => {
    await parity('system_info', { scope: 'system' }, 'sap_read', {
      action: 'system_info',
      scope: 'system',
    });
  });

  it('dispatches object search with output parity', async () => {
    await parity('search_objects', { query: 'ZCL*' }, 'sap_search', {
      action: 'objects',
      query: 'ZCL*',
    });
  });

  it('dispatches object-source search with output parity', async () => {
    await parity(
      'grep_objects',
      {
        pattern: 'METHOD',
        objects: [{ objectName: 'ZCL_EXAMPLE', objectType: 'CLAS' }],
      },
      'sap_search',
      {
        action: 'object_source',
        pattern: 'METHOD',
        objects: [{ objectName: 'ZCL_EXAMPLE', objectType: 'CLAS' }],
      },
    );
  });

  it('dispatches package search with output parity', async () => {
    await parity(
      'grep_packages',
      { pattern: 'METHOD', packageName: 'ZPACKAGE' },
      'sap_search',
      { action: 'packages', pattern: 'METHOD', packageName: 'ZPACKAGE' },
    );
  });

  it('rejects action-specific missing inputs before SAP access', async () => {
    const result = await callTool('sap_read', {
      ...connArgs(),
      action: 'object_structure',
      objectName: 'ZCL_EXAMPLE',
    });
    assert.equal(result.raw.isError, true);
    assert.match(String(result.json), /objectType/u);
  });

  it('rejects raw object URI escape hatches', async () => {
    const readResult = await callTool('sap_read', {
      ...connArgs(),
      action: 'source',
      objectName: 'ZCL_EXAMPLE',
      objectUri: '/sap/bc/adt/oo/classes/zcl_example',
    });
    assert.equal(readResult.raw.isError, true);

    const searchResult = await callTool('sap_search', {
      ...connArgs(),
      action: 'object_source',
      pattern: 'METHOD',
      objectUris: ['/sap/bc/adt/oo/classes/zcl_example'],
    });
    assert.equal(searchResult.raw.isError, true);
  });

  it('rejects unknown facade actions', async () => {
    try {
      const result = await callTool('sap_read', {
        ...connArgs(),
        action: 'transport',
      });
      assert.equal(result.raw.isError, true);
    } catch (error) {
      assert.match(String(error), /action|Invalid|invalid|enum/u);
    }
  });
});
