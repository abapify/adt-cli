import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMockAdtServer, type MockAdtServer } from '@abapify/adt-fixtures';
import { createAdtClient, type AdtClient } from '@abapify/adt-client';
import { createMcpServer } from '../src/lib/server';
import type { ConnectionParams } from '../src/lib/types';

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

interface ToolCallEvidence {
  json: unknown;
  raw?: { isError?: boolean; content: unknown };
  thrown?: string;
}

async function callTool(
  name: string,
  args: Record<string, unknown>,
): Promise<ToolCallEvidence> {
  try {
    const result = await client.callTool({ name, arguments: args });
    const text = (
      result.content as Array<{ type: string; text: string }> | undefined
    )?.[0]?.text;
    try {
      return { json: JSON.parse(text ?? ''), raw: result };
    } catch {
      return { json: text, raw: result };
    }
  } catch (error) {
    return { json: undefined, thrown: String(error) };
  }
}

async function assertAdminParity(
  fineName:
    | 'system_info'
    | 'discovery'
    | 'list_flp_catalogs'
    | 'list_flp_groups'
    | 'list_flp_tiles'
    | 'get_flp_tile',
  args: Record<string, unknown>,
  action:
    | 'system_info'
    | 'discovery'
    | 'flp_list_catalogs'
    | 'flp_list_groups'
    | 'flp_list_tiles'
    | 'flp_get_tile' = fineName === 'system_info' || fineName === 'discovery'
    ? fineName
    : fineName === 'list_flp_catalogs'
      ? 'flp_list_catalogs'
      : fineName === 'list_flp_groups'
        ? 'flp_list_groups'
        : fineName === 'list_flp_tiles'
          ? 'flp_list_tiles'
          : 'flp_get_tile',
): Promise<void> {
  const fineCallsBefore = clientFactoryCalls;
  const fine = await callTool(fineName, { ...connArgs(), ...args });
  const fineResolutionCount = clientFactoryCalls - fineCallsBefore;

  const facadeCallsBefore = clientFactoryCalls;
  const facade = await callTool('sap_admin', {
    ...connArgs(),
    ...args,
    action,
  });
  const facadeResolutionCount = clientFactoryCalls - facadeCallsBefore;

  assert.equal(fine.thrown, undefined);
  assert.equal(facade.thrown, undefined);
  assert.equal(facade.raw?.isError, fine.raw?.isError);
  assert.deepEqual(facade.json, fine.json);
  assert.equal(fineResolutionCount, 1, `${fineName} fine resolution count`);
  assert.equal(facadeResolutionCount, 1, `${fineName} facade resolution count`);
}

function assertExactDuplicatePageBuilderEndpoint(expectedPrefix: string): void {
  const urls = mockAdt.requests
    .map((request) => request.url)
    .filter((url) => url.startsWith('/sap/opu/odata/UI2/PAGE_BUILDER_PERS/'));
  assert.equal(urls.length, 2, 'fine and facade each use exactly one FLP read');
  assert.equal(urls[1], urls[0], 'facade uses the exact fine-grained endpoint');
  assert.ok(
    urls[0]?.startsWith(expectedPrefix),
    `expected ${expectedPrefix}, got ${urls[0]}`,
  );
}

async function assertRejectedBeforeResolution(
  args: Record<string, unknown>,
  expected: RegExp,
  includeConnection = true,
): Promise<void> {
  const callsBefore = clientFactoryCalls;
  const result = await callTool('sap_admin', {
    ...(includeConnection ? connArgs() : {}),
    ...args,
  });
  assert.equal(clientFactoryCalls, callsBefore);
  const message = result.thrown ?? String(result.json ?? '');
  assert.match(message, expected);
}

