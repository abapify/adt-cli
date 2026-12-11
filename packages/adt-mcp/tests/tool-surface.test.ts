import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createMcpServer } from '../src/lib/server';
import { registerTools } from '../src/index';
import {
  McpToolSurfaceConfigError,
  resolveMcpToolSurface,
  type McpToolSurface,
} from '../src/lib/tool-surface';
import type { ConnectionParams, ToolContext } from '../src/lib/types';
import type { AdtClient } from '@abapify/adt-client';

function offlineContext(): Pick<ToolContext, 'getClient'> {
  return {
    getClient: (_params: ConnectionParams): AdtClient => {
      throw new Error('Offline listTools test must not acquire a client');
    },
  };
}

async function listToolNames(
  toolSurface?: McpToolSurface,
): Promise<{ names: string[]; server: McpServer; client: Client }> {
  const server = createMcpServer({
    clientFactory: offlineContext().getClient,
    writeSafetyPolicy: {},
    ...(toolSurface ? { toolSurface } : {}),
  });
  const client = new Client({ name: 'tool-surface-test', version: '1' });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  const listed = await client.listTools();
  return {
    names: listed.tools.map((tool) => tool.name),
    server,
    client,
  };
}

async function closePair(server: McpServer, client: Client): Promise<void> {
  await client.close().catch(() => undefined);
  await server.close().catch(() => undefined);
}

