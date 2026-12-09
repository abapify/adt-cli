import assert from 'node:assert/strict';
import { test } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createMcpServer } from '../src/lib/server.js';
import { createDestinationContextRegistry } from '../src/lib/session/destination-registry.js';
import type { ToolContext } from '../src/lib/types.js';
import {
  isMcpToolAllowed,
  isMcpToolListed,
  MCP_TOOL_SCOPE_CATALOGUE,
  operationClassForMcpTool,
  type McpRequestAccess,
} from '../src/lib/tools/scope-catalogue.js';
import { destinationModeServer } from '../src/lib/tools/destination-mode.js';
import { registerTools } from '../src/lib/tools/index.js';

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: 'text'; text: string }>;
};

type ToolHandler = (
  args: Record<string, unknown>,
  extra: { sessionId?: string },
) => Promise<ToolResult>;

class CapturingServer {
  readonly handlers = new Map<string, ToolHandler>();

  tool(...args: unknown[]): void {
    const name = args[0];
    const handler = args.at(-1);
    assert.strictEqual(typeof name, 'string');
    assert.strictEqual(typeof handler, 'function');
    this.handlers.set(name, handler as ToolHandler);
  }

  registerTool(name: string, _config: unknown, handler: ToolHandler): void {
    assert.strictEqual(typeof name, 'string');
    assert.strictEqual(typeof handler, 'function');
    this.handlers.set(name, handler);
  }
}

function destinationRegistry(onLease: () => void, onContext = () => undefined) {
  return createDestinationContextRegistry({
    leaseProvider: {
      async acquire({ destination }) {
        onLease();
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
        onContext();
        return { client: {} as never, close: async () => undefined };
      },
    },
    ttlMs: 0,
  });
}

test('admin facade action classes separate implemented access from fail-closed unknowns', () => {
  for (const action of [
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
  ] as const) {
    assert.strictEqual(
      operationClassForMcpTool('sap_admin', { action }),
      'read',
    );
  }
  for (const action of [
    'certificates_upload',
    'certificates_delete',
    'rfc',
    'gcts_config_set',
    'gcts_config_unset',
    'gcts_create_branch',
    'gcts_checkout_branch',
    'gcts_switch_branch',
    'gcts_create_repo',
    'gcts_clone_repo',
    'gcts_pull',
  ] as const) {
    assert.strictEqual(
      operationClassForMcpTool('sap_admin', { action }),
      'write',
    );
  }
  for (const action of ['gcts', 'flp', 'certificates', 'operation'] as const) {
    assert.strictEqual(
      operationClassForMcpTool('sap_admin', { action }),
      'write',
    );
  }
  for (const action of [
    'gcts_config_set',
    'gcts_config_unset',
    'gcts_create_branch',
    'gcts_checkout_branch',
    'gcts_switch_branch',
    'gcts_create_repo',
    'gcts_clone_repo',
    'gcts_pull',
  ] as const) {
    assert.strictEqual(
      isMcpToolAllowed(
        { classes: ['read'], destinationKeys: ['dev'] },
        'sap_admin',
        { action, destination: 'dev' },
      ),
      false,
      `${action} is not admitted by read-only authority`,
    );
    assert.strictEqual(
      isMcpToolAllowed(
        { classes: ['read', 'write'], destinationKeys: ['dev'] },
        'sap_admin',
        { action, destination: 'dev' },
      ),
      true,
      `${action} is admitted by write authority`,
    );
  }
  assert.strictEqual(operationClassForMcpTool('sap_admin', {}), 'write');
});

test('transport facade action classes separate reads from transport mutations', () => {
  for (const action of [
    'inspect_current',
    'list',
    'inspect',
    'objects',
    'metadata',
  ]) {
    assert.strictEqual(
      operationClassForMcpTool('sap_transport', { action }),
      'read',
    );
  }
  for (const action of [
    'create_task',
    'create_request_with_task',
    'release',
    'reassign',
    'update',
    'delete',
  ] as const) {
    assert.strictEqual(
      operationClassForMcpTool('sap_transport', { action }),
      'write',
    );
  }
});

test('a read-scoped caller can dispatch a permitted read tool', async () => {
  const target = new CapturingServer();
  const server = destinationModeServer(target as unknown as McpServer, {
    requestAccess: () => ({ classes: ['read'], destinationKeys: ['dev'] }),
  });
  let calls = 0;
  server.tool('sap_disconnect', {}, async () => {
    calls++;
    return { content: [{ type: 'text' as const, text: 'permitted' }] };
  });

  const result = await target.handlers.get('sap_disconnect')!(
    { destination: 'dev' },
    { sessionId: 'session-1' },
  );

  assert.notStrictEqual(result.isError, true);
  assert.strictEqual(result.content[0]?.text, 'permitted');
  assert.strictEqual(calls, 1);
});

test('transport mutations are denied to ordinary read authority before dispatch', async () => {
  const target = new CapturingServer();
  const server = destinationModeServer(target as unknown as McpServer, {
    requestAccess: () => ({ classes: ['read'], destinationKeys: ['dev'] }),
  });
  let calls = 0;
  server.tool('sap_transport', {}, async () => {
    calls++;
    return { content: [{ type: 'text' as const, text: 'unexpected' }] };
  });

  for (const action of [
    'create_task',
    'create_request_with_task',
    'release',
    'reassign',
    'update',
    'delete',
  ] as const) {
    const denied = await target.handlers.get('sap_transport')!(
      {
        destination: 'dev',
        action,
        transport: 'DEVK900001',
        owner: 'NEWOWNER',
        description: 'Composite transport',
      },
      { sessionId: 'session-1' },
    );
    assert.strictEqual(denied.isError, true);
    assert.strictEqual(denied.content[0]?.text, 'mcp_scope_denied');
  }
  assert.strictEqual(calls, 0);
});

