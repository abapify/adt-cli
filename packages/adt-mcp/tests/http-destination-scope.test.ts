import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  tlsFetch,
  createTlsTransport,
  startTestServer,
  testDestinationRegistry,
  assertScopeDenied,
} from './_tls-fixtures.js';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';

test('HTTP destination mode projects only read-scoped tools without weakening hidden write dispatch', async () => {
  const { registry: destinations, stats } = testDestinationRegistry();
  const server = await startTestServer({
    destinationServer: {
      destinationRegistry: destinations,
      requestIdentity: () => ({ principal: 'http-list-scope-test' }),
      requestAccess: () => ({ classes: ['read'], destinationKeys: ['dev'] }),
    },
  });
  const transport = createTlsTransport(server.url);
  const client = new Client({ name: 'http-list-scope-test', version: '0.0.1' });
  await client.connect(transport);

  try {
    const tools = await client.listTools();
    const names = new Set(tools.tools.map((tool) => tool.name));
    const gctsConfig = tools.tools.find((tool) => tool.name === 'gcts_config');
    const gctsActionSchema = gctsConfig?.inputSchema.properties?.action as
      { enum?: unknown[] } | undefined;

    assert.ok(names.has('system_info'));
    assert.ok(names.has('gcts_config'));
    assert.ok(!names.has('atc_run'));
    assert.ok(!names.has('run_unit_tests'));
    assert.ok(!names.has('lock_object'));
    assert.ok(!names.has('activate_object'));
    assert.deepStrictEqual(gctsActionSchema?.enum, ['get', 'list']);

    const denied = await client.callTool({
      name: 'lock_object',
      arguments: { destination: 'dev', objectName: 'ZCL_SCOPE_TEST' },
    });
    assertScopeDenied(denied);
    assert.strictEqual(stats.leases, 0);
    assert.strictEqual(stats.contexts, 0);

    const deniedGctsWrite = await client.callTool({
      name: 'gcts_config',
      arguments: {
        destination: 'dev',
        rid: 'SCOPE_TEST',
        action: 'set',
        key: 'scope-test',
        value: 'blocked',
      },
    });
    assert.strictEqual(deniedGctsWrite.isError, true);
    assert.strictEqual(
      (deniedGctsWrite.content as Array<{ type: 'text'; text: string }>)[0]
        ?.text,
      'mcp_scope_denied',
    );
    assert.strictEqual(stats.leases, 0);
    assert.strictEqual(stats.contexts, 0);

    const allowedGctsRead = await client.callTool({
      name: 'gcts_config',
      arguments: {
        destination: 'dev',
        rid: 'SCOPE_TEST',
        action: 'list',
      },
    });
    assert.notStrictEqual(
      (allowedGctsRead.content as Array<{ type: 'text'; text: string }>)[0]
        ?.text,
      'mcp_scope_denied',
    );
  } finally {
    await transport.close();
    await server.close();
    await destinations.shutdown();
  }
});

test('HTTP destination mode snapshots trusted access against provider mutation', async () => {
  const access: {
    classes: Array<'read' | 'write'>;
    destinationKeys: string[];
  } = {
    classes: ['read'],
    destinationKeys: ['dev'],
  };
  const { registry: destinations, stats } = testDestinationRegistry();
  const server = await startTestServer({
    destinationServer: {
      destinationRegistry: destinations,
      requestIdentity: () => ({ principal: 'http-access-snapshot-test' }),
      requestAccess: () => access,
    },
  });
  const transport = createTlsTransport(server.url);
  const client = new Client({
    name: 'http-access-snapshot-test',
    version: '0.0.1',
  });
  await client.connect(transport);
  access.classes.push('write');
  access.destinationKeys.push('prod');

  try {
    const tools = await client.listTools();
    const names = new Set(tools.tools.map((tool) => tool.name));
    assert.ok(names.has('system_info'));
    assert.ok(!names.has('lock_object'));
    assert.ok(!names.has('activate_object'));

    for (const call of [
      {
        name: 'system_info',
        arguments: { destination: 'prod' },
      },
      {
        name: 'lock_object',
        arguments: { destination: 'prod', objectName: 'ZCL_SCOPE_TEST' },
      },
    ]) {
      const denied = await client.callTool(call);
      assertScopeDenied(denied);
    }
    assert.strictEqual(stats.leases, 0);
    assert.strictEqual(stats.contexts, 0);

    const allowed = await client.callTool({
      name: 'gcts_config',
      arguments: {
        destination: 'dev',
        rid: 'SCOPE_TEST',
        action: 'list',
      },
    });
    assert.notStrictEqual(
      (allowed.content as Array<{ type: 'text'; text: string }>)[0]?.text,
      'mcp_scope_denied',
    );
  } finally {
    await transport.close();
    await server.close();
    await destinations.shutdown();
  }
});