describe('MCP tool surface configuration', () => {
  it('keeps the explicit full surface fine-grained and facade-free', async () => {
    const { names, server, client } = await listToolNames('full');
    try {
      assert.ok(names.includes('get_source'));
      assert.ok(names.includes('search_objects'));
      assert.ok(!names.includes('sap_admin'));
      assert.ok(!names.includes('sap_read'));
      assert.ok(!names.includes('sap_search'));
      assert.ok(!names.includes('sap_navigate'));
      assert.ok(!names.includes('sap_quality'));
      assert.ok(!names.includes('sap_activate'));
      assert.ok(!names.includes('sap_write'));
      assert.ok(!names.includes('sap_transport'));
    } finally {
      await closePair(server, client);
    }
  });

  it('uses the canonical facade mode when no option or environment value exists', async () => {
    const previous = process.env.MCP_TOOL_SURFACE;
    delete process.env.MCP_TOOL_SURFACE;
    try {
      assert.equal(resolveMcpToolSurface(), 'facade');
      const { names, server, client } = await listToolNames();
      try {
        // The default production surface is exactly the canonical facade.
        assert.deepEqual([...names].sort(), [
          'sap_activate',
          'sap_admin',
          'sap_navigate',
          'sap_quality',
          'sap_read',
          'sap_search',
          'sap_transport',
          'sap_write',
        ]);
        // Fine-grained tools are absent by default and remain available only
        // through the explicit full/both escape hatches.
        assert.ok(!names.includes('get_source'));
        assert.ok(!names.includes('search_objects'));
      } finally {
        await closePair(server, client);
      }
    } finally {
      if (previous === undefined) delete process.env.MCP_TOOL_SURFACE;
      else process.env.MCP_TOOL_SURFACE = previous;
    }
  });

  it('honors MCP_TOOL_SURFACE=full for absent server options', async () => {
    const previous = process.env.MCP_TOOL_SURFACE;
    process.env.MCP_TOOL_SURFACE = 'full';
    try {
      const { names, server, client } = await listToolNames();
      try {
        assert.ok(names.includes('get_source'));
        assert.ok(!names.includes('sap_read'));
      } finally {
        await closePair(server, client);
      }
    } finally {
      if (previous === undefined) delete process.env.MCP_TOOL_SURFACE;
      else process.env.MCP_TOOL_SURFACE = previous;
    }
  });

  it('resolves explicit full and both escape hatches over the facade default', () => {
    assert.equal(resolveMcpToolSurface('full'), 'full');
    assert.equal(resolveMcpToolSurface('both'), 'both');
    assert.equal(resolveMcpToolSurface('full', 'facade'), 'full');
  });

  it('registers exactly the implemented canonical facade in facade mode', async () => {
    const { names, server, client } = await listToolNames('facade');
    try {
      assert.deepEqual([...names].sort(), [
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
      await closePair(server, client);
    }
  });

  it('defaults direct registerTools composition to the canonical facade', async () => {
    const server = new McpServer(
      { name: 'direct-register-tools-test', version: '1' },
      { capabilities: { tools: {} } },
    );
    registerTools(server, { getClient: offlineContext().getClient }, {});
    const client = new Client({ name: 'tool-surface-test', version: '1' });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    try {
      await server.connect(serverTransport);
      await client.connect(clientTransport);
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
      await closePair(server, client);
    }
  });

  it('registers fine-grained tools plus facade tools in both mode', async () => {
    const { names, server, client } = await listToolNames('both');
    try {
      assert.ok(names.includes('get_source'));
      assert.ok(names.includes('search_objects'));
      assert.ok(names.includes('sap_admin'));
      assert.ok(names.includes('sap_read'));
      assert.ok(names.includes('sap_search'));
      assert.ok(names.includes('sap_navigate'));
      assert.ok(names.includes('sap_quality'));
      assert.ok(names.includes('sap_activate'));
      assert.ok(names.includes('sap_write'));
      assert.ok(names.includes('sap_transport'));
    } finally {
      await closePair(server, client);
    }
  });

  it('exposes exact facade action enums in tools/list', async () => {
    const server = createMcpServer({
      clientFactory: offlineContext().getClient,
      writeSafetyPolicy: {},
      toolSurface: 'facade',
    });
    const client = new Client({ name: 'tool-surface-test', version: '1' });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    try {
      await server.connect(serverTransport);
      await client.connect(clientTransport);
      const listed = await client.listTools();
      const admin = listed.tools.find((tool) => tool.name === 'sap_admin');
      const read = listed.tools.find((tool) => tool.name === 'sap_read');
      const search = listed.tools.find((tool) => tool.name === 'sap_search');
      const navigate = listed.tools.find(
        (tool) => tool.name === 'sap_navigate',
      );
      const quality = listed.tools.find((tool) => tool.name === 'sap_quality');
      const activate = listed.tools.find(
        (tool) => tool.name === 'sap_activate',
      );
      const write = listed.tools.find((tool) => tool.name === 'sap_write');
      const transport = listed.tools.find(
        (tool) => tool.name === 'sap_transport',
      );
      assert.deepEqual(
        (admin?.inputSchema.properties?.action as { enum?: string[] })?.enum,
        [
          'connect',
          'disconnect',
          'system_info',
          'discovery',
          'flp_list_catalogs',
          'flp_list_groups',
          'flp_list_tiles',
          'flp_get_tile',
          'certificates_list_pses',
          'certificates_list',
          'certificates_upload',
          'certificates_delete',
          'rfc',
          'gcts_list_repos',
          'gcts_get_repo',
          'gcts_list_branches',
          'gcts_log',
          'gcts_config_get',
          'gcts_config_list',
          'gcts_config_set',
          'gcts_config_unset',
          'gcts_create_branch',
          'gcts_checkout_branch',
          'gcts_switch_branch',
          'gcts_create_repo',
          'gcts_clone_repo',
          'gcts_delete_repo',
          'gcts_pull',
          'gcts_commit',
          'gcts_push',
          'gcts_delete_branch',
        ],
      );
      assert.deepEqual(
        (read?.inputSchema.properties?.action as { enum?: string[] })?.enum,
        [
          'source',
          'object',
          'object_structure',
          'package_overview',
          'system_info',
        ],
      );
      assert.deepEqual(
        (search?.inputSchema.properties?.action as { enum?: string[] })?.enum,
        ['objects', 'object_source', 'packages'],
      );
      assert.deepEqual(
        (navigate?.inputSchema.properties?.action as { enum?: string[] })?.enum,
        [
          'definition',
          'references',
          'callers',
          'callees',
          'impact',
          'type_hierarchy',
        ],
      );
      assert.deepEqual(
        (quality?.inputSchema.properties?.action as { enum?: string[] })?.enum,
        [
          'syntax_check',
          'lint',
          'unit_tests',
          'atc_run',
          'lint_and_fix',
          'list_rules',
        ],
      );
      assert.deepEqual(
        (activate?.inputSchema.properties?.action as { enum?: string[] })?.enum,
        ['object', 'objects', 'package'],
      );
      assert.deepEqual(
        (write?.inputSchema.properties?.action as { enum?: string[] })?.enum,
        [
          'create_object_with_source',
          'update_source',
          'edit_method',
          'delete_object',
          'clone_object',
          'checkin_dry_run',
          'checkin_apply',
        ],
      );
      assert.deepEqual(
        (transport?.inputSchema.properties?.action as { enum?: string[] })
          ?.enum,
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
    } finally {
      await closePair(server, client);
    }
  });

  it('resolves facade mode from MCP_TOOL_SURFACE', () => {
    assert.equal(resolveMcpToolSurface(undefined, 'facade'), 'facade');
  });

  it('resolves hyperfocused mode from MCP_TOOL_SURFACE', () => {
    assert.equal(
      resolveMcpToolSurface(undefined, 'hyperfocused'),
      'hyperfocused',
    );
  });

  it('lets server options win over MCP_TOOL_SURFACE', () => {
    assert.equal(resolveMcpToolSurface('both', 'facade'), 'both');
  });

  it('fails fast for invalid surface values', () => {
    assert.throws(
      () => resolveMcpToolSurface(undefined, 'compact'),
      McpToolSurfaceConfigError,
    );
    assert.throws(
      () => resolveMcpToolSurface(undefined, ''),
      McpToolSurfaceConfigError,
    );
    assert.throws(
      () =>
        createMcpServer({
          clientFactory: offlineContext().getClient,
          writeSafetyPolicy: {},
          toolSurface: 'compact' as McpToolSurface,
        }),
      McpToolSurfaceConfigError,
    );
    assert.throws(
      () =>
        registerTools(
          new McpServer(
            { name: 'invalid-direct-surface-test', version: '1' },
            { capabilities: { tools: {} } },
          ),
          { getClient: offlineContext().getClient },
          {},
          'compact' as McpToolSurface,
        ),
      McpToolSurfaceConfigError,
    );
  });
});
