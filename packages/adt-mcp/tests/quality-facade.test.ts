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

describe('sap_quality partial facade integration', () => {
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
    client = new Client({ name: 'quality-facade-test', version: '1' });
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    await client.close().catch(() => undefined);
    await mcpServer.close().catch(() => undefined);
    await mockAdt.stop();
  });

  it('dispatches syntax_check with output parity to check_syntax', async () => {
    const args = {
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
      version: 'inactive',
    };
    const fine = await callTool('check_syntax', { ...connArgs(), ...args });
    const facade = await callTool('sap_quality', {
      ...connArgs(),
      ...args,
      action: 'syntax_check',
    });
    assert.equal(facade.raw.isError, fine.raw.isError);
    assert.deepEqual(facade.json, fine.json);
    const payload = facade.json as {
      hasErrors?: boolean;
      hasWarnings?: boolean;
      reports?: unknown[];
    };
    assert.equal(typeof payload.hasErrors, 'boolean');
    assert.equal(typeof payload.hasWarnings, 'boolean');
    assert.ok(Array.isArray(payload.reports));
  });

  it('dispatches lint with output parity to lint_abap lint action', async () => {
    const source = "REPORT zquality_facade_demo.\nWRITE: 'ok'.";
    const fine = await callTool('lint_abap', {
      action: 'lint',
      source,
      objectName: 'ZQUALITY_FACADE_DEMO',
      lintPreset: 'onpremise',
    });
    const facade = await callTool('sap_quality', {
      action: 'lint',
      source,
      objectName: 'ZQUALITY_FACADE_DEMO',
      lintPreset: 'onpremise',
    });
    assert.equal(facade.raw.isError, fine.raw.isError);
    assert.deepEqual(facade.json, fine.json);
    assert.ok(
      Array.isArray((facade.json as { issues?: unknown[] }).issues),
      'lint facade must return the fine-grained issues payload',
    );
  });

  it('rejects raw object URI escape hatches', async () => {
    const syntaxResult = await callTool('sap_quality', {
      ...connArgs(),
      action: 'syntax_check',
      objectName: 'ZCL_EXAMPLE',
      objectUri: '/sap/bc/adt/oo/classes/zcl_example',
    });
    assert.equal(syntaxResult.raw.isError, true);

    const lintResult = await callTool('sap_quality', {
      action: 'lint',
      source: 'REPORT zdemo.',
      objectUris: ['/sap/bc/adt/oo/classes/zcl_example'],
    });
    assert.equal(lintResult.raw.isError, true);
  });

  it('does not expose unimplemented quality actions in the public enum', async () => {
    const tools = await client.listTools();
    const quality = tools.tools.find((tool) => tool.name === 'sap_quality');
    assert.deepEqual(
      (quality?.inputSchema.properties?.action as { enum?: string[] })?.enum,
      ['syntax_check', 'lint'],
    );
    for (const forbidden of [
      'atc_run',
      'unit_tests',
      'lint_and_fix',
      'list_rules',
    ]) {
      assert.ok(
        !(
          quality?.inputSchema.properties?.action as { enum?: string[] }
        )?.enum?.includes(forbidden),
        `${forbidden} must not be advertised as a facade action`,
      );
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
  const offlineClient = new Client({
    name: 'quality-validation-test',
    version: '1',
  });
  await server.connect(serverTransport);
  await offlineClient.connect(clientTransport);
  try {
    const result = await callToolOn(offlineClient, 'sap_quality', {
      baseUrl: 'http://offline.invalid',
      ...args,
    });
    return { result, clientFactoryCalls };
  } finally {
    await offlineClient.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}

describe('sap_quality validation ordering and local-only lint', () => {
  it('rejects missing syntax objectName before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'syntax_check',
      });
    assert.equal(result.raw.isError, true);
    assert.match(String(result.json), /objectName/u);
    assert.equal(clientFactoryCalls, 0);
  });

  it('rejects missing lint source before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'lint',
      });
    assert.equal(result.raw.isError, true);
    assert.match(String(result.json), /source/u);
    assert.equal(clientFactoryCalls, 0);
  });

  it('executes lint locally without client resolution or SAP I/O', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'lint',
        source: 'REPORT zlocal_only.',
        objectName: 'ZLOCAL_ONLY',
      });
    assert.notEqual(result.raw.isError, true);
    assert.ok(
      Array.isArray((result.json as { issues?: unknown[] }).issues),
      'local lint must return an issues array',
    );
    assert.equal(clientFactoryCalls, 0);
  });
});