test('HTTP destination mode treats malformed trusted access as no access', async () => {
  const access = JSON.parse('{"classes":"read","destinationKeys":["dev"]}');
  const { registry: destinations, stats } = testDestinationRegistry();
  const server = await startTestServer({
    destinationServer: {
      destinationRegistry: destinations,
      requestIdentity: () => ({ principal: 'http-malformed-access-test' }),
      requestAccess: () => access,
    },
  });
  const transport = createTlsTransport(server.url);
  const client = new Client({
    name: 'http-malformed-access-test',
    version: '0.0.1',
  });
  await client.connect(transport);

  try {
    const tools = await client.listTools();
    assert.deepStrictEqual(tools.tools, []);

    const denied = await client.callTool({
      name: 'system_info',
      arguments: { destination: 'dev' },
    });
    assertScopeDenied(denied);
    assert.strictEqual(stats.leases, 0);
    assert.strictEqual(stats.contexts, 0);
  } finally {
    await transport.close();
    await server.close();
    await destinations.shutdown();
  }
});

test('HTTP destination mode lists no operational tools without an authorised destination', async () => {
  const { registry: destinations, stats } = testDestinationRegistry();
  const server = await startTestServer({
    destinationServer: {
      destinationRegistry: destinations,
      requestIdentity: () => ({ principal: 'http-empty-destination-test' }),
      requestAccess: () => ({ classes: ['read'], destinationKeys: [] }),
    },
  });
  const transport = createTlsTransport(server.url);
  const client = new Client({
    name: 'http-empty-destination-test',
    version: '0.0.1',
  });
  await client.connect(transport);

  try {
    const tools = await client.listTools();
    assert.deepStrictEqual(tools.tools, []);

    const denied = await client.callTool({
      name: 'system_info',
      arguments: { destination: 'dev' },
    });
    assertScopeDenied(denied);
    assert.strictEqual(stats.leases, 0);
    assert.strictEqual(stats.contexts, 0);
  } finally {
    await transport.close();
    await server.close();
    await destinations.shutdown();
  }
});

test('HTTP destination mode fails closed when trusted access is absent', async () => {
  // eslint-disable-next-line prefer-const
  let access:
    { classes: Array<'read'>; destinationKeys: Array<string> } | undefined;
  const { registry: destinations, stats } = testDestinationRegistry();
  const server = await startTestServer({
    destinationServer: {
      destinationRegistry: destinations,
      requestIdentity: () => ({ principal: 'http-scope-test' }),
      requestAccess: () => access,
    },
  });
  const transport = createTlsTransport(server.url);
  const client = new Client({ name: 'http-scope-test', version: '0.0.1' });
  await client.connect(transport);
  // The value resolved at initialization is intentionally retained. A later
  // mutable value (or later request) cannot expand an active session's scope.
  access = { classes: ['read'], destinationKeys: ['dev'] };

  try {
    for (const call of [
      { name: 'system_info', arguments: { destination: 'dev' } },
      {
        name: 'lock_object',
        arguments: { destination: 'dev', objectName: 'ZCL_SCOPE_TEST' },
      },
    ]) {
      const result = await client.callTool(call);
      assertScopeDenied(result);
    }
    assert.strictEqual(stats.leases, 0);
    assert.strictEqual(stats.contexts, 0);
  } finally {
    await transport.close();
    await server.close();
    await destinations.shutdown();
  }
});

