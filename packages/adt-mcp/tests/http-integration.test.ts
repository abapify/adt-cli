/**
 * HTTP-transport integration tests for adt-mcp.
 *
 * Spins up `startHttpServer` with a custom `clientFactory` that targets
 * the shared mock ADT backend, drives an MCP `Client` through
 * `StreamableHTTPClientTransport`, and exercises the sap_connect /
 * sap_disconnect lifecycle end-to-end for fine-grained and facade surfaces.
 */

import { describe, it, beforeAll, afterAll } from 'vitest';
import {
  createTlsTransport,
  startTestServer,
  testTlsOptions,
} from './_tls-fixtures.js';
import { startHttpServer } from '../src/lib/http/server.js';
import { WRITE_ENABLED_TEST_POLICY } from './write-policy.js';

import assert from 'node:assert';
import { randomBytes } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createSessionRegistry } from '../src/lib/session/registry.js';
import { createMockAdtServer, type MockAdtServer } from '@abapify/adt-fixtures';
import type { ConnectionParams } from '../src/lib/types.js';
import type { RunningHttpServer } from '../src/lib/http/server.js';

let mockAdt: MockAdtServer;
let mockPort: number;
let http: RunningHttpServer;

const mockCredential = randomBytes(16).toString('hex');

/**
 * Inject a custom clientFactory by monkey-patching the createMcpServer
 * module. Cleaner path: `startHttpServer` doesn't currently accept a
 * clientFactory override (owned by W1-A), so we instead configure the
 * registry + multi-system resolver to point at the mock.
 */
function buildMockParams(): ConnectionParams {
  return {
    baseUrl: `http://localhost:${mockPort}`,
    username: 'DEVELOPER',
    password: mockCredential,
    client: '100',
  };
}