test('ATC analysis is denied to ordinary read authority', async () => {
  const target = new CapturingServer();
  let calls = 0;
  const readServer = destinationModeServer(target as unknown as McpServer, {
    requestAccess: () => ({ classes: ['read'], destinationKeys: ['dev'] }),
  });
  readServer.tool('atc_run', {}, async () => {
    calls++;
    return { content: [{ type: 'text' as const, text: 'permitted' }] };
  });
  readServer.tool('sap_quality', {}, async () => {
    calls++;
    return { content: [{ type: 'text' as const, text: 'permitted' }] };
  });

  const denied = await target.handlers.get('atc_run')!(
    { destination: 'dev' },
    { sessionId: 'session-1' },
  );
  assert.strictEqual(denied.isError, true);
  const deniedFacade = await target.handlers.get('sap_quality')!(
    {
      destination: 'dev',
      action: 'unit_tests',
      objectType: 'CLAS',
      objectName: 'ZCL_EXAMPLE',
    },
    { sessionId: 'session-1' },
  );
  assert.strictEqual(deniedFacade.isError, true);
  const deniedFacadeAtc = await target.handlers.get('sap_quality')!(
    {
      destination: 'dev',
      action: 'atc_run',
      scope: {
        kind: 'objects',
        objects: [{ objectType: 'CLAS', objectName: 'ZCL_EXAMPLE' }],
      },
    },
    { sessionId: 'session-1' },
  );
  assert.strictEqual(deniedFacadeAtc.isError, true);
  assert.strictEqual(calls, 0);
  assert.strictEqual(
    MCP_TOOL_SCOPE_CATALOGUE.run_unit_tests?.operationClass,
    'safe_execute',
  );
  assert.strictEqual(
    operationClassForMcpTool('sap_quality', { action: 'unit_tests' }),
    'safe_execute',
  );
  assert.strictEqual(
    operationClassForMcpTool('sap_quality', { action: 'atc_run' }),
    'safe_execute',
  );
  assert.strictEqual(
    operationClassForMcpTool('sap_quality', { action: 'syntax_check' }),
    'read',
  );
  assert.strictEqual(
    operationClassForMcpTool('sap_quality', { action: 'lint' }),
    'read',
  );
  assert.strictEqual(
    operationClassForMcpTool('sap_quality', { action: 'lint_and_fix' }),
    'read',
  );
  assert.strictEqual(
    operationClassForMcpTool('sap_quality', { action: 'list_rules' }),
    'read',
  );
});

test('a read-scoped caller cannot dispatch a permitted read tool on an unauthorised destination', async () => {
  let leases = 0;
  let contexts = 0;
  const destinations = destinationRegistry(
    () => leases++,
    () => contexts++,
  );
  const target = new CapturingServer();
  const server = destinationModeServer(target as unknown as McpServer, {
    requestAccess: () => ({ classes: ['read'], destinationKeys: ['dev'] }),
  });
  let handlerCalls = 0;
  server.tool('sap_disconnect', {}, async (args) => {
    handlerCalls++;
    await destinations.getOrCreate('session-1', args.destination as string, {
      principal: 'agent',
    });
    return { content: [{ type: 'text' as const, text: 'unexpected' }] };
  });

  try {
    const result = await target.handlers.get('sap_disconnect')!(
      { destination: 'prod' },
      { sessionId: 'session-1' },
    );

    assert.strictEqual(result.isError, true);
    assert.strictEqual(result.content[0]?.text, 'mcp_scope_denied');
    assert.strictEqual(handlerCalls, 0);
    assert.strictEqual(leases, 0);
    assert.strictEqual(contexts, 0);
  } finally {
    await destinations.shutdown();
  }
});

test('a caller missing trusted destination keys is denied before its handler', async () => {
  const target = new CapturingServer();
  const server = destinationModeServer(target as unknown as McpServer, {
    requestAccess: () => ({ classes: ['read'] }) as unknown as McpRequestAccess,
  });
  let handlerCalls = 0;
  server.tool('sap_disconnect', {}, async () => {
    handlerCalls++;
    return { content: [{ type: 'text' as const, text: 'unexpected' }] };
  });

  const result = await target.handlers.get('sap_disconnect')!(
    { destination: 'dev' },
    { sessionId: 'session-1' },
  );

  assert.strictEqual(result.isError, true);
  assert.strictEqual(result.content[0]?.text, 'mcp_scope_denied');
  assert.strictEqual(handlerCalls, 0);
});

test('a caller with malformed trusted classes is denied without throwing', async () => {
  const target = new CapturingServer();
  const server = destinationModeServer(target as unknown as McpServer, {
    requestAccess: () =>
      ({
        classes: null,
        destinationKeys: ['dev'],
      }) as unknown as McpRequestAccess,
  });
  let handlerCalls = 0;
  server.tool('sap_disconnect', {}, async () => {
    handlerCalls++;
    return { content: [{ type: 'text' as const, text: 'unexpected' }] };
  });

  const result = await target.handlers.get('sap_disconnect')!(
    { destination: 'dev' },
    { sessionId: 'session-1' },
  );

  assert.strictEqual(result.isError, true);
  assert.strictEqual(result.content[0]?.text, 'mcp_scope_denied');
  assert.strictEqual(handlerCalls, 0);
});