test('HTTP destination mode rejects a session when trusted identity derivation later fails', async () => {
  let identityAvailable = true;
  const { registry: destinations, stats } = testDestinationRegistry();
  const server = await startTestServer({
    destinationServer: {
      destinationRegistry: destinations,
      requestIdentity: () => {
        if (identityAvailable) return { principal: 'http-identity-test' };
        throw new Error('identity provider unavailable');
      },
      requestAccess: () => ({ classes: ['read'], destinationKeys: ['dev'] }),
    },
  });
  const transport = createTlsTransport(server.url);
  const client = new Client({ name: 'http-identity-test', version: '0.0.1' });
  await client.connect(transport);
  identityAvailable = false;

  try {
    await assert.rejects(
      async () =>
        await client.callTool({
          name: 'system_info',
          arguments: { destination: 'dev' },
        }),
      /mcp_session_identity_mismatch/u,
    );
    assert.strictEqual(stats.leases, 0);
  } finally {
    await transport.close();
    await server.close();
    await destinations.shutdown();
  }
});

test('HTTP destination mode rejects a session used by another authenticated principal', async () => {
  const { registry: destinations, stats } = testDestinationRegistry();
  const server = await startTestServer({
    trustForwardedAuth: true,
    destinationServer: {
      destinationRegistry: destinations,
      requestIdentity: ({ userHint }) => {
        if (!userHint) throw new Error('missing trusted user');
        return { principal: userHint.user, agentId: 'system-assistant' };
      },
      requestAccess: () => ({ classes: ['read'], destinationKeys: ['dev'] }),
    },
  });
  const transport = createTlsTransport(server.url, {
    requestInit: { headers: { 'X-Forwarded-User': 'alice' } },
  });
  const client = new Client({ name: 'http-session-test', version: '0.0.1' });
  await client.connect(transport);
  assert.ok(transport.sessionId);

  try {
    const response = await tlsFetch(server.url, {
      method: 'POST',
      headers: {
        Accept: 'application/json, text/event-stream',
        'Content-Type': 'application/json',
        'Mcp-Session-Id': transport.sessionId,
        'X-Forwarded-User': 'bob',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'system_info',
          arguments: { destination: 'dev' },
        },
      }),
    });

    assert.strictEqual(response.status, 403);
    const body = (await response.json()) as {
      error?: { message?: string };
    };
    assert.strictEqual(body.error?.message, 'mcp_session_identity_mismatch');
    assert.strictEqual(stats.leases, 0);
    assert.strictEqual(stats.contexts, 0);
  } finally {
    await transport.close();
    await server.close();
    await destinations.shutdown();
  }
});