describe('adt-mcp HTTP integration', () => {
  beforeAll(async () => {
    mockAdt = createMockAdtServer();
    const info = await mockAdt.start();
    mockPort = info.port;

    // Use a pre-built registry so we share it across requests, and a
    // multi-system resolver keyed on "MOCK" → mock backend.
    const registry = createSessionRegistry({ ttlMs: 0 });

    http = await startTestServer({
      registry,
      multiSystem: {
        systems: { MOCK: { baseUrl: `http://localhost:${mockPort}` } },
        resolve: (id: string) =>
          id === 'MOCK' ? buildMockParams() : undefined,
      },
      toolSurface: 'both',
    });
  });

  afterAll(async () => {
    await http?.close();
    await mockAdt?.stop();
  });

  async function connectClient(): Promise<{
    client: Client;
    transport: StreamableHTTPClientTransport;
  }> {
    const transport = createTlsTransport(http.url);
    const client = new Client({ name: 'http-it', version: '0.0.1' });
    await client.connect(transport);
    return { client, transport };
  }

  type ToolResultLike = { isError?: boolean; content?: unknown };

  async function callToolEvidence(
    client: Client,
    name: string,
    args: Record<string, unknown>,
  ): Promise<{
    result: ToolResultLike;
    text: string;
    json?: Record<string, unknown>;
  }> {
    const result = (await client.callTool({
      name,
      arguments: args,
    })) as ToolResultLike;
    const text = (result.content as Array<{ type: string; text: string }>)[0]
      ?.text;
    try {
      return {
        result,
        text,
        json: JSON.parse(text) as Record<string, unknown>,
      };
    } catch {
      return { result, text };
    }
  }

  function withoutDynamicSession(
    payload: Record<string, unknown> | undefined,
  ): Record<string, unknown> | undefined {
    if (!payload) return payload;
    const copy = { ...payload };
    delete copy.mcpSessionId;
    return copy;
  }

  it('initializes an MCP session and lists the new sap_* tools', async () => {
    const { client, transport } = await connectClient();
    try {
      const tools = await client.listTools();
      const names = tools.tools.map((t) => t.name);
      assert.ok(names.includes('sap_connect'), 'sap_connect registered');
      assert.ok(names.includes('sap_disconnect'), 'sap_disconnect registered');
      assert.ok(names.includes('system_info'), 'system_info still registered');
    } finally {
      await transport.close();
    }
  });

  it('sap_connect with explicit baseUrl, then system_info reuses the session', async () => {
    const { client, transport } = await connectClient();
    try {
      // sap_connect with explicit args
      const connectRes = await client.callTool({
        name: 'sap_connect',
        arguments: buildMockParams() as unknown as Record<string, unknown>,
      });
      const connectText = (
        connectRes.content as Array<{ type: string; text: string }>
      )[0].text;
      const connectJson = JSON.parse(connectText) as {
        ok: boolean;
        source: string;
        mcpSessionId: string;
      };
      assert.strictEqual(connectJson.ok, true, connectText);
      assert.strictEqual(connectJson.source, 'explicit');
      assert.ok(connectJson.mcpSessionId);

      // Now call system_info WITH explicit baseUrl (existing tools still
      // take legacy args until a later wave migrates them). We mainly
      // assert that the HTTP round-trip works and the session is alive.
      const infoRes = await client.callTool({
        name: 'system_info',
        arguments: buildMockParams() as unknown as Record<string, unknown>,
      });
      assert.ok(!infoRes.isError, JSON.stringify(infoRes));

      // sap_disconnect
      const discRes = await client.callTool({
        name: 'sap_disconnect',
        arguments: {},
      });
      const discText = (
        discRes.content as Array<{ type: string; text: string }>
      )[0].text;
      const discJson = JSON.parse(discText) as {
        ok: boolean;
        hadSession: boolean;
      };
      assert.strictEqual(discJson.ok, true);
      assert.strictEqual(discJson.hadSession, true);
    } finally {
      await transport.close();
    }
  });

  it('sap_connect with systemId resolves via multi-system config', async () => {
    const { client, transport } = await connectClient();
    try {
      const res = await client.callTool({
        name: 'sap_connect',
        arguments: { systemId: 'MOCK' },
      });
      const text = (res.content as Array<{ type: string; text: string }>)[0]
        .text;
      assert.ok(!res.isError, text);
      const json = JSON.parse(text) as {
        ok: boolean;
        source: string;
        systemId?: string;
      };
      assert.strictEqual(json.ok, true);
      assert.strictEqual(json.source, 'multi-system');
      assert.strictEqual(json.systemId, 'MOCK');
    } finally {
      await transport.close();
    }
  });

  it('sap_connect is idempotent on the same MCP session', async () => {
    const { client, transport } = await connectClient();
    try {
      await client.callTool({
        name: 'sap_connect',
        arguments: { systemId: 'MOCK' },
      });
      const res = await client.callTool({
        name: 'sap_connect',
        arguments: { systemId: 'MOCK' },
      });
      const text = (res.content as Array<{ type: string; text: string }>)[0]
        .text;
      const json = JSON.parse(text) as {
        ok: boolean;
        alreadyConnected?: boolean;
      };
      assert.strictEqual(json.ok, true);
      assert.strictEqual(json.alreadyConnected, true);
    } finally {
      await transport.close();
    }
  });

  it('sap_connect fails when no credentials can be resolved', async () => {
    const { client, transport } = await connectClient();
    try {
      // No baseUrl, no systemId → both priority branches skip, resolver
      // throws. We deliberately avoid passing a bogus systemId here
      // because that would fall through to @abapify/adt-cli's on-disk
      // auth store, which may call process.exit(1) on auth failures.
      const res = await client.callTool({
        name: 'sap_connect',
        arguments: {},
      });
      assert.strictEqual(res.isError, true);
    } finally {
      await transport.close();
    }
  });

  it('sap_disconnect without an active session is a no-op', async () => {
    const { client, transport } = await connectClient();
    try {
      const res = await client.callTool({
        name: 'sap_disconnect',
        arguments: {},
      });
      const text = (res.content as Array<{ type: string; text: string }>)[0]
        .text;
      const json = JSON.parse(text) as {
        ok: boolean;
        hadSession: boolean;
      };
      assert.strictEqual(json.ok, true);
      assert.strictEqual(json.hadSession, false);
    } finally {
      await transport.close();
    }
  });

  it('facade connect binds a session, facade system_info reuses it, and facade disconnect releases it', async () => {
    const { client, transport } = await connectClient();
    try {
      const connect = await callToolEvidence(client, 'sap_admin', {
        ...(buildMockParams() as unknown as Record<string, unknown>),
        action: 'connect',
      });
      assert.ok(!connect.result.isError, connect.text);
      assert.strictEqual(connect.json?.ok, true);
      assert.strictEqual(connect.json?.source, 'explicit');

      // No connection input is supplied here: success is evidence that the
      // facade system_info action resolved the client bound by facade connect.
      const info = await callToolEvidence(client, 'sap_admin', {
        action: 'system_info',
        scope: 'system',
      });
      assert.ok(!info.result.isError, info.text);
      assert.ok(info.json?.system, 'system_info reused the bound session');

      const disconnect = await callToolEvidence(client, 'sap_admin', {
        action: 'disconnect',
      });
      assert.ok(!disconnect.result.isError, disconnect.text);
      assert.strictEqual(disconnect.json?.ok, true);
      assert.strictEqual(disconnect.json?.hadSession, true);

      const secondDisconnect = await callToolEvidence(client, 'sap_admin', {
        action: 'disconnect',
      });
      assert.strictEqual(secondDisconnect.json?.ok, true);
      assert.strictEqual(secondDisconnect.json?.hadSession, false);
    } finally {
      await transport.close();
    }
  });

  it('facade FLP, STRUST, RFC, and typed gCTS actions exactly match fine-grained output over HTTP session reuse', async () => {
    const { client, transport } = await connectClient();
    try {
      const connect = await callToolEvidence(client, 'sap_admin', {
        action: 'connect',
        systemId: 'MOCK',
      });
      assert.ok(!connect.result.isError, connect.text);

      const cases = [
        ['list_flp_catalogs', 'flp_list_catalogs', {}],
        ['list_flp_groups', 'flp_list_groups', {}],
        ['list_flp_tiles', 'flp_list_tiles', {}],
        ['list_flp_tiles', 'flp_list_tiles', { catalogId: '/UI2/CATALOG_ALL' }],
        [
          'get_flp_tile',
          'flp_get_tile',
          { tileId: 'X-SAP-UI2-CHIP:/MOCK/TILE_1' },
        ],
        ['list_pses', 'certificates_list_pses', {}],
        [
          'list_certs',
          'certificates_list',
          { context: 'SSLC', applic: 'DFAULT' },
        ],
        [
          'upload_cert',
          'certificates_upload',
          {
            context: 'SSLC',
            applic: 'DFAULT',
            pem: '-----BEGIN CERTIFICATE-----\nMIIBIjANmock==\n-----END CERTIFICATE-----\n',
          },
        ],
        [
          'delete_cert',
          'certificates_delete',
          { context: 'SSLC', applic: 'DFAULT', certId: '1' },
        ],
        [
          'call_rfc',
          'rfc',
          {
            functionModule: 'STFC_CONNECTION',
            parameters: { REQUTEXT: 'hello' },
          },
        ],
        ['gcts_list_repos', 'gcts_list_repos', {}],
        ['gcts_get_repo', 'gcts_get_repo', { rid: 'example-repo' }],
        ['gcts_list_branches', 'gcts_list_branches', { rid: 'example-repo' }],
        ['gcts_log', 'gcts_log', { rid: 'example-repo' }],
        [
          'gcts_config',
          'gcts_config_get',
          { rid: 'example-repo', action: 'get', key: 'VCS_TARGET_DIR' },
        ],
        [
          'gcts_config',
          'gcts_config_list',
          { rid: 'example-repo', action: 'list' },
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
        ],
        [
          'gcts_config',
          'gcts_config_unset',
          { rid: 'example-repo', action: 'unset', key: 'MY_KEY' },
        ],
        [
          'gcts_create_branch',
          'gcts_create_branch',
          { rid: 'example-repo', name: 'feature/http' },
        ],
        [
          'gcts_checkout_branch',
          'gcts_checkout_branch',
          {
            rid: 'example-repo',
            branch: 'feature/http',
            currentBranch: 'main',
          },
        ],
        [
          'gcts_switch_branch',
          'gcts_switch_branch',
          {
            rid: 'example-repo',
            target: 'feature/http',
            currentBranch: 'main',
          },
        ],
        [
          'gcts_create_repo',
          'gcts_create_repo',
          {
            rid: 'new-repo',
            url: 'https://example.com/git/new-repo',
          },
        ],
        ['gcts_clone_repo', 'gcts_clone_repo', { rid: 'example-repo' }],
        ['gcts_delete_repo', 'gcts_delete_repo', { rid: 'example-repo' }],
        ['gcts_pull', 'gcts_pull', { rid: 'example-repo' }],
        ['gcts_push', 'gcts_push', { rid: 'example-repo' }],
        [
          'gcts_delete_branch',
          'gcts_delete_branch',
          { rid: 'example-repo', name: 'feature-http-delete' },
        ],
        [
          'gcts_commit',
          'gcts_commit',
          { rid: 'example-repo', corrnr: 'DEVK900001' },
        ],
      ] as const;

      for (const [fineName, action, args] of cases) {
        const fine = await callToolEvidence(client, fineName, args);
        const facade = await callToolEvidence(client, 'sap_admin', {
          ...args,
          action,
        });
        assert.ok(!fine.result.isError, `${fineName}: ${fine.text}`);
        assert.ok(!facade.result.isError, `${action}: ${facade.text}`);
        assert.strictEqual(
          facade.text,
          fine.text,
          `${action} must exactly match ${fineName}`,
        );
      }

      const disconnect = await callToolEvidence(client, 'sap_admin', {
        action: 'disconnect',
      });
      assert.strictEqual(disconnect.json?.hadSession, true);
    } finally {
      await transport.close();
    }
  });

  it('facade lifecycle success shapes match fine-grained behavior except dynamic session ids', async () => {
    async function lifecycle(facade: boolean): Promise<{
      connect?: Record<string, unknown>;
      disconnect?: Record<string, unknown>;
    }> {
      const { client, transport } = await connectClient();
      try {
        const connect = await callToolEvidence(
          client,
          facade ? 'sap_admin' : 'sap_connect',
          {
            ...(buildMockParams() as unknown as Record<string, unknown>),
            ...(facade ? { action: 'connect' } : {}),
          },
        );
        assert.ok(!connect.result.isError, connect.text);
        const disconnect = await callToolEvidence(
          client,
          facade ? 'sap_admin' : 'sap_disconnect',
          facade ? { action: 'disconnect' } : {},
        );
        assert.ok(!disconnect.result.isError, disconnect.text);
        return { connect: connect.json, disconnect: disconnect.json };
      } finally {
        await transport.close();
      }
    }

    const fine = await lifecycle(false);
    const facade = await lifecycle(true);
    assert.strictEqual(typeof fine.connect?.mcpSessionId, 'string');
    assert.strictEqual(typeof facade.connect?.mcpSessionId, 'string');
    assert.deepStrictEqual(
      withoutDynamicSession(facade.connect),
      withoutDynamicSession(fine.connect),
    );
    assert.strictEqual(typeof fine.disconnect?.mcpSessionId, 'string');
    assert.strictEqual(typeof facade.disconnect?.mcpSessionId, 'string');
    assert.deepStrictEqual(
      withoutDynamicSession(facade.disconnect),
      withoutDynamicSession(fine.disconnect),
    );
  });

  it('facade systemId connect is idempotent and preserves exact mismatch rejection', async () => {
    const { client, transport } = await connectClient();
    try {
      const first = await callToolEvidence(client, 'sap_admin', {
        action: 'connect',
        systemId: 'MOCK',
      });
      assert.ok(!first.result.isError, first.text);
      assert.strictEqual(first.json?.source, 'multi-system');
      assert.strictEqual(first.json?.systemId, 'MOCK');

      const second = await callToolEvidence(client, 'sap_admin', {
        action: 'connect',
        systemId: 'MOCK',
      });
      assert.ok(!second.result.isError, second.text);
      assert.strictEqual(second.json?.alreadyConnected, true);
      assert.strictEqual(second.json?.systemId, 'MOCK');

      const fineMismatch = await callToolEvidence(client, 'sap_connect', {
        systemId: 'OTHER',
      });
      const facadeMismatch = await callToolEvidence(client, 'sap_admin', {
        action: 'connect',
        systemId: 'OTHER',
      });
      assert.strictEqual(fineMismatch.result.isError, true);
      assert.strictEqual(facadeMismatch.result.isError, true);
      assert.strictEqual(facadeMismatch.text, fineMismatch.text);
      assert.match(fineMismatch.text, /refusing to rebind/u);

      const disconnect = await callToolEvidence(client, 'sap_admin', {
        action: 'disconnect',
      });
      assert.strictEqual(disconnect.json?.hadSession, true);
    } finally {
      await transport.close();
    }
  });

  it('facade connect mutual-exclusion error exactly matches fine-grained behavior over HTTP', async () => {
    const { client, transport } = await connectClient();
    try {
      const ambiguous = {
        baseUrl: `http://localhost:${mockPort}`,
        systemId: 'MOCK',
        username: 'DEVELOPER',
        password: mockCredential,
      };
      const fine = await callToolEvidence(client, 'sap_connect', ambiguous);
      const facade = await callToolEvidence(client, 'sap_admin', {
        ...ambiguous,
        action: 'connect',
      });
      assert.strictEqual(fine.result.isError, true);
      assert.strictEqual(facade.result.isError, true);
      assert.strictEqual(facade.text, fine.text);
      assert.match(
        fine.text,
        /`baseUrl` and `systemId` are mutually exclusive/u,
      );
    } finally {
      await transport.close();
    }
  });
});