test('a read-scoped caller cannot dispatch unbounded read tools even if toolNames names them', async () => {
  // The adt-execution contract whitelist only admits get_object /
  // get_object_structure. This simulates a widened whitelist naming a CTS
  // transport read: dispatch must still fail closed at the resource layer
  // because a transport number is not a bindable canonical object key.
  const target = new CapturingServer();
  const access: McpRequestAccess = {
    classes: ['server', 'read'],
    destinationKeys: ['dev'],
    scoped: {
      tokenId: 'read-jti',
      principal: 'engineer@example.invalid',
      correlationId: 'scoped:execution:read',
      scopeId: '11111111-1111-4111-8111-111111111111',
      executionId: '22222222-2222-4222-8222-222222222222',
      systemSid: 'TST',
      resourceKeys: ['CLAS:ZCL_RELEASE_GATE'],
      toolNames: ['get_object', 'cts_get_transport'],
      operationClass: 'read',
      maxToolCalls: 5,
    },
  };
  const server = destinationModeServer(target as unknown as McpServer, {
    requestAccess: () => access,
  });
  let handlerCalls = 0;
  server.tool('cts_get_transport', {}, async () => {
    handlerCalls++;
    return { content: [{ type: 'text' as const, text: 'unexpected' }] };
  });
  server.tool('get_object', {}, async () => ({
    content: [{ type: 'text' as const, text: 'permitted' }],
  }));

  const denied = await target.handlers.get('cts_get_transport')!(
    { destination: 'dev', transport: 'DEVK900123' },
    { sessionId: 'session-1' },
  );
  assert.strictEqual(denied.isError, true);
  assert.strictEqual(denied.content[0]?.text, 'mcp_scope_denied');
  assert.strictEqual(handlerCalls, 0);

  const permitted = await target.handlers.get('get_object')!(
    {
      destination: 'dev',
      objectType: 'CLAS',
      objectName: 'ZCL_RELEASE_GATE',
    },
    { sessionId: 'session-1' },
  );
  assert.strictEqual(permitted.isError, undefined);
  assert.strictEqual(permitted.content[0]?.text, 'permitted');
});

test('a direct write dispatch is denied before its handler or destination lease', async () => {
  let leases = 0;
  const destinations = destinationRegistry(() => leases++);
  const target = new CapturingServer();
  const server = destinationModeServer(target as unknown as McpServer, {
    requestAccess: () => ({ classes: ['read'], destinationKeys: ['dev'] }),
  });
  let handlerCalls = 0;
  server.tool('lock_object', {}, async () => {
    handlerCalls++;
    await destinations.getOrCreate('session-1', 'dev', { principal: 'agent' });
    return { content: [{ type: 'text' as const, text: 'unexpected' }] };
  });

  try {
    const result = await target.handlers.get('lock_object')!(
      { destination: 'dev', objectName: 'ZCL_SCOPE_TEST' },
      { sessionId: 'session-1' },
    );

    assert.strictEqual(result.isError, true);
    assert.strictEqual(result.content[0]?.text, 'mcp_scope_denied');
    assert.strictEqual(handlerCalls, 0);
    assert.strictEqual(leases, 0);
  } finally {
    await destinations.shutdown();
  }
});

test('the catalogue classifies every tool available across supported surfaces', () => {
  const target = new CapturingServer();
  const server = destinationModeServer(target as unknown as McpServer, {
    requestAccess: () => ({ classes: ['read'], destinationKeys: ['dev'] }),
  });
  const ctx: ToolContext = { getClient: () => ({}) as never };

  registerTools(server, ctx, undefined, 'both');

  assert.ok(target.handlers.size > 0);
  const registeredNames = [...target.handlers.keys()].sort();
  const catalogueNames = Object.keys(MCP_TOOL_SCOPE_CATALOGUE).sort();
  assert.deepEqual(catalogueNames, registeredNames);
  for (const name of registeredNames) {
    assert.ok(MCP_TOOL_SCOPE_CATALOGUE[name], `${name} is unclassified`);
  }
});

test('createMcpServer denies a crafted write call in destination mode', async () => {
  let leases = 0;
  const destinations = destinationRegistry(() => leases++);
  const server = createMcpServer({
    toolSurface: 'full',
    destinationRegistry: destinations,
    requestAccess: () => ({ classes: ['read'], destinationKeys: ['dev'] }),
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'scope-factory-test', version: '0.0.1' });
  await client.connect(clientTransport);

  try {
    const result = await client.callTool({
      name: 'lock_object',
      arguments: { destination: 'dev', objectName: 'ZCL_SCOPE_TEST' },
    });
    assert.strictEqual(result.isError, true);
    assert.strictEqual(
      (result.content as Array<{ type: 'text'; text: string }>)[0]?.text,
      'mcp_scope_denied',
    );
    assert.strictEqual(leases, 0);
  } finally {
    await client.close();
    await server.close();
    await destinations.shutdown();
  }
});

