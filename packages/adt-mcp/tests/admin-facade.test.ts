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

const ADMIN_FINE_ACTIONS = {
  system_info: 'system_info',
  discovery: 'discovery',
  list_flp_catalogs: 'flp_list_catalogs',
  list_flp_groups: 'flp_list_groups',
  list_flp_tiles: 'flp_list_tiles',
  get_flp_tile: 'flp_get_tile',
  list_pses: 'certificates_list_pses',
  list_certs: 'certificates_list',
  upload_cert: 'certificates_upload',
  delete_cert: 'certificates_delete',
  call_rfc: 'rfc',
  gcts_list_repos: 'gcts_list_repos',
  gcts_get_repo: 'gcts_get_repo',
  gcts_list_branches: 'gcts_list_branches',
  gcts_log: 'gcts_log',
  gcts_config: 'gcts_config_get',
  gcts_create_branch: 'gcts_create_branch',
  gcts_checkout_branch: 'gcts_checkout_branch',
  gcts_switch_branch: 'gcts_switch_branch',
  gcts_create_repo: 'gcts_create_repo',
  gcts_clone_repo: 'gcts_clone_repo',
  gcts_delete_repo: 'gcts_delete_repo',
  gcts_pull: 'gcts_pull',
  gcts_commit: 'gcts_commit',
  gcts_push: 'gcts_push',
  gcts_delete_branch: 'gcts_delete_branch',
} as const;

type AdminFineFacadeAction =
  | (typeof ADMIN_FINE_ACTIONS)[keyof typeof ADMIN_FINE_ACTIONS]
  | 'gcts_config_list'
  | 'gcts_config_set'
  | 'gcts_config_unset';

