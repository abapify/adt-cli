import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createMockAdtServer, type MockAdtServer } from '@abapify/adt-fixtures';
import { createAdtClient, type AdtClient } from '@abapify/adt-client';
import type { WriteSafetyPolicy } from '@abapify/adt-services';
import { createMcpServer } from '../src/lib/server';
import { createHttpMcpHandler } from '../src/lib/http/server';
import type { ConnectionParams } from '../src/lib/types';
import {
  MCP_CANONICAL_FACADE_TOOL_NAMES,
  type McpToolSurface,
} from '../src/lib/tool-surface';
import {
  HYPERFOCUSED_ACTIONS,
  HYPERFOCUSED_ACTION_MATRIX,
} from '../src/lib/tools/hyperfocused-actions';
import { MCP_TOOL_SCOPE_CATALOGUE } from '../src/lib/tools/scope-catalogue';
import { evaluateMcpWriteSafety } from '../src/lib/tools/write-safety';
import { SAP_ADMIN_ACTIONS } from '../src/lib/tools/sap-admin';
import { SAP_READ_ACTIONS } from '../src/lib/tools/sap-read';
import { SAP_SEARCH_ACTIONS } from '../src/lib/tools/sap-search';
import { SAP_NAVIGATE_ACTIONS } from '../src/lib/tools/sap-navigate';
import { SAP_QUALITY_ACTIONS } from '../src/lib/tools/sap-quality';
import { SAP_ACTIVATE_ACTIONS } from '../src/lib/tools/sap-activate';
import { SAP_WRITE_ACTIONS } from '../src/lib/tools/sap-write';
import { SAP_TRANSPORT_ACTIONS } from '../src/lib/tools/sap-transport';
import { WRITE_ENABLED_TEST_POLICY } from './write-policy';
import { testDestinationRegistry } from './_tls-fixtures';

let mockAdt: MockAdtServer;
let port: number;
const password = randomBytes(16).toString('hex');

function connArgs(): Record<string, string> {
  return {
    baseUrl: `http://localhost:${port}`,
    username: 'DEVELOPER',
    password,
    client: '100',
  };
}

function realClient(params: ConnectionParams): AdtClient {
  return createAdtClient({
    baseUrl: params.baseUrl,
    username: params.username ?? '',
    password: params.password ?? '',
    client: params.client,
  });
}