test('HTTP destination mode projects and admits read-class facade actions exactly', async () => {
  const { registry: destinations, stats } = testDestinationRegistry();
  const server = await startTestServer({
    toolSurface: 'facade',
    destinationServer: {
      destinationRegistry: destinations,
      requestIdentity: () => ({ principal: 'http-navigate-facade-test' }),
      requestAccess: () => ({ classes: ['read'], destinationKeys: ['dev'] }),
    },
  });
  const transport = createTlsTransport(server.url);
  const client = new Client({
    name: 'http-navigate-facade-test',
    version: '1',
  });
  await client.connect(transport);

  try {
    const tools = await client.listTools();
    const names = tools.tools.map((tool) => tool.name).sort();
    assert.deepStrictEqual(names, [
      'sap_admin',
      'sap_navigate',
      'sap_quality',
      'sap_read',
      'sap_search',
      'sap_transport',
    ]);
    const admin = tools.tools.find((tool) => tool.name === 'sap_admin');
    assert.ok(admin);
    assert.deepStrictEqual(
      (admin.inputSchema.properties?.action as { enum?: unknown[] } | undefined)
        ?.enum,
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
    assert.equal(admin.inputSchema.properties?.objectUri, undefined);
    assert.equal(admin.inputSchema.properties?.objectUris, undefined);

    const navigate = tools.tools.find((tool) => tool.name === 'sap_navigate');
    assert.ok(navigate);
    const actionSchema = navigate.inputSchema.properties?.action as
      { enum?: unknown[] } | undefined;
    assert.deepStrictEqual(actionSchema?.enum, [
      'definition',
      'references',
      'callers',
      'callees',
      'impact',
      'type_hierarchy',
    ]);
    assert.equal(navigate.inputSchema.properties?.objectUri, undefined);
    assert.equal(navigate.inputSchema.properties?.objectUris, undefined);
    assert.deepEqual(navigate.inputSchema.properties?.baseUrl, { not: {} });
    assert.notEqual(navigate.inputSchema.properties?.destination, undefined);

    const quality = tools.tools.find((tool) => tool.name === 'sap_quality');
    assert.ok(quality);
    assert.deepStrictEqual(
      (
        quality.inputSchema.properties?.action as
          { enum?: unknown[] } | undefined
      )?.enum,
      ['syntax_check', 'lint', 'lint_and_fix', 'list_rules'],
    );
    assert.equal(quality.inputSchema.properties?.objectUri, undefined);
    assert.equal(quality.inputSchema.properties?.objectUris, undefined);

    const transport = tools.tools.find((tool) => tool.name === 'sap_transport');
    assert.ok(transport);
    assert.deepStrictEqual(
      (
        transport.inputSchema.properties?.action as
          { enum?: unknown[] } | undefined
      )?.enum,
      ['inspect_current', 'list', 'inspect', 'objects', 'metadata'],
    );
    assert.equal(transport.inputSchema.properties?.objectUri, undefined);
    assert.equal(transport.inputSchema.properties?.objectUris, undefined);
    assert.equal(transport.inputSchema.properties?.transportUri, undefined);

    const result = await client.callTool({
      name: 'sap_navigate',
      arguments: {
        destination: 'dev',
        action: 'definition',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
      },
    });
    assert.notStrictEqual(
      (result.content as Array<{ type: 'text'; text: string }>)[0]?.text,
      'mcp_scope_denied',
    );
    assert.strictEqual(stats.leases, 1);
    assert.strictEqual(stats.contexts, 1);

    const lint = await client.callTool({
      name: 'sap_quality',
      arguments: {
        destination: 'dev',
        action: 'lint',
        source: 'REPORT zhttp_destination_lint.',
      },
    });
    assert.notStrictEqual(
      (lint.content as Array<{ type: 'text'; text: string }>)[0]?.text,
      'mcp_scope_denied',
    );
    assert.strictEqual(stats.leases, 1);
    assert.strictEqual(stats.contexts, 1);

    const connect = await client.callTool({
      name: 'sap_admin',
      arguments: { destination: 'dev', action: 'connect' },
    });
    assert.notStrictEqual(
      (connect.content as Array<{ type: 'text'; text: string }>)[0]?.text,
      'mcp_scope_denied',
    );
    const disconnect = await client.callTool({
      name: 'sap_admin',
      arguments: { destination: 'dev', action: 'disconnect' },
    });
    assert.notStrictEqual(
      (disconnect.content as Array<{ type: 'text'; text: string }>)[0]?.text,
      'mcp_scope_denied',
    );
    assert.strictEqual(stats.leases, 1);
    assert.strictEqual(stats.contexts, 1);

    for (const [action, extraArgs] of [
      ['gcts_list_repos', {}],
      ['gcts_get_repo', { rid: 'example-repo' }],
      ['gcts_list_branches', { rid: 'example-repo' }],
      ['gcts_log', { rid: 'example-repo' }],
      ['gcts_config_get', { rid: 'example-repo', key: 'VCS_TARGET_DIR' }],
      ['gcts_config_list', { rid: 'example-repo' }],
    ] as const) {
      const admittedGctsRead = await client.callTool({
        name: 'sap_admin',
        arguments: {
          destination: 'dev',
          action,
          ...extraArgs,
        },
      });
      assert.notStrictEqual(
        (admittedGctsRead.content as Array<{ type: 'text'; text: string }>)[0]
          ?.text,
        'mcp_scope_denied',
        `${action} is admitted by read-only destination authority`,
      );
    }
  } finally {
    await transport.close();
    await server.close();
    await destinations.shutdown();
  }
});