describe('adt-mcp HTTP default tool surface', () => {
  it('starts with the canonical facade surface when no surface is configured', async () => {
    // Intentionally constructed without startTestServer (whose explicit full
    // default serves fine-grained integration tests): the production absent
    // default must be the canonical facade. Clear the operator environment so
    // this regression test is deterministic on developer machines.
    const previousSurface = process.env.MCP_TOOL_SURFACE;
    delete process.env.MCP_TOOL_SURFACE;
    try {
      const server = await startHttpServer({
        ...testTlsOptions(),
        port: 0,
        host: '127.0.0.1',
        multiSystem: { systems: {}, resolve: () => undefined },
        log: () => undefined,
        writeSafetyPolicy: WRITE_ENABLED_TEST_POLICY,
      });
      const transport = createTlsTransport(server.url);
      const client = new Client({
        name: 'http-default-surface',
        version: '1',
      });
      try {
        await client.connect(transport);
        const listed = await client.listTools();
        assert.deepEqual(listed.tools.map((tool) => tool.name).sort(), [
          'sap_activate',
          'sap_admin',
          'sap_navigate',
          'sap_quality',
          'sap_read',
          'sap_search',
          'sap_transport',
          'sap_write',
        ]);
      } finally {
        await client.close().catch(() => undefined);
        await server.close().catch(() => undefined);
      }
    } finally {
      if (previousSurface === undefined) {
        delete process.env.MCP_TOOL_SURFACE;
      } else {
        process.env.MCP_TOOL_SURFACE = previousSurface;
      }
    }
  });
});