async function withServer<T>(
  options: {
    toolSurface?: McpToolSurface;
    writeSafetyPolicy?: WriteSafetyPolicy;
    countClientFactories?: boolean;
  },
  run: (input: {
    client: Client;
    clientFactoryCalls: () => number;
  }) => Promise<T>,
): Promise<T> {
  let factories = 0;
  const server = createMcpServer({
    ...(options.toolSurface ? { toolSurface: options.toolSurface } : {}),
    ...(options.writeSafetyPolicy
      ? { writeSafetyPolicy: options.writeSafetyPolicy }
      : { writeSafetyPolicy: {} }),
    clientFactory: (params) => {
      factories += 1;
      return realClient(params);
    },
  });
  const client = new Client({ name: 'hyperfocused-test', version: '1' });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  try {
    return await run({ client, clientFactoryCalls: () => factories });
  } finally {
    await client.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}

type ToolResult = {
  isError?: boolean;
  content?: Array<{ type: string; text: string }>;
};

async function call(
  client: Client,
  args: Record<string, unknown>,
): Promise<{ raw: ToolResult; json: unknown }> {
  const raw = (await client.callTool({
    name: 'sap',
    arguments: args,
  })) as ToolResult;
  const text = raw.content?.[0]?.text ?? '';
  try {
    return { raw, json: JSON.parse(text) };
  } catch {
    return { raw, json: text };
  }
}

async function closeServer(server: McpServer, client: Client): Promise<void> {
  await client.close().catch(() => undefined);
  await server.close().catch(() => undefined);
}

describe('hyperfocused MCP surface', () => {
  beforeAll(async () => {
    mockAdt = createMockAdtServer();
    port = (await mockAdt.start()).port;
  });

  afterAll(async () => {
    await mockAdt.stop();
  });

  it('exposes exactly one sap tool and no facade or fine-grained tool names', async () => {
    await withServer({ toolSurface: 'hyperfocused' }, async ({ client }) => {
      const listed = await client.listTools();
      assert.deepEqual(
        listed.tools.map((tool) => tool.name),
        ['sap'],
      );
      assert.equal(listed.tools.length, 1);
    });
  });

  it('mechanically covers exactly the canonical facade action matrix once', () => {
    const canonicalOperations = MCP_CANONICAL_FACADE_TOOL_NAMES;
    assert.deepEqual(Object.keys(HYPERFOCUSED_ACTION_MATRIX), [
      ...canonicalOperations,
    ]);
    const expected = canonicalOperations.flatMap((operation) => {
      const scope = MCP_TOOL_SCOPE_CATALOGUE[operation];
      assert.ok(scope && 'actionClasses' in scope, operation);
      return Object.keys(scope.actionClasses).map(
        (action) => `${operation}.${action}`,
      );
    });
    assert.deepEqual(HYPERFOCUSED_ACTIONS, expected);
    assert.deepEqual(HYPERFOCUSED_ACTION_MATRIX.sap_admin, SAP_ADMIN_ACTIONS);
    assert.deepEqual(HYPERFOCUSED_ACTION_MATRIX.sap_read, SAP_READ_ACTIONS);
    assert.deepEqual(HYPERFOCUSED_ACTION_MATRIX.sap_search, SAP_SEARCH_ACTIONS);
    assert.deepEqual(
      HYPERFOCUSED_ACTION_MATRIX.sap_navigate,
      SAP_NAVIGATE_ACTIONS,
    );
    assert.deepEqual(
      HYPERFOCUSED_ACTION_MATRIX.sap_quality,
      SAP_QUALITY_ACTIONS,
    );
    assert.deepEqual(
      HYPERFOCUSED_ACTION_MATRIX.sap_activate,
      SAP_ACTIVATE_ACTIONS,
    );
    assert.deepEqual(HYPERFOCUSED_ACTION_MATRIX.sap_write, SAP_WRITE_ACTIONS);
    assert.deepEqual(
      HYPERFOCUSED_ACTION_MATRIX.sap_transport,
      SAP_TRANSPORT_ACTIONS,
    );
    assert.equal(
      new Set(HYPERFOCUSED_ACTIONS).size,
      HYPERFOCUSED_ACTIONS.length,
      'fully qualified action enum must not contain duplicates',
    );

    const catalogueExpected = Object.entries(MCP_TOOL_SCOPE_CATALOGUE)
      .filter(
        (entry): entry is [string, { actionClasses: Record<string, string> }] =>
          entry[0].startsWith('sap_') &&
          entry[0] !== 'sap_connect' &&
          entry[0] !== 'sap_disconnect' &&
          'actionClasses' in entry[1],
      )
      .flatMap(([operation, scope]) =>
        Object.keys(scope.actionClasses).map(
          (action) => `${operation}.${action}`,
        ),
      )
      .sort();
    assert.deepEqual([...HYPERFOCUSED_ACTIONS].sort(), catalogueExpected);
  });

  it('keeps the discovery schema compact while exposing the fully qualified enum', async () => {
    await withServer({ toolSurface: 'hyperfocused' }, async ({ client }) => {
      const listed = await client.listTools();
      const sap = listed.tools[0];
      const properties = sap.inputSchema.properties as Record<string, unknown>;
      const actionSchema = properties.action as { enum?: string[] };
      assert.deepEqual(actionSchema.enum, HYPERFOCUSED_ACTIONS);
      assert.ok(!('objectName' in properties));
      assert.ok(!('sourceCode' in properties));
      assert.equal(sap.inputSchema.additionalProperties !== undefined, true);
    });
  });

  it('dispatches a representative read action with canonical facade parity', async () => {
    const facadeResult = await withServer(
      { toolSurface: 'facade' },
      async ({ client }) =>
        (await client.callTool({
          name: 'sap_read',
          arguments: {
            ...connArgs(),
            action: 'system_info',
            scope: 'system',
          },
        })) as ToolResult,
    );

    await withServer({ toolSurface: 'hyperfocused' }, async ({ client }) => {
      const hyperfocused = await call(client, {
        ...connArgs(),
        action: 'sap_read.system_info',
        scope: 'system',
      });
      assert.equal(hyperfocused.raw.isError, facadeResult.isError);
      assert.deepEqual(
        hyperfocused.raw.content?.[0]?.text,
        facadeResult.content?.[0]?.text,
      );
    });
  });

  it('denies a write action under the default posture with canonical operation evidence and no client I/O', async () => {
    await withServer(
      { toolSurface: 'hyperfocused' },
      async ({ client, clientFactoryCalls }) => {
        const denied = await call(client, {
          action: 'sap_write.delete_object',
          objectName: 'ZCL_EXAMPLE',
          objectType: 'CLAS',
        });
        assert.equal(denied.raw.isError, true);
        const payload = denied.json as {
          error?: { code?: string };
          writeSafety?: { operation?: string };
        };
        assert.equal(payload.error?.code, 'WRITE_SAFETY_READ_ONLY_MODE');
        assert.equal(payload.writeSafety?.operation, 'sap_write');
        assert.equal(clientFactoryCalls(), 0);
      },
    );
  });

  it('classifies universal read input through the canonical read identity', () => {
    const decision = evaluateMcpWriteSafety(
      'sap',
      { action: 'sap_read.source', objectName: 'ZCL_EXAMPLE' },
      {},
    );
    assert.equal(decision?.decision, 'allow');
    assert.equal(decision?.reasonCode, 'WRITE_SAFETY_ALLOWED_READ');
    assert.equal(decision?.matchedBinding?.operation, 'sap_read');
    assert.equal(decision?.matchedBinding?.action, 'source');
  });

  it('preserves connect and disconnect session-control behavior through canonical dispatch', async () => {
    await withServer(
      { toolSurface: 'hyperfocused' },
      async ({ client, clientFactoryCalls }) => {
        const connect = await call(client, {
          ...connArgs(),
          action: 'sap_admin.connect',
        });
        assert.equal(connect.raw.isError, true);
        assert.match(
          String(connect.json),
          /sap_connect requires HTTP transport \(Mcp-Session-Id\)/u,
        );
        assert.equal(clientFactoryCalls(), 0);

        const disconnect = await call(client, {
          action: 'sap_admin.disconnect',
        });
        assert.deepEqual(disconnect.json, { ok: true, hadSession: false });
        assert.equal(clientFactoryCalls(), 0);
      },
    );
  });

  it('rejects unknown fully qualified actions before handler dispatch or client I/O', async () => {
    await withServer(
      { toolSurface: 'hyperfocused' },
      async ({ client, clientFactoryCalls }) => {
        const rejected = await call(client, {
          action: 'sap_read.not_implemented',
        });
        assert.equal(rejected.raw.isError, true);
        assert.match(
          String(rejected.json),
          /Input validation error|Invalid enum|Invalid arguments/u,
        );
        assert.equal(clientFactoryCalls(), 0);
      },
    );
  });

  it('rejects invalid action-specific input before client resolution', async () => {
    await withServer(
      { toolSurface: 'hyperfocused' },
      async ({ client, clientFactoryCalls }) => {
        const invalid = await call(client, {
          action: 'sap_read.object',
          objectName: 'ZCL_EXAMPLE',
        });
        assert.equal(invalid.raw.isError, true);
        assert.match(
          String(invalid.json),
          /Invalid sap_read input for action 'object'/u,
        );
        assert.equal(clientFactoryCalls(), 0);
      },
    );
  });

  it('rejects arbitrary unknown fields that strict canonical facade schemas reject', async () => {
    await withServer(
      {
        toolSurface: 'hyperfocused',
        writeSafetyPolicy: WRITE_ENABLED_TEST_POLICY,
      },
      async ({ client, clientFactoryCalls }) => {
        const rejected = await call(client, {
          action: 'sap_admin.connect',
          baseUrl: connArgs().baseUrl,
          unexpected: true,
        });
        assert.equal(rejected.raw.isError, true);
        assert.match(
          String(rejected.json),
          /Input validation error|unexpected|Unrecognized key/u,
        );
        assert.equal(clientFactoryCalls(), 0);
      },
    );
  });

  it('strips keys a canonical default-strip facade schema strips before write-safety evidence', async () => {
    const auditPath = join(
      mkdtempSync(join(tmpdir(), 'hyperfocused-audit-')),
      'audit.jsonl',
    );
    const server = createMcpServer({
      toolSurface: 'hyperfocused',
      writeSafetyPolicy: {
        readOnly: false,
        allowWrites: true,
        allowActivation: true,
      },
      writeSafetyAuditLogPath: auditPath,
      clientFactory: () => {
        throw new Error('audit must be written before client resolution');
      },
    });
    const client = new Client({
      name: 'hyperfocused-audit-test',
      version: '1',
    });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    try {
      // sap_activate uses the canonical server.tool/default-strip schema.
      // `transport` is intentionally not part of that schema; if the compact
      // universal schema leaked it into write safety, it would become transport
      // evidence here even though the canonical facade strips it first.
      await client.callTool({
        name: 'sap',
        arguments: {
          action: 'sap_activate.object',
          objectName: 'ZSTRIPME',
          objectType: 'PROG',
          transport: 'SHOULD_NOT_BE_POLICY_EVIDENCE',
        },
      });
      const auditEvents = readFileSync(auditPath, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      assert.equal(auditEvents.length, 1);
      assert.equal(auditEvents[0]?.operation, 'sap_activate');
      assert.equal(auditEvents[0]?.action, 'object');
      assert.equal(auditEvents[0]?.transportRequest, undefined);
      assert.equal(
        JSON.stringify(auditEvents[0]).includes(
          'SHOULD_NOT_BE_POLICY_EVIDENCE',
        ),
        false,
      );
    } finally {
      await closeServer(server, client);
    }
  });

  it('validates canonical facade deny identities and rejects fine-grained or sap identities', () => {
    assert.doesNotThrow(() =>
      createMcpServer({
        toolSurface: 'hyperfocused',
        writeSafetyPolicy: { denyActions: ['sap_write.delete_object'] },
        clientFactory: realClient,
      }),
    );
    assert.throws(
      () =>
        createMcpServer({
          toolSurface: 'hyperfocused',
          writeSafetyPolicy: { denyActions: ['update_source'] },
          clientFactory: realClient,
        }),
      /not served by active MCP tool surface/u,
    );
    assert.throws(
      () =>
        createMcpServer({
          toolSurface: 'hyperfocused',
          writeSafetyPolicy: { denyActions: ['sap'] },
          clientFactory: realClient,
        }),
      /not present in MCP_TOOL_SCOPE_CATALOGUE/u,
    );
  });

  it('projects exact denyActions out of the universal fully qualified enum and enforces direct calls', async () => {
    await withServer(
      {
        toolSurface: 'hyperfocused',
        writeSafetyPolicy: {
          readOnly: false,
          allowWrites: true,
          allowDestructiveDelete: true,
          denyActions: ['sap_write.delete_object'],
        },
      },
      async ({ client, clientFactoryCalls }) => {
        const listed = await client.listTools();
        const actionSchema = (
          listed.tools[0]?.inputSchema.properties as Record<string, unknown>
        ).action as { enum: string[] };
        assert.ok(
          !actionSchema.enum.includes('sap_write.delete_object'),
          'denied fully qualified action must be hidden',
        );
        assert.ok(actionSchema.enum.includes('sap_write.update_source'));

        const denied = await call(client, {
          action: 'sap_write.delete_object',
          objectName: 'ZCL_EXAMPLE',
          objectType: 'CLAS',
        });
        const payload = denied.json as { error?: { code?: string } };
        assert.equal(payload.error?.code, 'WRITE_SAFETY_ACTION_DENIED');
        assert.equal(clientFactoryCalls(), 0);
      },
    );
  });

  it('projects prefix denyActions out of the universal enum', async () => {
    await withServer(
      {
        toolSurface: 'hyperfocused',
        writeSafetyPolicy: { denyActions: ['sap_admin.gcts_*'] },
      },
      async ({ client }) => {
        const listed = await client.listTools();
        const actionSchema = (
          listed.tools[0]?.inputSchema.properties as Record<string, unknown>
        ).action as { enum: string[] };
        assert.equal(
          actionSchema.enum.some((action) =>
            action.startsWith('sap_admin.gcts_'),
          ),
          false,
        );
        assert.ok(actionSchema.enum.includes('sap_admin.system_info'));
        assert.ok(actionSchema.enum.includes('sap_write.update_source'));
      },
    );
  });

  it('omits sap when every advertised canonical action is denied', async () => {
    await withServer(
      {
        toolSurface: 'hyperfocused',
        writeSafetyPolicy: {
          denyActions: [
            'sap_admin',
            'sap_read',
            'sap_search',
            'sap_navigate',
            'sap_quality',
            'sap_activate',
            'sap_write',
            'sap_transport',
          ],
        },
      },
      async ({ client }) => {
        const listed = await client.listTools();
        assert.deepEqual(listed.tools, []);
      },
    );
  });

  it('fails fast for destination/scoped composition in this slice', () => {
    assert.throws(
      () =>
        createMcpServer({
          toolSurface: 'hyperfocused',
          writeSafetyPolicy: {},
          clientFactory: realClient,
          destinationRegistry: {} as never,
        }),
      /hyperfocused does not support destination\/scoped execution/u,
    );
  });

  it('fails fast for HTTP destination/scoped composition before listening', () => {
    const { registry } = testDestinationRegistry();
    assert.throws(
      () =>
        createHttpMcpHandler({
          toolSurface: 'hyperfocused',
          writeSafetyPolicy: {},
          destinationServer: {
            destinationRegistry: registry,
            requestIdentity: () => ({ principal: 'hyperfocused-http-test' }),
            requestAccess: () => undefined,
          },
        }),
      /hyperfocused does not support destination\/scoped execution/u,
    );
  });
});