async function assertAdminParity(
  fineName: keyof typeof ADMIN_FINE_ACTIONS,
  args: Record<string, unknown>,
  action: AdminFineFacadeAction = ADMIN_FINE_ACTIONS[fineName],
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

function assertExactDuplicateEndpoint(
  endpointPrefix: string,
  expectedPrefix = endpointPrefix,
  label = endpointPrefix,
): void {
  const urls = mockAdt.requests
    .map((request) => request.url)
    .filter((url) => url.startsWith(endpointPrefix));
  assert.equal(urls.length, 2, `fine and facade each use exactly one ${label}`);
  assert.equal(urls[1], urls[0], 'facade uses the exact fine-grained endpoint');
  assert.ok(
    urls[0]?.startsWith(expectedPrefix),
    `expected ${expectedPrefix}, got ${urls[0]}`,
  );
}

function assertExactDuplicateEndpointMethod(
  endpointPrefix: string,
  method: string,
  label: string,
): readonly { url: string; body: string }[] {
  const matches = mockAdt.requests.filter(
    (request) =>
      request.method === method && request.url.startsWith(endpointPrefix),
  );
  assert.equal(
    matches.length,
    2,
    `fine and facade each use exactly one ${method} ${label}`,
  );
  assert.equal(
    matches[1]?.url,
    matches[0]?.url,
    'facade uses the exact fine-grained endpoint',
  );
  return matches.map(({ url, body }) => ({ url, body }));
}

function assertExactDuplicatePageBuilderEndpoint(expectedPrefix: string): void {
  assertExactDuplicateEndpoint(
    '/sap/opu/odata/UI2/PAGE_BUILDER_PERS/',
    expectedPrefix,
    'FLP read',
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

describe('sap_admin canonical facade integration', () => {
  beforeAll(async () => {
    mockAdt = createMockAdtServer();
    port = (await mockAdt.start()).port;
    mcpServer = createMcpServer({
      toolSurface: 'both',
      writeSafetyPolicy: {
        readOnly: false,
        allowWrites: true,
        allowDestructiveDelete: true,
        allowExternalSideEffects: true,
        allowTransportMutation: true,
      },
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

  it('dispatches certificates_list_pses with exact output parity and exact PSE endpoint', async () => {
    await mockAdt.reset();
    await assertAdminParity('list_pses', {});
    assertExactDuplicateEndpoint(
      '/sap/bc/adt/system/security/pses',
      '/sap/bc/adt/system/security/pses',
      'STRUST PSE list read',
    );
    assert.ok(
      !mockAdt.requests.some((request) => request.url.includes('certificates')),
    );
  });

  it('dispatches certificates_list with exact output parity and exact certificate-list endpoint', async () => {
    await mockAdt.reset();
    await assertAdminParity('list_certs', {
      context: 'SSLC',
      applic: 'DFAULT',
    });
    assertExactDuplicateEndpoint(
      '/sap/bc/adt/system/security/pses/SSLC/DFAULT/certificates',
      '/sap/bc/adt/system/security/pses/SSLC/DFAULT/certificates',
      'STRUST certificate list read',
    );
  });

  it('dispatches certificates_upload with exact output parity and exact POST endpoint/body behavior', async () => {
    await mockAdt.reset();
    const pem =
      '-----BEGIN CERTIFICATE-----\nMIIBIjANmock==\n-----END CERTIFICATE-----\n';
    await assertAdminParity('upload_cert', {
      context: 'SSLC',
      applic: 'DFAULT',
      pem,
    });
    const matches = assertExactDuplicateEndpointMethod(
      '/sap/bc/adt/system/security/pses/SSLC/DFAULT/certificates',
      'POST',
      'STRUST certificate upload',
    );
    assert.equal(matches[0]?.body, pem);
    assert.equal(matches[1]?.body, pem);
  });

  it('dispatches certificates_delete with exact output parity and exact DELETE endpoint', async () => {
    await mockAdt.reset();
    await assertAdminParity('delete_cert', {
      context: 'SSLC',
      applic: 'DFAULT',
      certId: '1',
    });
    assertExactDuplicateEndpointMethod(
      '/sap/bc/adt/system/security/pses/SSLC/DFAULT/certificates/1',
      'DELETE',
      'STRUST certificate delete',
    );
    const fine = await callTool('delete_cert', {
      ...connArgs(),
      context: 'SSLC',
      applic: 'DFAULT',
      certId: '1',
    });
    assert.deepEqual(fine.json, {
      ok: true,
      context: 'SSLC',
      applic: 'DFAULT',
      certId: '1',
    });
  });

  it('dispatches rfc with exact output parity and exact SOAP endpoint/body behavior', async () => {
    await mockAdt.reset();
    await assertAdminParity('call_rfc', {
      functionModule: 'STFC_CONNECTION',
      parameters: { REQUTEXT: 'hello' },
    });
    const matches = assertExactDuplicateEndpointMethod(
      '/sap/bc/soap/rfc',
      'POST',
      'SOAP RFC invocation',
    );
    assert.ok(
      matches[0]?.url.includes('sap-client=100'),
      'fine-grained client field is present in the exact shared RFC endpoint behavior',
    );
    assert.equal(matches[1]?.body, matches[0]?.body);
    const facade = await callTool('sap_admin', {
      ...connArgs(),
      action: 'rfc',
      functionModule: 'STFC_CONNECTION',
      parameters: { REQUTEXT: 'hello' },
    });
    assert.deepEqual(facade.json, {
      ECHOTEXT: 'hello',
      RESPTEXT: 'MOCK SAP SYSTEM Sysid: MCK',
    });
  });

  it('preserves exact fine-grained rfc sap-client endpoint behavior', async () => {
    await mockAdt.reset();
    await assertAdminParity('call_rfc', {
      client: '200',
      functionModule: 'STFC_CONNECTION',
      parameters: { REQUTEXT: 'hello' },
    });
    const matches = assertExactDuplicateEndpointMethod(
      '/sap/bc/soap/rfc',
      'POST',
      'SOAP RFC invocation with client override',
    );
    assert.ok(matches[0]?.url.includes('sap-client=200'));
    assert.equal(matches[1]?.url, matches[0]?.url);
  });

  it('preserves exact rfc generic error prefix at an error boundary', async () => {
    const args = {
      baseUrl: 'http://127.0.0.1:1',
      username: 'DEVELOPER',
      password,
      client: '100',
      functionModule: 'STFC_CONNECTION',
    };
    const fine = await callTool('call_rfc', args);
    const facade = await callTool('sap_admin', { ...args, action: 'rfc' });
    assert.equal(fine.raw?.isError, true);
    assert.equal(facade.raw?.isError, true);
    assert.equal(facade.json, fine.json);
    assert.match(String(fine.json), /^call_rfc failed: /u);
  });

  it('dispatches gcts_list_repos with exact fine-grained output parity and exact repository-list endpoint', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_list_repos', {});
    assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository',
      'GET',
      'gCTS repository list read',
    );
  });

  it('dispatches gcts_get_repo with exact fine-grained output parity and exact repository endpoint', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_get_repo', { rid: 'example-repo' });
    assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository/example-repo',
      'GET',
      'gCTS repository get read',
    );
  });

  it('dispatches gcts_list_branches with exact fine-grained output parity and exact branch endpoint', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_list_branches', { rid: 'example-repo' });
    assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository/example-repo/branches',
      'GET',
      'gCTS branch list read',
    );
  });

  it('dispatches gcts_log with exact fine-grained output parity and exact commit-log endpoint', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_log', { rid: 'example-repo' });
    assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository/example-repo/getCommit',
      'GET',
      'gCTS commit log read',
    );
  });

  it('dispatches gcts_create_repo with exact fine-grained output parity, endpoint, and default body construction', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_create_repo', {
      rid: 'new-repo',
      url: 'https://example.com/git/new-repo',
    });
    const matches = assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository',
      'POST',
      'gCTS repository create',
    );
    const expectedBody = {
      repository: 'new-repo',
      data: {
        rid: 'new-repo',
        name: 'new-repo',
        vsid: '6IT',
        url: 'https://example.com/git/new-repo',
        role: 'SOURCE',
        type: 'GITHUB',
        connection: 'ssl',
      },
    };
    assert.deepEqual(JSON.parse(matches[0]?.body ?? ''), expectedBody);
    assert.deepEqual(JSON.parse(matches[1]?.body ?? ''), expectedBody);
    assert.equal(matches[1]?.body, matches[0]?.body);
  });

  it('preserves exact gcts_create_repo explicit role/type/vsid/config/token body construction', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_create_repo', {
      rid: 'new-repo',
      url: 'https://example.com/git/new-repo',
      vsid: '7IT',
      role: 'TARGET',
      type: 'GIT',
      startingFolder: 'src/custom',
      vcsToken: 'redacted-vcs-token-marker',
    });
    const matches = assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository',
      'POST',
      'gCTS repository create with explicit config',
    );
    const expectedBody = {
      repository: 'new-repo',
      data: {
        rid: 'new-repo',
        name: 'new-repo',
        vsid: '7IT',
        url: 'https://example.com/git/new-repo',
        role: 'TARGET',
        type: 'GIT',
        connection: 'ssl',
        config: [
          { key: 'VCS_TARGET_DIR', value: 'src/custom' },
          { key: 'CLIENT_VCS_AUTH_TOKEN', value: 'redacted-vcs-token-marker' },
        ],
      },
    };
    assert.deepEqual(JSON.parse(matches[0]?.body ?? ''), expectedBody);
    assert.deepEqual(JSON.parse(matches[1]?.body ?? ''), expectedBody);
    assert.equal(matches[1]?.body, matches[0]?.body);
  });

  it('dispatches gcts_clone_repo with exact fine-grained output parity and exact POST endpoint', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_clone_repo', { rid: 'example-repo' });
    assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository/example-repo/clone',
      'POST',
      'gCTS repository clone',
    );
  });

  it('dispatches gcts_pull with exact fine-grained output parity and exact GET endpoint', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_pull', { rid: 'example-repo' });
    assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository/example-repo/pullByCommit',
      'GET',
      'gCTS repository pull',
    );
  });

  it('dispatches gcts_delete_repo with exact fine-grained output parity and exact DELETE endpoint', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_delete_repo', { rid: 'example-repo' });
    assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository/example-repo',
      'DELETE',
      'gCTS repository delete',
    );
  });

  it('dispatches gcts_push with exact fine-grained output parity and exact GET endpoint', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_push', { rid: 'example-repo' });
    assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository/example-repo/push',
      'GET',
      'gCTS repository push',
    );
  });

  it('dispatches gcts_delete_branch with exact fine-grained output parity and exact DELETE endpoint', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_delete_branch', {
      rid: 'example-repo',
      name: 'feature/delete',
    });
    assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository/example-repo/branches/feature/delete',
      'DELETE',
      'gCTS branch delete',
    );
  });

  it('dispatches gcts_commit package fallback with exact output parity, endpoint, default message, and uppercase rid body', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_commit', { rid: 'mixed-repo' });
    const matches = assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository/mixed-repo/commit',
      'POST',
      'gCTS package fallback commit',
    );
    const expectedBody = {
      message: 'Export package MIXED-REPO',
      autoPush: 'true',
      objects: [{ object: 'MIXED-REPO', type: 'FULL_PACKAGE' }],
    };
    assert.deepEqual(JSON.parse(matches[0]?.body ?? ''), expectedBody);
    assert.deepEqual(JSON.parse(matches[1]?.body ?? ''), expectedBody);
    assert.equal(matches[1]?.body, matches[0]?.body);
  });

  it('preserves exact gcts_commit explicit devc, explicit message, uppercase package, and optional description body', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_commit', {
      rid: 'example-repo',
      devc: 'zmock_pkg',
      message: 'Explicit commit message',
      description: 'Long commit description',
    });
    const matches = assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository/example-repo/commit',
      'POST',
      'gCTS explicit package commit',
    );
    const expectedBody = {
      message: 'Explicit commit message',
      autoPush: 'true',
      objects: [{ object: 'ZMOCK_PKG', type: 'FULL_PACKAGE' }],
      description: 'Long commit description',
    };
    assert.deepEqual(JSON.parse(matches[0]?.body ?? ''), expectedBody);
    assert.deepEqual(JSON.parse(matches[1]?.body ?? ''), expectedBody);
    assert.equal(matches[1]?.body, matches[0]?.body);
  });

  it('preserves exact gcts_commit transport corrnr object and default transport message body', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_commit', {
      rid: 'example-repo',
      corrnr: 'DEVK900001',
    });
    const matches = assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository/example-repo/commit',
      'POST',
      'gCTS transport commit',
    );
    const expectedBody = {
      message: 'Transport DEVK900001',
      autoPush: 'true',
      objects: [{ object: 'DEVK900001', type: 'TRANSPORT' }],
    };
    assert.deepEqual(JSON.parse(matches[0]?.body ?? ''), expectedBody);
    assert.deepEqual(JSON.parse(matches[1]?.body ?? ''), expectedBody);
    assert.equal(matches[1]?.body, matches[0]?.body);
  });

  it('dispatches gcts_config_get with exact fine-grained get output parity and exact config-key endpoint', async () => {
    await mockAdt.reset();
    await assertAdminParity(
      'gcts_config',
      { rid: 'example-repo', action: 'get', key: 'VCS_TARGET_DIR' },
      'gcts_config_get',
    );
    assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository/example-repo/config/VCS_TARGET_DIR',
      'GET',
      'gCTS config get read',
    );
  });

  it('dispatches gcts_config_list with exact fine-grained list output parity and exact repository endpoint', async () => {
    await mockAdt.reset();
    await assertAdminParity(
      'gcts_config',
      { rid: 'example-repo', action: 'list' },
      'gcts_config_list',
    );
    assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository/example-repo',
      'GET',
      'gCTS repository read backing config list',
    );
    assert.ok(
      !mockAdt.requests.some((request) => request.url.includes('/config')),
      'config list reuses the repository read and performs no config-key endpoint call',
    );
  });

  it('dispatches gcts_config_set with exact fine-grained set output parity and exact POST endpoint/body behavior', async () => {
    await mockAdt.reset();
    await assertAdminParity(
      'gcts_config',
      {
        rid: 'example-repo',
        action: 'set',
        key: 'MY_KEY',
        value: 'my-value',
      },
      'gcts_config_set',
    );
    const matches = assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository/example-repo/config',
      'POST',
      'gCTS config set',
    );
    assert.equal(
      matches[0]?.body,
      JSON.stringify({ key: 'MY_KEY', value: 'my-value' }),
    );
    assert.equal(matches[1]?.body, matches[0]?.body);
    assert.ok(
      !mockAdt.requests.some(
        (request) =>
          request.method === 'POST' &&
          request.url.startsWith(
            '/sap/bc/cts_abapvcs/repository/example-repo/config/',
          ),
      ),
      'config set uses the collection endpoint and performs no config-key POST',
    );
  });

  it('dispatches gcts_config_unset with exact fine-grained unset output parity and exact DELETE endpoint', async () => {
    await mockAdt.reset();
    await assertAdminParity(
      'gcts_config',
      { rid: 'example-repo', action: 'unset', key: 'MY_KEY' },
      'gcts_config_unset',
    );
    assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository/example-repo/config/MY_KEY',
      'DELETE',
      'gCTS config unset',
    );
    assert.ok(
      !mockAdt.requests.some(
        (request) =>
          request.method === 'POST' && request.url.includes('/config'),
      ),
      'config unset performs no config collection POST',
    );
  });

  it('dispatches gcts_create_branch with exact fine-grained output parity and exact POST endpoint/body behavior', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_create_branch', {
      rid: 'example-repo',
      name: 'feature/no-flags',
    });
    const matches = assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository/example-repo/branches',
      'POST',
      'gCTS branch create',
    );
    const expectedBody = JSON.stringify({
      branch: 'feature/no-flags',
      type: 'global',
      isSymbolic: false,
      isPeeled: false,
    });
    assert.equal(matches[0]?.body, expectedBody);
    assert.equal(matches[1]?.body, expectedBody);
  });

  it('preserves exact gcts_create_branch local/symbolic/peeled body construction', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_create_branch', {
      rid: 'example-repo',
      name: 'feature/local',
      localOnly: true,
      symbolic: true,
      peeled: true,
    });
    const matches = assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository/example-repo/branches',
      'POST',
      'gCTS local branch create',
    );
    const expectedBody = JSON.stringify({
      branch: 'feature/local',
      type: 'local',
      isSymbolic: true,
      isPeeled: true,
    });
    assert.equal(matches[0]?.body, expectedBody);
    assert.equal(matches[1]?.body, expectedBody);
  });

  it('dispatches gcts_checkout_branch with explicit currentBranch without repository auto-detection', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_checkout_branch', {
      rid: 'example-repo',
      branch: 'feature',
      currentBranch: 'current-main',
    });
    const matches = assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository/example-repo/branches/current-main/switch',
      'GET',
      'gCTS branch checkout',
    );
    assert.ok(matches[0]?.url.includes('branch=feature'));
    assert.equal(matches[1]?.url, matches[0]?.url);
    assert.ok(
      !mockAdt.requests.some(
        (request) =>
          request.url.split('?')[0] ===
          '/sap/bc/cts_abapvcs/repository/example-repo',
      ),
      'explicit currentBranch must avoid repository auto-detection',
    );
  });

  it('dispatches gcts_switch_branch with explicit currentBranch without repository auto-detection', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_switch_branch', {
      rid: 'example-repo',
      target: 'feature',
      currentBranch: 'current-main',
    });
    const matches = assertExactDuplicateEndpointMethod(
      '/sap/bc/cts_abapvcs/repository/example-repo/branches/current-main/switch',
      'GET',
      'gCTS branch switch',
    );
    assert.ok(matches[0]?.url.includes('branch=feature'));
    assert.equal(matches[1]?.url, matches[0]?.url);
    assert.ok(
      !mockAdt.requests.some(
        (request) =>
          request.url.split('?')[0] ===
          '/sap/bc/cts_abapvcs/repository/example-repo',
      ),
      'explicit currentBranch must avoid repository auto-detection',
    );
  });

  it('preserves omitted-currentBranch checkout auto-detection endpoint order and count', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_checkout_branch', {
      rid: 'example-repo',
      branch: 'feature',
    });
    const relevantPaths = mockAdt.requests
      .filter(
        (request) =>
          request.method === 'GET' &&
          request.url.startsWith('/sap/bc/cts_abapvcs/repository/example-repo'),
      )
      .map((request) => request.url.split('?')[0]);
    assert.deepEqual(relevantPaths, [
      '/sap/bc/cts_abapvcs/repository/example-repo',
      '/sap/bc/cts_abapvcs/repository/example-repo/branches/main/switch',
      '/sap/bc/cts_abapvcs/repository/example-repo',
      '/sap/bc/cts_abapvcs/repository/example-repo/branches/main/switch',
    ]);
  });

  it('preserves omitted-currentBranch switch auto-detection endpoint order and count', async () => {
    await mockAdt.reset();
    await assertAdminParity('gcts_switch_branch', {
      rid: 'example-repo',
      target: 'feature',
    });
    const relevantPaths = mockAdt.requests
      .filter(
        (request) =>
          request.method === 'GET' &&
          request.url.startsWith('/sap/bc/cts_abapvcs/repository/example-repo'),
      )
      .map((request) => request.url.split('?')[0]);
    assert.deepEqual(relevantPaths, [
      '/sap/bc/cts_abapvcs/repository/example-repo',
      '/sap/bc/cts_abapvcs/repository/example-repo/branches/main/switch',
      '/sap/bc/cts_abapvcs/repository/example-repo',
      '/sap/bc/cts_abapvcs/repository/example-repo/branches/main/switch',
    ]);
  });

  it('preserves exact fine-grained gCTS error prefixes at an error boundary', async () => {
    const args = {
      baseUrl: 'http://127.0.0.1:1',
      username: 'DEVELOPER',
      password,
      client: '100',
    };
    const cases = [
      ['gcts_list_repos', 'gcts_list_repos', {}, 'gcts_list_repos failed: '],
      [
        'gcts_get_repo',
        'gcts_get_repo',
        { rid: 'example-repo' },
        'gcts_get_repo failed: ',
      ],
      [
        'gcts_list_branches',
        'gcts_list_branches',
        { rid: 'example-repo' },
        'gcts_list_branches failed: ',
      ],
      ['gcts_log', 'gcts_log', { rid: 'example-repo' }, 'gcts_log failed: '],
      [
        'gcts_create_repo',
        'gcts_create_repo',
        { rid: 'example-repo', url: 'https://example.com/git/example-repo' },
        'gcts_create_repo failed: ',
      ],
      [
        'gcts_clone_repo',
        'gcts_clone_repo',
        { rid: 'example-repo' },
        'gcts_clone_repo failed: ',
      ],
      [
        'gcts_delete_repo',
        'gcts_delete_repo',
        { rid: 'example-repo' },
        'gcts_delete_repo failed: ',
      ],
      ['gcts_pull', 'gcts_pull', { rid: 'example-repo' }, 'gcts_pull failed: '],
      ['gcts_push', 'gcts_push', { rid: 'example-repo' }, 'gcts_push failed: '],
      [
        'gcts_delete_branch',
        'gcts_delete_branch',
        { rid: 'example-repo', name: 'feature-error' },
        'gcts_delete_branch failed: ',
      ],
      [
        'gcts_commit',
        'gcts_commit',
        { rid: 'example-repo' },
        'gcts_commit failed: ',
      ],
      [
        'gcts_config',
        'gcts_config_get',
        { rid: 'example-repo', action: 'get', key: 'VCS_TARGET_DIR' },
        'gcts_config failed: ',
      ],
      [
        'gcts_config',
        'gcts_config_list',
        { rid: 'example-repo', action: 'list' },
        'gcts_config failed: ',
      ],
      [
        'gcts_config',
        'gcts_config_set',
        {
          rid: 'example-repo',
          action: 'set',
          key: 'MY_KEY',
          value: 'my-value',
        },
        'gcts_config failed: ',
      ],
      [
        'gcts_config',
        'gcts_config_unset',
        { rid: 'example-repo', action: 'unset', key: 'MY_KEY' },
        'gcts_config failed: ',
      ],
      [
        'gcts_create_branch',
        'gcts_create_branch',
        { rid: 'example-repo', name: 'feature/error' },
        'gcts_create_branch failed: ',
      ],
      [
        'gcts_checkout_branch',
        'gcts_checkout_branch',
        {
          rid: 'example-repo',
          branch: 'feature/error',
          currentBranch: 'main',
        },
        'gcts_checkout_branch failed: ',
      ],
      [
        'gcts_switch_branch',
        'gcts_switch_branch',
        {
          rid: 'example-repo',
          target: 'feature/error',
          currentBranch: 'main',
        },
        'gcts_switch_branch failed: ',
      ],
    ] as const;

    for (const [fineName, facadeAction, actionArgs, prefix] of cases) {
      const fine = await callTool(fineName, { ...args, ...actionArgs });
      const facade = await callTool('sap_admin', {
        ...args,
        ...actionArgs,
        action: facadeAction,
      });
      assert.equal(fine.raw?.isError, true, `${fineName} must fail`);
      assert.equal(facade.raw?.isError, true, `${facadeAction} must fail`);
      assert.equal(facade.json, fine.json);
      assert.ok(
        String(fine.json).startsWith(prefix),
        `${fineName} must preserve prefix ${prefix}`,
      );
    }
  });

  it('rejects gCTS missing, empty, cross-action, mutation, raw URI, and unknown fields before client resolution', async () => {
    for (const args of [
      { action: 'gcts_get_repo' },
      { action: 'gcts_get_repo', rid: '' },
      { action: 'gcts_list_branches' },
      { action: 'gcts_list_branches', rid: '' },
      { action: 'gcts_log' },
      { action: 'gcts_log', rid: '' },
      { action: 'gcts_create_repo' },
      { action: 'gcts_create_repo', rid: 'example-repo' },
      {
        action: 'gcts_create_repo',
        url: 'https://example.com/git/example-repo',
      },
      {
        action: 'gcts_create_repo',
        rid: '',
        url: 'https://example.com/git/example-repo',
      },
      { action: 'gcts_create_repo', rid: 'example-repo', url: '' },
      {
        action: 'gcts_create_repo',
        rid: 'example-repo',
        url: 'https://example.com/git/example-repo',
        vsid: '',
      },
      {
        action: 'gcts_create_repo',
        rid: 'example-repo',
        url: 'https://example.com/git/example-repo',
        startingFolder: '',
      },
      {
        action: 'gcts_create_repo',
        rid: 'example-repo',
        url: 'https://example.com/git/example-repo',
        vcsToken: '',
      },
      {
        action: 'gcts_create_repo',
        rid: 'example-repo',
        url: 'https://example.com/git/example-repo',
        role: 'OWNER',
      },
      {
        action: 'gcts_create_repo',
        rid: 'example-repo',
        url: 'https://example.com/git/example-repo',
        type: 'GITLAB',
      },
      {
        action: 'gcts_create_repo',
        rid: 'example-repo',
        url: 'https://example.com/git/example-repo',
        name: 'feature/cross',
      },
      {
        action: 'gcts_create_repo',
        rid: 'example-repo',
        url: 'https://example.com/git/example-repo',
        key: 'VCS_TARGET_DIR',
      },
      {
        action: 'gcts_create_repo',
        rid: 'example-repo',
        url: 'https://example.com/git/example-repo',
        corrnr: 'DEVK900001',
      },
      {
        action: 'gcts_create_repo',
        rid: 'example-repo',
        url: 'https://example.com/git/example-repo',
        objectUri: '/sap/bc/cts_abapvcs/repository',
      },
      {
        action: 'gcts_create_repo',
        rid: 'example-repo',
        url: 'https://example.com/git/example-repo',
        dryRun: true,
      },
      {
        action: 'gcts_create_repo',
        rid: 'example-repo',
        url: 'https://example.com/git/example-repo',
        unexpected: true,
      },
      { action: 'gcts_clone_repo' },
      { action: 'gcts_clone_repo', rid: '' },
      {
        action: 'gcts_clone_repo',
        rid: 'example-repo',
        url: 'https://example.com/git/example-repo',
      },
      {
        action: 'gcts_clone_repo',
        rid: 'example-repo',
        target: 'feature/cross',
      },
      {
        action: 'gcts_clone_repo',
        rid: 'example-repo',
        corrnr: 'DEVK900001',
      },
      {
        action: 'gcts_clone_repo',
        rid: 'example-repo',
        objectUris: ['/sap/bc/cts_abapvcs/repository/example-repo/clone'],
      },
      { action: 'gcts_clone_repo', rid: 'example-repo', activate: true },
      { action: 'gcts_clone_repo', rid: 'example-repo', unexpected: true },
      { action: 'gcts_delete_repo' },
      { action: 'gcts_delete_repo', rid: '' },
      {
        action: 'gcts_delete_repo',
        rid: 'example-repo',
        url: 'https://example.com/git/example-repo',
      },
      {
        action: 'gcts_delete_repo',
        rid: 'example-repo',
        branch: 'feature/cross',
      },
      {
        action: 'gcts_delete_repo',
        rid: 'example-repo',
        corrnr: 'DEVK900001',
      },
      {
        action: 'gcts_delete_repo',
        rid: 'example-repo',
        devc: 'ZMOCK_PKG',
      },
      {
        action: 'gcts_delete_repo',
        rid: 'example-repo',
        message: 'commit leakage',
      },
      {
        action: 'gcts_delete_repo',
        rid: 'example-repo',
        description: 'commit leakage',
      },
      {
        action: 'gcts_delete_repo',
        rid: 'example-repo',
        key: 'MY_KEY',
      },
      {
        action: 'gcts_delete_repo',
        rid: 'example-repo',
        objectUri: '/sap/bc/cts_abapvcs/repository/example-repo',
      },
      {
        action: 'gcts_delete_repo',
        rid: 'example-repo',
        objectUris: ['/sap/bc/cts_abapvcs/repository/example-repo'],
      },
      { action: 'gcts_delete_repo', rid: 'example-repo', activate: true },
      { action: 'gcts_delete_repo', rid: 'example-repo', dryRun: true },
      { action: 'gcts_delete_repo', rid: 'example-repo', releaseAll: true },
      { action: 'gcts_delete_repo', rid: 'example-repo', recursive: true },
      { action: 'gcts_delete_repo', rid: 'example-repo', unexpected: true },
      { action: 'gcts_pull' },
      { action: 'gcts_pull', rid: '' },
      {
        action: 'gcts_pull',
        rid: 'example-repo',
        vcsToken: 'must-not-be-here',
      },
      {
        action: 'gcts_pull',
        rid: 'example-repo',
        branch: 'feature/cross',
      },
      {
        action: 'gcts_pull',
        rid: 'example-repo',
        message: 'commit leakage',
      },
      {
        action: 'gcts_pull',
        rid: 'example-repo',
        objectUri: '/sap/bc/cts_abapvcs/repository/example-repo/pullByCommit',
      },
      { action: 'gcts_pull', rid: 'example-repo', recursive: true },
      { action: 'gcts_pull', rid: 'example-repo', unexpected: true },
      { action: 'gcts_push' },
      { action: 'gcts_push', rid: '' },
      { action: 'gcts_push', rid: 'example-repo', name: 'feature/cross' },
      {
        action: 'gcts_push',
        rid: 'example-repo',
        url: 'https://example.com/git/example-repo',
      },
      { action: 'gcts_push', rid: 'example-repo', key: 'MY_KEY' },
      { action: 'gcts_push', rid: 'example-repo', corrnr: 'DEVK900001' },
      {
        action: 'gcts_push',
        rid: 'example-repo',
        objectUri: '/sap/bc/cts_abapvcs/repository/example-repo/push',
      },
      {
        action: 'gcts_push',
        rid: 'example-repo',
        objectUris: ['/sap/bc/cts_abapvcs/repository/example-repo/push'],
      },
      { action: 'gcts_push', rid: 'example-repo', activate: true },
      { action: 'gcts_push', rid: 'example-repo', dryRun: true },
      { action: 'gcts_push', rid: 'example-repo', releaseAll: true },
      { action: 'gcts_push', rid: 'example-repo', recursive: true },
      { action: 'gcts_push', rid: 'example-repo', operation: 'push' },
      {
        action: 'gcts_push',
        rid: 'example-repo',
        parameters: { operation: 'push' },
      },
      { action: 'gcts_push', rid: 'example-repo', unexpected: true },
      { action: 'gcts_delete_branch' },
      { action: 'gcts_delete_branch', rid: 'example-repo' },
      { action: 'gcts_delete_branch', name: 'feature-delete' },
      { action: 'gcts_delete_branch', rid: '', name: 'feature-delete' },
      { action: 'gcts_delete_branch', rid: 'example-repo', name: '' },
      {
        action: 'gcts_delete_branch',
        rid: 'example-repo',
        name: 'feature-delete',
        branch: 'feature/cross',
      },
      {
        action: 'gcts_delete_branch',
        rid: 'example-repo',
        name: 'feature-delete',
        target: 'feature/cross',
      },
      {
        action: 'gcts_delete_branch',
        rid: 'example-repo',
        name: 'feature-delete',
        currentBranch: 'main',
      },
      {
        action: 'gcts_delete_branch',
        rid: 'example-repo',
        name: 'feature-delete',
        localOnly: true,
      },
      {
        action: 'gcts_delete_branch',
        rid: 'example-repo',
        name: 'feature-delete',
        symbolic: true,
      },
      {
        action: 'gcts_delete_branch',
        rid: 'example-repo',
        name: 'feature-delete',
        peeled: true,
      },
      {
        action: 'gcts_delete_branch',
        rid: 'example-repo',
        name: 'feature-delete',
        url: 'https://example.com/git/example-repo',
      },
      {
        action: 'gcts_delete_branch',
        rid: 'example-repo',
        name: 'feature-delete',
        key: 'MY_KEY',
      },
      {
        action: 'gcts_delete_branch',
        rid: 'example-repo',
        name: 'feature-delete',
        value: 'my-value',
      },
      {
        action: 'gcts_delete_branch',
        rid: 'example-repo',
        name: 'feature-delete',
        message: 'commit leakage',
      },
      {
        action: 'gcts_delete_branch',
        rid: 'example-repo',
        name: 'feature-delete',
        corrnr: 'DEVK900001',
      },
      {
        action: 'gcts_delete_branch',
        rid: 'example-repo',
        name: 'feature-delete',
        objectUri:
          '/sap/bc/cts_abapvcs/repository/example-repo/branches/feature-delete',
      },
      {
        action: 'gcts_delete_branch',
        rid: 'example-repo',
        name: 'feature-delete',
        objectUris: [
          '/sap/bc/cts_abapvcs/repository/example-repo/branches/feature-delete',
        ],
      },
      {
        action: 'gcts_delete_branch',
        rid: 'example-repo',
        name: 'feature-delete',
        activate: true,
      },
      {
        action: 'gcts_delete_branch',
        rid: 'example-repo',
        name: 'feature-delete',
        operation: 'delete',
      },
      {
        action: 'gcts_delete_branch',
        rid: 'example-repo',
        name: 'feature-delete',
        parameters: { operation: 'delete' },
      },
      {
        action: 'gcts_delete_branch',
        rid: 'example-repo',
        name: 'feature-delete',
        unexpected: true,
      },
      { action: 'gcts_commit' },
      { action: 'gcts_commit', rid: '' },
      { action: 'gcts_commit', rid: 'example-repo', message: '' },
      { action: 'gcts_commit', rid: 'example-repo', description: '' },
      { action: 'gcts_commit', rid: 'example-repo', corrnr: '' },
      { action: 'gcts_commit', rid: 'example-repo', devc: '' },
      {
        action: 'gcts_commit',
        rid: 'example-repo',
        corrnr: 'DEVK900001',
        devc: 'ZMOCK_PKG',
      },
      {
        action: 'gcts_commit',
        rid: 'example-repo',
        url: 'https://example.com/git/example-repo',
      },
      { action: 'gcts_commit', rid: 'example-repo', key: 'MY_KEY' },
      { action: 'gcts_commit', rid: 'example-repo', branch: 'feature/cross' },
      { action: 'gcts_commit', rid: 'example-repo', target: 'feature/cross' },
      { action: 'gcts_commit', rid: 'example-repo', currentBranch: 'main' },
      {
        action: 'gcts_commit',
        rid: 'example-repo',
        vcsToken: 'must-not-be-here',
      },
      {
        action: 'gcts_commit',
        rid: 'example-repo',
        parameters: { operation: 'commit' },
      },
      {
        action: 'gcts_commit',
        rid: 'example-repo',
        objectUri: '/sap/bc/cts_abapvcs/repository/example-repo/commit',
      },
      {
        action: 'gcts_commit',
        rid: 'example-repo',
        objectUris: ['/sap/bc/cts_abapvcs/repository/example-repo/commit'],
      },
      { action: 'gcts_commit', rid: 'example-repo', activate: true },
      { action: 'gcts_commit', rid: 'example-repo', dryRun: true },
      { action: 'gcts_commit', rid: 'example-repo', releaseAll: true },
      { action: 'gcts_commit', rid: 'example-repo', recursive: true },
      { action: 'gcts_commit', rid: 'example-repo', operation: 'commit' },
      { action: 'gcts_commit', rid: 'example-repo', unexpected: true },
      { action: 'gcts_config_get', rid: 'example-repo' },
      { action: 'gcts_config_get', key: 'VCS_TARGET_DIR' },
      { action: 'gcts_config_get', rid: '', key: 'VCS_TARGET_DIR' },
      { action: 'gcts_config_get', rid: 'example-repo', key: '' },
      { action: 'gcts_config_list' },
      { action: 'gcts_config_list', rid: '' },
      { action: 'gcts_config_set', key: 'MY_KEY', value: 'my-value' },
      { action: 'gcts_config_set', rid: 'example-repo', value: 'my-value' },
      { action: 'gcts_config_set', rid: 'example-repo', key: 'MY_KEY' },
      {
        action: 'gcts_config_set',
        rid: '',
        key: 'MY_KEY',
        value: 'my-value',
      },
      {
        action: 'gcts_config_set',
        rid: 'example-repo',
        key: '',
        value: 'my-value',
      },
      {
        action: 'gcts_config_set',
        rid: 'example-repo',
        key: 'MY_KEY',
        value: '',
      },
      { action: 'gcts_config_unset', key: 'MY_KEY' },
      { action: 'gcts_config_unset', rid: 'example-repo' },
      { action: 'gcts_config_unset', rid: '', key: 'MY_KEY' },
      { action: 'gcts_config_unset', rid: 'example-repo', key: '' },
      {
        action: 'gcts_config_unset',
        rid: 'example-repo',
        key: 'MY_KEY',
        value: 'must-not-be-here',
      },
      {
        action: 'gcts_config_set',
        rid: 'example-repo',
        key: 'MY_KEY',
        value: 'my-value',
        corrnr: 'DEVK900001',
      },
      {
        action: 'gcts_config_unset',
        rid: 'example-repo',
        key: 'MY_KEY',
        branch: 'main',
      },
      {
        action: 'gcts_config_set',
        rid: 'example-repo',
        key: 'MY_KEY',
        value: 'my-value',
        objectUri: '/sap/bc/cts_abapvcs/repository/example-repo/config',
      },
      {
        action: 'gcts_config_unset',
        rid: 'example-repo',
        key: 'MY_KEY',
        unexpected: true,
      },
      { action: 'gcts_create_branch', name: 'feature/x' },
      { action: 'gcts_create_branch', rid: 'example-repo' },
      { action: 'gcts_create_branch', rid: '', name: 'feature/x' },
      { action: 'gcts_create_branch', rid: 'example-repo', name: '' },
      {
        action: 'gcts_create_branch',
        rid: 'example-repo',
        name: 'feature/x',
        localOnly: 'yes',
      },
      {
        action: 'gcts_create_branch',
        rid: 'example-repo',
        name: 'feature/x',
        branch: 'feature/cross',
      },
      {
        action: 'gcts_create_branch',
        rid: 'example-repo',
        name: 'feature/x',
        target: 'feature/cross',
      },
      {
        action: 'gcts_create_branch',
        rid: 'example-repo',
        name: 'feature/x',
        currentBranch: 'main',
      },
      {
        action: 'gcts_create_branch',
        rid: 'example-repo',
        name: 'feature/x',
        corrnr: 'DEVK900001',
      },
      {
        action: 'gcts_create_branch',
        rid: 'example-repo',
        name: 'feature/x',
        objectUri: '/sap/bc/cts_abapvcs/repository/example-repo/branches',
      },
      {
        action: 'gcts_create_branch',
        rid: 'example-repo',
        name: 'feature/x',
        unexpected: true,
      },
      { action: 'gcts_checkout_branch', branch: 'feature/x' },
      { action: 'gcts_checkout_branch', rid: 'example-repo' },
      { action: 'gcts_checkout_branch', rid: '', branch: 'feature/x' },
      { action: 'gcts_checkout_branch', rid: 'example-repo', branch: '' },
      {
        action: 'gcts_checkout_branch',
        rid: 'example-repo',
        branch: 'feature/x',
        currentBranch: '',
      },
      {
        action: 'gcts_checkout_branch',
        rid: 'example-repo',
        branch: 'feature/x',
        name: 'feature/cross',
      },
      {
        action: 'gcts_checkout_branch',
        rid: 'example-repo',
        branch: 'feature/x',
        target: 'feature/cross',
      },
      {
        action: 'gcts_checkout_branch',
        rid: 'example-repo',
        branch: 'feature/x',
        localOnly: true,
      },
      {
        action: 'gcts_checkout_branch',
        rid: 'example-repo',
        branch: 'feature/x',
        corrnr: 'DEVK900001',
      },
      {
        action: 'gcts_checkout_branch',
        rid: 'example-repo',
        branch: 'feature/x',
        objectUris: ['/sap/bc/cts_abapvcs/repository/example-repo'],
      },
      {
        action: 'gcts_checkout_branch',
        rid: 'example-repo',
        branch: 'feature/x',
        unexpected: true,
      },
      { action: 'gcts_switch_branch', target: 'feature/x' },
      { action: 'gcts_switch_branch', rid: 'example-repo' },
      { action: 'gcts_switch_branch', rid: '', target: 'feature/x' },
      { action: 'gcts_switch_branch', rid: 'example-repo', target: '' },
      {
        action: 'gcts_switch_branch',
        rid: 'example-repo',
        target: 'feature/x',
        currentBranch: '',
      },
      {
        action: 'gcts_switch_branch',
        rid: 'example-repo',
        target: 'feature/x',
        name: 'feature/cross',
      },
      {
        action: 'gcts_switch_branch',
        rid: 'example-repo',
        target: 'feature/x',
        branch: 'feature/cross',
      },
      {
        action: 'gcts_switch_branch',
        rid: 'example-repo',
        target: 'feature/x',
        symbolic: true,
      },
      {
        action: 'gcts_switch_branch',
        rid: 'example-repo',
        target: 'feature/x',
        corrnr: 'DEVK900001',
      },
      {
        action: 'gcts_switch_branch',
        rid: 'example-repo',
        target: 'feature/x',
        objectUri: '/sap/bc/cts_abapvcs/repository/example-repo',
      },
      {
        action: 'gcts_switch_branch',
        rid: 'example-repo',
        target: 'feature/x',
        unexpected: true,
      },
      { action: 'gcts_list_repos', rid: 'example-repo' },
      {
        action: 'gcts_list_branches',
        rid: 'example-repo',
        key: 'VCS_TARGET_DIR',
      },
      {
        action: 'gcts_config_list',
        rid: 'example-repo',
        key: 'VCS_TARGET_DIR',
      },
      {
        action: 'gcts_config_get',
        rid: 'example-repo',
        key: 'VCS_TARGET_DIR',
        value: 'src/',
      },
      {
        action: 'gcts_config_get',
        rid: 'example-repo',
        key: 'VCS_TARGET_DIR',
        corrnr: 'DEVK900001',
      },
      { action: 'gcts_list_repos', value: 'my-value' },
      {
        action: 'gcts_get_repo',
        rid: 'example-repo',
        objectUri: '/sap/bc/cts_abapvcs/repository/example-repo',
      },
      { action: 'gcts_list_repos', unexpected: true },
    ]) {
      await assertRejectedBeforeResolution(
        args,
        /rid|key|name|branch|target|currentBranch|localOnly|symbolic|url|vsid|startingFolder|vcsToken|role|type|message|does not accept|Invalid input|Invalid arguments|objectUri|objectUris|unexpected|value|corrnr/u,
      );
    }
  });

  it('rejects unknown, coarse, and unimplemented mutation actions before client resolution', async () => {
    for (const action of [
      'gcts',
      'operation',
      'gcts_repo_push',
      'gcts_branch_delete',
      'gcts_unknown_mutation',
    ]) {
      await assertRejectedBeforeResolution(
        { action },
        /action|Invalid input|Invalid arguments|does not accept/u,
      );
    }
    await assertRejectedBeforeResolution(
      { action: 'gcts_pull', rid: 'example-repo', operation: 'pull' },
      /operation|does not accept|Invalid input|Invalid arguments/u,
    );
  });

  it('rejects gCTS field leakage into non-gCTS facade actions before client resolution', async () => {
    await assertRejectedBeforeResolution(
      { action: 'system_info', rid: 'example-repo' },
      /rid|does not accept|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'certificates_list_pses', key: 'VCS_TARGET_DIR' },
      /key|does not accept|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      {
        action: 'rfc',
        functionModule: 'STFC_CONNECTION',
        rid: 'example-repo',
      },
      /rid|does not accept|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      {
        action: 'certificates_list_pses',
        value: 'my-value',
      },
      /value|does not accept|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'system_info', branch: 'main' },
      /branch|does not accept|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'rfc', functionModule: 'STFC_CONNECTION', target: 'main' },
      /target|does not accept|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'system_info', message: 'commit leakage' },
      /message|does not accept|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'certificates_list_pses', devc: 'ZMOCK_PKG' },
      /devc|does not accept|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      {
        action: 'rfc',
        functionModule: 'STFC_CONNECTION',
        corrnr: 'DEVK900001',
      },
      /corrnr|does not accept|Invalid arguments/u,
    );
  });

  it('rejects rfc missing, empty, malformed, cross-action, raw URI, and unknown fields before client resolution', async () => {
    for (const args of [
      { action: 'rfc' },
      { action: 'rfc', functionModule: '' },
      {
        action: 'rfc',
        functionModule: 'STFC_CONNECTION',
        parameters: 'not-an-object',
      },
      {
        action: 'rfc',
        functionModule: 'STFC_CONNECTION',
        parameters: ['not-an-object'],
      },
      {
        action: 'rfc',
        functionModule: 'STFC_CONNECTION',
        parameters: null,
      },
      {
        action: 'rfc',
        functionModule: 'STFC_CONNECTION',
        context: 'SSLC',
      },
      {
        action: 'rfc',
        functionModule: 'STFC_CONNECTION',
        pem: '-----BEGIN CERTIFICATE-----',
      },
      {
        action: 'rfc',
        functionModule: 'STFC_CONNECTION',
        catalogId: '/UI2/CATALOG_ALL',
      },
      {
        action: 'rfc',
        functionModule: 'STFC_CONNECTION',
        objectUri: '/sap/bc/soap/rfc',
      },
      {
        action: 'rfc',
        functionModule: 'STFC_CONNECTION',
        unexpected: true,
      },
    ]) {
      await assertRejectedBeforeResolution(
        args,
        /functionModule|parameters|does not accept|Invalid input|Invalid arguments|objectUri|unexpected/u,
      );
    }
  });

  it('rejects RFC field leakage into other actions before client resolution', async () => {
    await assertRejectedBeforeResolution(
      { action: 'system_info', functionModule: 'STFC_CONNECTION' },
      /functionModule|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      {
        action: 'certificates_list_pses',
        parameters: { REQUTEXT: 'hello' },
      },
      /parameters|Invalid arguments/u,
    );
  });

  it('preserves exact non-PEM upload precheck before client resolution on both surfaces', async () => {
    const args = {
      context: 'SSLC',
      applic: 'DFAULT',
      pem: 'this is not PEM',
    };
    const fineCallsBefore = clientFactoryCalls;
    const fine = await callTool('upload_cert', { ...connArgs(), ...args });
    assert.equal(clientFactoryCalls, fineCallsBefore);
    const facadeCallsBefore = clientFactoryCalls;
    const facade = await callTool('sap_admin', {
      ...connArgs(),
      ...args,
      action: 'certificates_upload',
    });
    assert.equal(clientFactoryCalls, facadeCallsBefore);
    assert.equal(fine.raw?.isError, true);
    assert.equal(facade.raw?.isError, true);
    assert.equal(facade.json, fine.json);
    assert.equal(
      fine.json,
      'upload_cert failed: pem argument is not a PEM-encoded certificate',
    );
  });

  it('preserves exact mutation error prefixes at an error boundary', async () => {
    const args = {
      baseUrl: 'http://127.0.0.1:1',
      username: 'DEVELOPER',
      password,
      client: '100',
      context: 'SSLC',
      applic: 'DFAULT',
      certId: '1',
    };
    const fine = await callTool('delete_cert', args);
    const facade = await callTool('sap_admin', {
      ...args,
      action: 'certificates_delete',
    });
    assert.equal(fine.raw?.isError, true);
    assert.equal(facade.raw?.isError, true);
    assert.equal(facade.json, fine.json);
    assert.match(String(fine.json), /^delete_cert failed: /u);
  });

  it('rejects certificate mutation missing, empty, cross-action, raw URI, and unknown fields before client resolution', async () => {
    const pem = '-----BEGIN CERTIFICATE-----';
    for (const args of [
      { action: 'certificates_upload', applic: 'DFAULT', pem },
      { action: 'certificates_upload', context: 'SSLC', pem },
      { action: 'certificates_upload', context: 'SSLC', applic: 'DFAULT' },
      {
        action: 'certificates_upload',
        context: '',
        applic: 'DFAULT',
        pem,
      },
      {
        action: 'certificates_upload',
        context: 'SSLC',
        applic: '',
        pem,
      },
      {
        action: 'certificates_upload',
        context: 'SSLC',
        applic: 'DFAULT',
        pem: '',
      },
      {
        action: 'certificates_upload',
        context: 'SSLC',
        applic: 'DFAULT',
        pem,
        certId: '1',
      },
      {
        action: 'certificates_upload',
        context: 'SSLC',
        applic: 'DFAULT',
        pem,
        objectUri: '/sap/bc/adt/system/security/pses',
      },
      {
        action: 'certificates_upload',
        context: 'SSLC',
        applic: 'DFAULT',
        pem,
        unexpected: true,
      },
    ]) {
      await assertRejectedBeforeResolution(
        args,
        /Invalid input|Invalid arguments|does not accept|unexpected|objectUri|certId/u,
      );
    }

    for (const args of [
      { action: 'certificates_delete', applic: 'DFAULT', certId: '1' },
      { action: 'certificates_delete', context: 'SSLC', certId: '1' },
      { action: 'certificates_delete', context: 'SSLC', applic: 'DFAULT' },
      {
        action: 'certificates_delete',
        context: '',
        applic: 'DFAULT',
        certId: '1',
      },
      {
        action: 'certificates_delete',
        context: 'SSLC',
        applic: '',
        certId: '1',
      },
      {
        action: 'certificates_delete',
        context: 'SSLC',
        applic: 'DFAULT',
        certId: '',
      },
      {
        action: 'certificates_delete',
        context: 'SSLC',
        applic: 'DFAULT',
        certId: '1',
        pem,
      },
      {
        action: 'certificates_delete',
        context: 'SSLC',
        applic: 'DFAULT',
        certId: '1',
        objectUris: ['/sap/bc/adt/system/security/pses'],
      },
      {
        action: 'certificates_delete',
        context: 'SSLC',
        applic: 'DFAULT',
        certId: '1',
        catalogId: '/UI2/CATALOG_ALL',
      },
    ]) {
      await assertRejectedBeforeResolution(
        args,
        /Invalid input|Invalid arguments|does not accept|pem|objectUris|catalogId/u,
      );
    }
  });

  it('rejects certificate cross-action, mutation, missing, and empty fields before client resolution', async () => {
    await assertRejectedBeforeResolution(
      { action: 'certificates_list_pses', context: 'SSLC' },
      /does not accept context|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'certificates_list_pses', applic: 'DFAULT' },
      /does not accept applic|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'certificates_list_pses', pem: '-----BEGIN CERTIFICATE-----' },
      /pem|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'certificates_list_pses', certId: '1' },
      /certId|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'certificates_list', context: 'SSLC' },
      /applic|Invalid input|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'certificates_list', applic: 'DFAULT' },
      /context|Invalid input|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'certificates_list', context: '', applic: 'DFAULT' },
      /context|Invalid input|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      { action: 'certificates_list', context: 'SSLC', applic: '' },
      /applic|Invalid input|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      {
        action: 'certificates_list',
        context: 'SSLC',
        applic: 'DFAULT',
        catalogId: '/UI2/CATALOG_ALL',
      },
      /does not accept catalogId|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      {
        action: 'certificates_list',
        context: 'SSLC',
        applic: 'DFAULT',
        objectUri: '/sap/bc/adt/system/security/pses',
      },
      /objectUri|Invalid arguments/u,
    );
    await assertRejectedBeforeResolution(
      {
        action: 'certificates_list',
        context: 'SSLC',
        applic: 'DFAULT',
        unexpected: true,
      },
      /unexpected|Invalid arguments/u,
    );
  });

  it('preserves exact fine-grained certificate error prefixes at an error boundary', async () => {
    const args = {
      baseUrl: 'http://127.0.0.1:1',
      username: 'DEVELOPER',
      password,
      client: '100',
    };
    const fine = await callTool('list_certs', {
      ...args,
      context: 'SSLC',
      applic: 'DFAULT',
    });
    const facade = await callTool('sap_admin', {
      ...args,
      context: 'SSLC',
      applic: 'DFAULT',
      action: 'certificates_list',
    });
    assert.equal(fine.raw?.isError, true);
    assert.equal(facade.raw?.isError, true);
    assert.equal(facade.json, fine.json);
    assert.match(String(fine.json), /^list_certs failed: /u);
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