describe('sap_admin partial facade integration', () => {
  beforeAll(async () => {
    mockAdt = createMockAdtServer();
    port = (await mockAdt.start()).port;
    mcpServer = createMcpServer({
      toolSurface: 'both',
      writeSafetyPolicy: {},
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
    client = new Client({ name: 'admin-facade-test', version: '1' });
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    await client.close().catch(() => undefined);
    await mcpServer.close().catch(() => undefined);
    await mockAdt.stop();
  });

  it('dispatches system_info with default scope output parity and one client resolution', async () => {
    await assertAdminParity('system_info', {});
  });

  it('dispatches system_info with explicit system scope output parity', async () => {
    await assertAdminParity('system_info', { scope: 'system' });
    const facade = await callTool('sap_admin', {
      ...connArgs(),
      action: 'system_info',
      scope: 'system',
    });
    const payload = facade.json as Record<string, unknown>;
    assert.ok(payload.system);
    assert.equal(payload.session, undefined);
  });

  it('dispatches discovery without filter with object output-shape parity', async () => {
    await assertAdminParity('discovery', {});
    const facade = await callTool('sap_admin', {
      ...connArgs(),
      action: 'discovery',
    });
    assert.ok(
      Array.isArray((facade.json as { workspaces?: unknown[] }).workspaces),
    );
  });

  it('dispatches discovery with filter with bare-array output-shape parity', async () => {
    await assertAdminParity('discovery', { filter: 'CTS' });
    const facade = await callTool('sap_admin', {
      ...connArgs(),
      action: 'discovery',
      filter: 'CTS',
    });
    assert.ok(Array.isArray(facade.json));
    assert.equal((facade.json as unknown[]).length, 1);
  });

  it('preserves exact empty and whitespace filter compatibility semantics', async () => {
    await assertAdminParity('discovery', { filter: '' });
    await assertAdminParity('discovery', { filter: '   ' });

    const empty = await callTool('sap_admin', {
      ...connArgs(),
      action: 'discovery',
      filter: '',
    });
    assert.ok(
      Array.isArray((empty.json as { workspaces?: unknown[] }).workspaces),
      'empty string remains falsy and keeps the unfiltered object shape',
    );

    const whitespace = await callTool('sap_admin', {
      ...connArgs(),
      action: 'discovery',
      filter: '   ',
    });
    assert.ok(
      Array.isArray(whitespace.json),
      'whitespace remains truthy legacy input and keeps the filtered array shape',
    );
  });

  it('dispatches flp_list_catalogs with exact fine-grained output parity', async () => {
    await mockAdt.reset();
    await assertAdminParity('list_flp_catalogs', {});
    assertExactDuplicatePageBuilderEndpoint(
      '/sap/opu/odata/UI2/PAGE_BUILDER_PERS/Catalogs?',
    );
  });

  it('dispatches flp_list_groups with exact fine-grained output parity', async () => {
    await mockAdt.reset();
    await assertAdminParity('list_flp_groups', {});
    assertExactDuplicatePageBuilderEndpoint(
      '/sap/opu/odata/UI2/PAGE_BUILDER_PERS/Pages?',
    );
  });

  it('dispatches flp_list_tiles without catalogId with exact output parity and unfiltered endpoint', async () => {
    await mockAdt.reset();
    await assertAdminParity('list_flp_tiles', {});
    assertExactDuplicatePageBuilderEndpoint(
      '/sap/opu/odata/UI2/PAGE_BUILDER_PERS/Chips?',
    );
    assert.ok(
      !mockAdt.requests.some((request) => request.url.includes('/Catalogs(')),
    );
  });

  it('dispatches flp_list_tiles with catalogId through the catalog tiles endpoint', async () => {
    await mockAdt.reset();
    await assertAdminParity('list_flp_tiles', {
      catalogId: '/UI2/CATALOG_ALL',
    });
    assertExactDuplicatePageBuilderEndpoint(
      "/sap/opu/odata/UI2/PAGE_BUILDER_PERS/Catalogs('%2FUI2%2FCATALOG_ALL')/Chips?",
    );
  });

  it('dispatches flp_get_tile with exact fine-grained output parity', async () => {
    await mockAdt.reset();
    await assertAdminParity('get_flp_tile', {
      tileId: 'X-SAP-UI2-CHIP:/MOCK/TILE_1',
    });
    assertExactDuplicatePageBuilderEndpoint(
      "/sap/opu/odata/UI2/PAGE_BUILDER_PERS/Chips('X-SAP-UI2-CHIP%3A%2FMOCK%2FTILE_1')?",
    );
  });

  it('preserves exact fine-grained FLP error prefixes at an error boundary', async () => {
    const args = {
      baseUrl: 'http://127.0.0.1:1',
      username: 'DEVELOPER',
      password,
      client: '100',
    };
    const fine = await callTool('list_flp_catalogs', args);
    const facade = await callTool('sap_admin', {
      ...args,
      action: 'flp_list_catalogs',
    });
    assert.equal(fine.raw?.isError, true);
    assert.equal(facade.raw?.isError, true);
    assert.equal(facade.json, fine.json);
    assert.match(String(fine.json), /^list_flp_catalogs failed: /u);
  });

  it('rejects irrelevant, empty, and missing FLP fields before client resolution', async () => {
    await assertRejectedBeforeResolution(
      { action: 'flp_list_catalogs', catalogId: '/UI2/CATALOG_ALL' },
      /does not accept catalogId|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'flp_list_groups', tileId: 'X-SAP-UI2-CHIP:/MOCK/TILE_1' },
      /does not accept tileId|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'flp_list_tiles', catalogId: '' },
      /catalogId|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'flp_get_tile', tileId: '' },
      /tileId|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'flp_get_tile' },
      /tileId|Invalid input|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'flp_get_tile', catalogId: '/UI2/CATALOG_ALL' },
      /does not accept catalogId|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'flp_list_tiles', objectUri: '/sap/opu/odata/UI2' },
      /objectUri|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'flp_get_tile', unexpected: true },
      /unexpected|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'flp_list_catalogs', baseUrl: true },
      /baseUrl|Invalid input|Invalid arguments/u,
    );
  });
  it('preserves exact stdio connect and no-session disconnect behavior through shared operations', async () => {
    const connectCallsBefore = clientFactoryCalls;
    const fineConnect = await callTool('sap_connect', connArgs());
    const facadeConnect = await callTool('sap_admin', {
      ...connArgs(),
      action: 'connect',
    });
    assert.equal(clientFactoryCalls, connectCallsBefore);
    assert.equal(fineConnect.raw?.isError, true);
    assert.equal(facadeConnect.raw?.isError, true);
    assert.equal(facadeConnect.json, fineConnect.json);
    assert.match(
      String(fineConnect.json),
      /sap_connect requires HTTP transport \(Mcp-Session-Id\)/u,
    );

    const fineDisconnect = await callTool('sap_disconnect', {});
    const facadeDisconnect = await callTool('sap_admin', {
      action: 'disconnect',
    });
    assert.equal(facadeDisconnect.raw?.isError, fineDisconnect.raw?.isError);
    assert.deepEqual(facadeDisconnect.json, fineDisconnect.json);
    assert.deepEqual(facadeDisconnect.json, { ok: true, hadSession: false });
  });

  it('rejects connect cross-action, raw URI, and unknown fields before client resolution', async () => {
    await assertRejectedBeforeResolution(
      { action: 'connect', scope: 'system' },
      /does not accept scope|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'connect', filter: 'CTS' },
      /does not accept filter|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'connect', objectUri: '/sap/bc/adt/discovery' },
      /objectUri|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'connect', unexpected: true },
      /unexpected|Invalid arguments/u,
    );
  });

  it('rejects disconnect connection-selection and cross-action fields before client resolution', async () => {
    for (const field of [
      'baseUrl',
      'client',
      'username',
      'password',
      'systemId',
    ] as const) {
      await assertRejectedBeforeResolution(
        { action: 'disconnect', [field]: 'irrelevant' },
        /does not accept|Invalid arguments/u,
        false,
      );
    }
    await assertRejectedBeforeResolution(
      { action: 'disconnect', scope: 'system' },
      /does not accept scope|Invalid arguments/u,
      false,
    );
    await assertRejectedBeforeResolution(
      { action: 'disconnect', filter: 'CTS' },
      /does not accept filter|Invalid arguments/u,
      false,
    );
    await assertRejectedBeforeResolution(
      { action: 'disconnect', objectUris: ['/sap/bc/adt/discovery'] },
      /objectUris|Invalid arguments/u,
      false,
    );
  });

  it('rejects connect baseUrl/systemId ambiguity through the exact shared operation boundary', async () => {
    const args = {
      baseUrl: connArgs().baseUrl,
      systemId: 'MOCK',
      username: 'DEVELOPER',
      password,
    };
    const fine = await callTool('sap_connect', args);
    const facade = await callTool('sap_admin', { ...args, action: 'connect' });
    assert.equal(fine.raw?.isError, true);
    assert.equal(facade.raw?.isError, true);
    assert.equal(facade.json, fine.json);
    assert.match(
      String(fine.json),
      /`baseUrl` and `systemId` are mutually exclusive/u,
    );
  });

  it('rejects cross-action fields before client resolution', async () => {
    await assertRejectedBeforeResolution(
      { action: 'system_info', filter: 'CTS' },
      /does not accept filter|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'discovery', scope: 'system' },
      /does not accept scope|Invalid arguments/u,
    );
  });

  it('rejects unknown and irrelevant fields before client resolution', async () => {
    await assertRejectedBeforeResolution(
      { action: 'system_info', unexpected: true },
      /unexpected|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'discovery', objectName: 'ZCL_EXAMPLE' },
      /objectName|Invalid arguments/u,
    );
  });

  it('rejects raw URI escape hatches before client resolution', async () => {
    await assertRejectedBeforeResolution(
      {
        action: 'system_info',
        objectUri: '/sap/bc/adt/core/systeminformation',
      },
      /objectUri|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'discovery', objectUris: ['/sap/bc/adt/discovery'] },
      /objectUris|Invalid arguments/u,
    );
  });

  it('rejects invalid scope values before client resolution', async () => {
    await assertRejectedBeforeResolution(
      { action: 'system_info', scope: 'everything' },
      /scope|Invalid arguments/u,
    );
  });
});