test('destination mode exposes capability-bound immutable source selection without a raw URI', async () => {
  const destinations = destinationRegistry(() => undefined);
  const server = createMcpServer({
    toolSurface: 'full',
    destinationRegistry: destinations,
    requestAccess: () => ({ classes: ['read'], destinationKeys: ['dev'] }),
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({
    name: 'source-version-schema-test',
    version: '0.0.1',
  });
  await client.connect(clientTransport);

  try {
    const tool = (await client.listTools()).tools.find(
      (candidate) => candidate.name === 'get_source_version',
    );
    const properties = tool?.inputSchema.properties as
      Record<string, unknown> | undefined;

    assert.ok(tool);
    assert.ok(properties?.sourceCapability);
    assert.ok(!Object.hasOwn(properties ?? {}, 'uri'));
  } finally {
    await client.close();
    await server.close();
    await destinations.shutdown();
  }
});

test('destination mode hides and rejects the legacy raw ATC URI target', async () => {
  const destinations = destinationRegistry(() => undefined);
  const server = createMcpServer({
    toolSurface: 'full',
    destinationRegistry: destinations,
    requestAccess: () => ({
      classes: ['safe_execute'],
      destinationKeys: ['dev'],
    }),
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({
    name: 'atc-scope-schema-test',
    version: '0.0.1',
  });
  await client.connect(clientTransport);

  try {
    const tool = (await client.listTools()).tools.find(
      (candidate) => candidate.name === 'atc_run',
    );
    const properties = tool?.inputSchema.properties as
      Record<string, unknown> | undefined;

    assert.ok(tool);
    assert.ok(properties?.scope);
    assert.ok(!Object.hasOwn(properties ?? {}, 'objectUri'));

    const result = await client.callTool({
      name: 'atc_run',
      arguments: {
        destination: 'dev',
        scope: { kind: 'package', packageName: 'ZPACKAGE' },
        objectUri: '/sap/bc/adt/packages/ZPACKAGE',
      },
    });
    assert.strictEqual(result.isError, true);
  } finally {
    await client.close();
    await server.close();
    await destinations.shutdown();
  }
});

test('destination mode hides raw URI fields from all canonical read tools', async () => {
  const destinations = destinationRegistry(() => undefined);
  const server = createMcpServer({
    toolSurface: 'full',
    destinationRegistry: destinations,
    requestAccess: () => ({ classes: ['read'], destinationKeys: ['dev'] }),
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({
    name: 'canonical-read-schema-test',
    version: '0.0.1',
  });
  await client.connect(clientTransport);

  try {
    const tools = await client.listTools();
    const forbiddenFields: Readonly<Record<string, string>> = {
      get_callers_of: 'objectUri',
      get_callees_of: 'objectUri',
      find_references: 'objectUri',
      grep_objects: 'objectUris',
    };
    for (const [name, forbiddenField] of Object.entries(forbiddenFields)) {
      const tool = tools.tools.find((candidate) => candidate.name === name);
      const properties = tool?.inputSchema.properties as
        Record<string, unknown> | undefined;
      assert.ok(tool, `${name} must be listed to a read-scoped caller`);
      assert.ok(
        !Object.hasOwn(properties ?? {}, forbiddenField),
        `${name} must not publish ${forbiddenField}`,
      );
    }
  } finally {
    await client.close();
    await server.close();
    await destinations.shutdown();
  }
});

test('destination mode lists the exact canonical facade without raw URI fields and enforces destination admission', async () => {
  const destinations = destinationRegistry(() => undefined);
  const server = createMcpServer({
    toolSurface: 'facade',
    destinationRegistry: destinations,
    requestAccess: () => ({ classes: ['read'], destinationKeys: ['dev'] }),
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'facade-scope-test', version: '0.0.1' });
  await client.connect(clientTransport);

  try {
    const tools = await client.listTools();
    assert.deepEqual(tools.tools.map((tool) => tool.name).sort(), [
      'sap_admin',
      'sap_navigate',
      'sap_quality',
      'sap_read',
      'sap_search',
      'sap_transport',
    ]);
    for (const tool of tools.tools) {
      const properties = tool.inputSchema.properties as Record<string, unknown>;
      assert.ok(!Object.hasOwn(properties, 'objectUri'));
      assert.ok(!Object.hasOwn(properties, 'objectUris'));
      if (tool.name === 'sap_transport') {
        assert.ok(!Object.hasOwn(properties, 'transportUri'));
      }
      assert.ok(properties.destination);
    }
    assert.deepEqual(
      (
        tools.tools.find((tool) => tool.name === 'sap_admin')?.inputSchema
          .properties?.action as { enum?: string[] }
      ).enum,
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
        'gcts_list_repos',
        'gcts_get_repo',
        'gcts_list_branches',
        'gcts_log',
        'gcts_config_get',
        'gcts_config_list',
      ],
    );
    const readOnlyAdminActions = (
      tools.tools.find((tool) => tool.name === 'sap_admin')?.inputSchema
        .properties?.action as { enum?: string[] }
    ).enum;
    for (const action of ['gcts_push', 'gcts_delete_branch'] as const) {
      assert.ok(
        !readOnlyAdminActions?.includes(action),
        `read-only authority must not project ${action}`,
      );
    }

    assert.deepEqual(
      (
        tools.tools.find((tool) => tool.name === 'sap_read')?.inputSchema
          .properties?.action as { enum?: string[] }
      ).enum,
      [
        'source',
        'object',
        'object_structure',
        'package_overview',
        'system_info',
      ],
    );
    assert.deepEqual(
      (
        tools.tools.find((tool) => tool.name === 'sap_search')?.inputSchema
          .properties?.action as { enum?: string[] }
      ).enum,
      ['objects', 'object_source', 'packages'],
    );
    assert.deepEqual(
      (
        tools.tools.find((tool) => tool.name === 'sap_navigate')?.inputSchema
          .properties?.action as { enum?: string[] }
      ).enum,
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
      (
        tools.tools.find((tool) => tool.name === 'sap_quality')?.inputSchema
          .properties?.action as { enum?: string[] }
      ).enum,
      ['syntax_check', 'lint', 'lint_and_fix', 'list_rules'],
    );
    assert.deepEqual(
      (
        tools.tools.find((tool) => tool.name === 'sap_transport')?.inputSchema
          .properties?.action as { enum?: string[] }
      ).enum,
      ['inspect_current', 'list', 'inspect', 'objects', 'metadata'],
    );

    const denied = await client.callTool({
      name: 'sap_read',
      arguments: {
        destination: 'prod',
        action: 'object_structure',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
      },
    });
    assert.strictEqual(denied.isError, true);
    assert.strictEqual(
      (denied.content as Array<{ type: 'text'; text: string }>)[0]?.text,
      'mcp_scope_denied',
    );

    const admitted = await client.callTool({
      name: 'sap_read',
      arguments: {
        destination: 'dev',
        action: 'object_structure',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
      },
    });
    assert.notStrictEqual(
      (admitted.content as Array<{ type: 'text'; text: string }>)[0]?.text,
      'mcp_scope_denied',
    );

    const admittedAdmin = await client.callTool({
      name: 'sap_admin',
      arguments: {
        destination: 'dev',
        action: 'discovery',
      },
    });
    assert.notStrictEqual(
      (admittedAdmin.content as Array<{ type: 'text'; text: string }>)[0]?.text,
      'mcp_scope_denied',
    );

    for (const [action, extraArgs] of [
      ['flp_list_catalogs', {}],
      ['flp_list_groups', {}],
      ['flp_list_tiles', { catalogId: '/UI2/CATALOG_ALL' }],
      ['flp_get_tile', { tileId: 'X-SAP-UI2-CHIP:/MOCK/TILE_1' }],
      ['certificates_list_pses', {}],
      ['certificates_list', { context: 'SSLC', applic: 'DFAULT' }],
      ['gcts_list_repos', {}],
      ['gcts_get_repo', { rid: 'example-repo' }],
      ['gcts_list_branches', { rid: 'example-repo' }],
      ['gcts_log', { rid: 'example-repo' }],
      ['gcts_config_get', { rid: 'example-repo', key: 'VCS_TARGET_DIR' }],
      ['gcts_config_list', { rid: 'example-repo' }],
    ] as const) {
      const admittedFlpAdmin = await client.callTool({
        name: 'sap_admin',
        arguments: {
          destination: 'dev',
          action,
          ...extraArgs,
        },
      });
      assert.notStrictEqual(
        (admittedFlpAdmin.content as Array<{ type: 'text'; text: string }>)[0]
          ?.text,
        'mcp_scope_denied',
        `${action} is a scoped read action`,
      );
    }

    const admittedAdminConnect = await client.callTool({
      name: 'sap_admin',
      arguments: {
        destination: 'dev',
        action: 'connect',
      },
    });
    assert.notStrictEqual(
      (admittedAdminConnect.content as Array<{ type: 'text'; text: string }>)[0]
        ?.text,
      'mcp_scope_denied',
    );
    const admittedAdminDisconnect = await client.callTool({
      name: 'sap_admin',
      arguments: {
        destination: 'dev',
        action: 'disconnect',
      },
    });
    assert.notStrictEqual(
      (
        admittedAdminDisconnect.content as Array<{
          type: 'text';
          text: string;
        }>
      )[0]?.text,
      'mcp_scope_denied',
    );

    const adminConnectClass = operationClassForMcpTool('sap_admin', {
      action: 'connect',
    });
    assert.strictEqual(adminConnectClass, 'read');
    for (const action of [
      'gcts_list_repos',
      'gcts_get_repo',
      'gcts_list_branches',
      'gcts_log',
      'gcts_config_get',
      'gcts_config_list',
    ] as const) {
      assert.strictEqual(
        operationClassForMcpTool('sap_admin', { action }),
        'read',
        `${action} classifies as read`,
      );
    }
    for (const action of [
      'gcts',
      'gcts_repo_push',
      'gcts_branch_delete',
      'operation',
    ] as const) {
      assert.strictEqual(
        operationClassForMcpTool('sap_admin', { action }),
        'write',
        `${action} fails closed as write`,
      );
    }
    for (const action of [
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
    ] as const) {
      assert.strictEqual(
        operationClassForMcpTool('sap_admin', { action }),
        'write',
        `${action} classifies as an implemented write action`,
      );
    }

    const rawUriAdmin = await client.callTool({
      name: 'sap_admin',
      arguments: {
        destination: 'dev',
        action: 'discovery',
        objectUri: '/sap/bc/adt/discovery',
      },
    });
    assert.strictEqual(rawUriAdmin.isError, true);

    const admittedNavigate = await client.callTool({
      name: 'sap_navigate',
      arguments: {
        destination: 'dev',
        action: 'definition',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
      },
    });
    assert.notStrictEqual(
      (admittedNavigate.content as Array<{ type: 'text'; text: string }>)[0]
        ?.text,
      'mcp_scope_denied',
    );

    const admittedQuality = await client.callTool({
      name: 'sap_quality',
      arguments: {
        destination: 'dev',
        action: 'lint',
        source: 'REPORT zdestination_scope.',
      },
    });
    assert.notStrictEqual(
      (admittedQuality.content as Array<{ type: 'text'; text: string }>)[0]
        ?.text,
      'mcp_scope_denied',
    );

    const deniedUnitTests = await client.callTool({
      name: 'sap_quality',
      arguments: {
        destination: 'dev',
        action: 'unit_tests',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
      },
    });
    assert.strictEqual(
      (deniedUnitTests.content as Array<{ type: 'text'; text: string }>)[0]
        ?.text,
      'mcp_scope_denied',
    );

    const deniedAtc = await client.callTool({
      name: 'sap_quality',
      arguments: {
        destination: 'dev',
        action: 'atc_run',
        scope: {
          kind: 'objects',
          objects: [{ objectType: 'CLAS', objectName: 'ZCL_EXAMPLE' }],
        },
      },
    });
    assert.strictEqual(
      (deniedAtc.content as Array<{ type: 'text'; text: string }>)[0]?.text,
      'mcp_scope_denied',
    );

    const admittedTransport = await client.callTool({
      name: 'sap_transport',
      arguments: {
        destination: 'dev',
        action: 'inspect_current',
      },
    });
    assert.notStrictEqual(
      (admittedTransport.content as Array<{ type: 'text'; text: string }>)[0]
        ?.text,
      'mcp_scope_denied',
    );

    const deniedUpdate = await client.callTool({
      name: 'sap_transport',
      arguments: {
        destination: 'dev',
        action: 'update',
        transport: 'DEVK900001',
        description: 'Updated description',
      },
    });
    assert.strictEqual(deniedUpdate.isError, true);
    assert.strictEqual(
      (deniedUpdate.content as Array<{ type: 'text'; text: string }>)[0]?.text,
      'mcp_scope_denied',
    );
  } finally {
    await client.close();
    await server.close();
    await destinations.shutdown();
  }
});

test('destination mode projects sap_activate only to write authority with exact actions and no raw URI fields', async () => {
  const destinations = destinationRegistry(() => undefined);
  const server = createMcpServer({
    toolSurface: 'facade',
    destinationRegistry: destinations,
    requestAccess: () => ({
      classes: ['read', 'write'],
      destinationKeys: ['dev'],
    }),
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({
    name: 'activation-scope-test',
    version: '0.0.1',
  });
  await client.connect(clientTransport);

  try {
    const tools = await client.listTools();
    const activate = tools.tools.find((tool) => tool.name === 'sap_activate');
    assert.ok(activate, 'write authority must list sap_activate');
    assert.deepEqual(
      (activate?.inputSchema.properties?.action as { enum?: string[] })?.enum,
      ['object', 'objects', 'package'],
    );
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

    const admin = tools.tools.find((tool) => tool.name === 'sap_admin');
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
      'write authority projects the exact full implemented sap_admin action enum',
    );

    const properties = activate?.inputSchema.properties as Record<
      string,
      unknown
    >;
    assert.ok(!Object.hasOwn(properties, 'objectUri'));
    assert.ok(!Object.hasOwn(properties, 'objectUris'));
    assert.ok(properties.destination);

    const wrongDestination = await client.callTool({
      name: 'sap_activate',
      arguments: {
        destination: 'prod',
        action: 'object',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
      },
    });
    assert.strictEqual(wrongDestination.isError, true);
    assert.strictEqual(
      (wrongDestination.content as Array<{ type: 'text'; text: string }>)[0]
        ?.text,
      'mcp_scope_denied',
    );

    const wrongDestinationDryRun = await client.callTool({
      name: 'sap_write',
      arguments: {
        destination: 'prod',
        action: 'checkin_dry_run',
        sourceDir: '/tmp/checkin-fixture',
      },
    });
    assert.strictEqual(wrongDestinationDryRun.isError, true);
    assert.strictEqual(
      (
        wrongDestinationDryRun.content as Array<{ type: 'text'; text: string }>
      )[0]?.text,
      'mcp_scope_denied',
      'dry-run remains write-class for destination admission even though write-safety can admit it as non-mutating',
    );

    const wrongDestinationCertificateMutation = await client.callTool({
      name: 'sap_admin',
      arguments: {
        destination: 'prod',
        action: 'certificates_upload',
        context: 'SSLC',
        applic: 'DFAULT',
        pem: '-----BEGIN CERTIFICATE-----',
      },
    });
    assert.strictEqual(wrongDestinationCertificateMutation.isError, true);
    assert.strictEqual(
      (
        wrongDestinationCertificateMutation.content as Array<{
          type: 'text';
          text: string;
        }>
      )[0]?.text,
      'mcp_scope_denied',
    );

    const scopedCertificateMutation = await client.callTool({
      name: 'sap_admin',
      arguments: {
        destination: 'dev',
        action: 'certificates_upload',
        context: 'SSLC',
        applic: 'DFAULT',
        pem: '-----BEGIN CERTIFICATE-----',
      },
    });
    assert.strictEqual(scopedCertificateMutation.isError, true);
    assert.match(
      (
        scopedCertificateMutation.content as Array<{
          type: 'text';
          text: string;
        }>
      )[0]?.text ?? '',
      /WRITE_SAFETY_READ_ONLY_MODE/u,
      'destination admission happens before write-safety denial for the write-class mutation action',
    );

    for (const [action, extraArgs] of [
      [
        'gcts_config_set',
        { rid: 'example-repo', key: 'MY_KEY', value: 'my-value' },
      ],
      ['gcts_config_unset', { rid: 'example-repo', key: 'MY_KEY' }],
      ['gcts_create_branch', { rid: 'example-repo', name: 'feature/scope' }],
      [
        'gcts_checkout_branch',
        {
          rid: 'example-repo',
          branch: 'feature/scope',
          currentBranch: 'main',
        },
      ],
      [
        'gcts_switch_branch',
        {
          rid: 'example-repo',
          target: 'feature/scope',
          currentBranch: 'main',
        },
      ],
      [
        'gcts_create_repo',
        {
          rid: 'example-repo',
          url: 'https://example.com/git/example-repo',
        },
      ],
      ['gcts_clone_repo', { rid: 'example-repo' }],
      ['gcts_delete_repo', { rid: 'example-repo' }],
      ['gcts_pull', { rid: 'example-repo' }],
      ['gcts_commit', { rid: 'example-repo', corrnr: 'DEVK900001' }],
      ['gcts_push', { rid: 'example-repo' }],
      ['gcts_delete_branch', { rid: 'example-repo', name: 'feature-delete' }],
    ] as const) {
      const wrongDestinationConfig = await client.callTool({
        name: 'sap_admin',
        arguments: {
          destination: 'prod',
          action,
          ...extraArgs,
        },
      });
      assert.strictEqual(wrongDestinationConfig.isError, true);
      assert.strictEqual(
        (
          wrongDestinationConfig.content as Array<{
            type: 'text';
            text: string;
          }>
        )[0]?.text,
        'mcp_scope_denied',
        `${action} is not admitted for a wrong destination`,
      );

      const scopedConfigMutation = await client.callTool({
        name: 'sap_admin',
        arguments: {
          destination: 'dev',
          action,
          ...extraArgs,
        },
      });
      assert.strictEqual(scopedConfigMutation.isError, true);
      assert.match(
        (
          scopedConfigMutation.content as Array<{
            type: 'text';
            text: string;
          }>
        )[0]?.text ?? '',
        /WRITE_SAFETY_READ_ONLY_MODE/u,
        `destination admission happens before write-safety denial for ${action}`,
      );
    }

    const wrongDestinationRfc = await client.callTool({
      name: 'sap_admin',
      arguments: {
        destination: 'prod',
        action: 'rfc',
        functionModule: 'STFC_CONNECTION',
      },
    });
    assert.strictEqual(wrongDestinationRfc.isError, true);
    assert.strictEqual(
      (
        wrongDestinationRfc.content as Array<{
          type: 'text';
          text: string;
        }>
      )[0]?.text,
      'mcp_scope_denied',
    );

    const scopedRfc = await client.callTool({
      name: 'sap_admin',
      arguments: {
        destination: 'dev',
        action: 'rfc',
        functionModule: 'STFC_CONNECTION',
      },
    });
    assert.strictEqual(scopedRfc.isError, true);
    assert.match(
      (
        scopedRfc.content as Array<{
          type: 'text';
          text: string;
        }>
      )[0]?.text ?? '',
      /WRITE_SAFETY_READ_ONLY_MODE/u,
      'destination admission happens before write-safety denial for the write-class RFC action',
    );

    const admittedButWriteGated = await client.callTool({
      name: 'sap_activate',
      arguments: {
        destination: 'dev',
        action: 'object',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
      },
    });
    assert.strictEqual(admittedButWriteGated.isError, true);
    assert.match(
      (
        admittedButWriteGated.content as Array<{ type: 'text'; text: string }>
      )[0]?.text ?? '',
      /WRITE_SAFETY_READ_ONLY_MODE/u,
    );
  } finally {
    await client.close();
    await server.close();
    await destinations.shutdown();
  }
});

test('destination mode projects sap_write only to write authority with exact actions and no raw URI fields', async () => {
  const destinations = destinationRegistry(() => undefined);
  const server = createMcpServer({
    toolSurface: 'facade',
    destinationRegistry: destinations,
    requestAccess: () => ({
      classes: ['read', 'write'],
      destinationKeys: ['dev'],
    }),
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({
    name: 'write-scope-test',
    version: '0.0.1',
  });
  await client.connect(clientTransport);

  try {
    const tools = await client.listTools();
    const write = tools.tools.find((tool) => tool.name === 'sap_write');
    assert.ok(write, 'write authority must list sap_write');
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
    for (const action of [
      'create_object_with_source',
      'update_source',
      'edit_method',
      'delete_object',
      'clone_object',
      'checkin_dry_run',
      'checkin_apply',
    ] as const) {
      assert.equal(operationClassForMcpTool('sap_write', { action }), 'write');
    }
    // Unimplemented facade actions still fail closed as write-class unknowns.
    assert.equal(
      operationClassForMcpTool('sap_write', { action: 'rename_object' }),
      'write',
    );
    const properties = write?.inputSchema.properties as Record<string, unknown>;
    assert.ok(!Object.hasOwn(properties, 'objectUri'));
    assert.ok(!Object.hasOwn(properties, 'objectUris'));
    assert.ok(properties.destination);

    const wrongDestination = await client.callTool({
      name: 'sap_write',
      arguments: {
        destination: 'prod',
        action: 'update_source',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        sourceCode: 'REPORT ztest.',
      },
    });
    assert.strictEqual(wrongDestination.isError, true);
    assert.strictEqual(
      (wrongDestination.content as Array<{ type: 'text'; text: string }>)[0]
        ?.text,
      'mcp_scope_denied',
    );

    const admittedButWriteGated = await client.callTool({
      name: 'sap_write',
      arguments: {
        destination: 'dev',
        action: 'update_source',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        sourceCode: 'REPORT ztest.',
      },
    });
    assert.strictEqual(admittedButWriteGated.isError, true);
    assert.match(
      (
        admittedButWriteGated.content as Array<{ type: 'text'; text: string }>
      )[0]?.text ?? '',
      /WRITE_SAFETY_READ_ONLY_MODE/u,
    );
  } finally {
    await client.close();
    await server.close();
    await destinations.shutdown();
  }
});

test('safe-execute scoped execution stays fail-closed for sap_write source-write shapes', async () => {
  const target = new CapturingServer();
  const access: McpRequestAccess = {
    classes: ['write'],
    destinationKeys: ['dev'],
    scoped: {
      tokenId: 'write-jti',
      principal: 'write-user',
      correlationId: 'scoped:execution:write',
      scopeId: '33333333-3333-4333-8333-333333333333',
      authorizationId: 'write-authorization',
      authorizationToken: 'write-token',
      executionId: '44444444-4444-4444-8444-444444444444',
      systemSid: 'TST',
      resourceKeys: ['CLAS:ZCL_SCOPE_TEST'],
      toolNames: ['sap_write'],
      operationClass: 'safe_execute',
      maxToolCalls: 1,
    },
  };
  const server = destinationModeServer(target as unknown as McpServer, {
    requestAccess: () => access,
  });
  let handlerCalls = 0;
  server.tool('sap_write', {}, async () => {
    handlerCalls++;
    return { content: [{ type: 'text' as const, text: 'unexpected' }] };
  });

  assert.equal(
    isMcpToolListed(access, 'sap_write'),
    false,
    'facade write actions do not have truthful exact scoped write envelopes',
  );
  const denied = await target.handlers.get('sap_write')!(
    {
      destination: 'dev',
      action: 'update_source',
      objectName: 'ZCL_SCOPE_TEST',
      objectType: 'CLAS',
      sourceCode: 'CLASS zcl_scope_test DEFINITION.\nENDCLASS.\n',
    },
    { sessionId: 'write-scope-session' },
  );
  assert.equal(denied.isError, true);
  assert.equal(denied.content[0]?.text, 'mcp_scope_denied');

  for (const action of ['checkin_dry_run', 'checkin_apply'] as const) {
    const deniedCheckin = await target.handlers.get('sap_write')!(
      {
        destination: 'dev',
        action,
        sourceDir: '/tmp/checkin-fixture',
      },
      { sessionId: 'write-scope-session' },
    );
    assert.equal(deniedCheckin.isError, true);
    assert.equal(deniedCheckin.content[0]?.text, 'mcp_scope_denied');
  }
  assert.equal(handlerCalls, 0);
});

test('safe-execute scoped execution stays fail-closed for sap_transport write mutations', async () => {
  const target = new CapturingServer();
  const access: McpRequestAccess = {
    classes: ['write'],
    destinationKeys: ['dev'],
    scoped: {
      tokenId: 'transport-release-jti',
      principal: 'transport-user',
      correlationId: 'scoped:execution:transport-release',
      scopeId: '55555555-5555-4555-8555-555555555555',
      authorizationId: 'transport-release-authorization',
      authorizationToken: 'transport-release-token',
      executionId: '66666666-6666-4666-8666-666666666666',
      systemSid: 'TST',
      resourceKeys: ['CLAS:ZCL_SCOPE_TEST'],
      toolNames: ['sap_transport'],
      operationClass: 'safe_execute',
      maxToolCalls: 1,
    },
  };
  const server = destinationModeServer(target as unknown as McpServer, {
    requestAccess: () => access,
  });
  let handlerCalls = 0;
  server.tool('sap_transport', {}, async () => {
    handlerCalls++;
    return { content: [{ type: 'text' as const, text: 'unexpected' }] };
  });

  assert.equal(
    isMcpToolListed(access, 'sap_transport'),
    false,
    'transport write mutations do not have truthful exact scoped write envelopes',
  );
  for (const action of ['release', 'reassign', 'update', 'delete'] as const) {
    const denied = await target.handlers.get('sap_transport')!(
      {
        destination: 'dev',
        action,
        transport: 'DEVK900001',
        newOwner: 'NEWOWNER',
        description: 'Updated description',
      },
      { sessionId: 'transport-write-scope-session' },
    );
    assert.equal(denied.isError, true);
    assert.equal(denied.content[0]?.text, 'mcp_scope_denied');
  }
  assert.equal(handlerCalls, 0);
});

test('mixed-action facade tools fail closed for scoped-read resource envelopes', async () => {
  const target = new CapturingServer();
  const access: McpRequestAccess = {
    classes: ['server', 'read'],
    destinationKeys: ['dev'],
    scoped: {
      tokenId: 'read-jti',
      principal: 'engineer@example.invalid',
      correlationId: 'scoped:execution:read',
      scopeId: '11111111-1111-4111-8111-111111111111',
      executionId: '22222222-2222-4222-8222-222222222222',
      systemSid: 'TST',
      resourceKeys: ['CLAS:ZCL_SCOPE_TEST'],
      toolNames: [
        'sap_read',
        'sap_navigate',
        'sap_quality',
        'sap_activate',
        'sap_write',
        'sap_transport',
      ],
      operationClass: 'read',
      maxToolCalls: 5,
    },
  };
  const server = destinationModeServer(target as unknown as McpServer, {
    requestAccess: () => access,
  });
  let handlerCalls = 0;
  server.tool('sap_read', {}, async () => {
    handlerCalls++;
    return { content: [{ type: 'text' as const, text: 'unexpected' }] };
  });
  server.tool('sap_navigate', {}, async () => {
    handlerCalls++;
    return { content: [{ type: 'text' as const, text: 'unexpected' }] };
  });
  server.tool('sap_quality', {}, async () => {
    handlerCalls++;
    return { content: [{ type: 'text' as const, text: 'unexpected' }] };
  });
  server.tool('sap_activate', {}, async () => {
    handlerCalls++;
    return { content: [{ type: 'text' as const, text: 'unexpected' }] };
  });
  server.tool('sap_write', {}, async () => {
    handlerCalls++;
    return { content: [{ type: 'text' as const, text: 'unexpected' }] };
  });
  server.tool('sap_transport', {}, async () => {
    handlerCalls++;
    return { content: [{ type: 'text' as const, text: 'unexpected' }] };
  });

  assert.equal(isMcpToolListed(access, 'sap_read'), false);
  assert.equal(isMcpToolListed(access, 'sap_navigate'), false);
  assert.equal(isMcpToolListed(access, 'sap_quality'), false);
  assert.equal(isMcpToolListed(access, 'sap_activate'), false);
  assert.equal(isMcpToolListed(access, 'sap_write'), false);
  assert.equal(isMcpToolListed(access, 'sap_transport'), false);
  for (const [name, action] of [
    ['sap_read', 'object_structure'],
    ['sap_navigate', 'definition'],
    ['sap_quality', 'syntax_check'],
    ['sap_activate', 'object'],
    ['sap_write', 'update_source'],
    ['sap_transport', 'inspect'],
  ] as const) {
    const denied = await target.handlers.get(name)!(
      {
        destination: 'dev',
        action,
        objectType: 'CLAS',
        objectName: 'ZCL_SCOPE_TEST',
      },
      { sessionId: 'session-1' },
    );
    assert.strictEqual(denied.isError, true);
    assert.strictEqual(denied.content[0]?.text, 'mcp_scope_denied');
  }
  assert.strictEqual(handlerCalls, 0);
});
