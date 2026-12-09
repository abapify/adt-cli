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

describe('sap_quality canonical facade integration', () => {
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

  it('dispatches lint_and_fix with output parity to lint_abap lint_and_fix action', async () => {
    const source = "REPORT zquality_fix_demo.\nWRITE: 'ok'.";
    const canonical = {
      source,
      objectName: 'ZQUALITY_FIX_DEMO',
      lintPreset: 'onpremise',
      ruleOverrides: {},
    };
    const fine = await callTool('lint_abap', {
      action: 'lint_and_fix',
      ...canonical,
    });
    const facade = await callTool('sap_quality', {
      action: 'lint_and_fix',
      ...canonical,
    });
    assert.equal(facade.raw.isError, fine.raw.isError);
    assert.deepEqual(facade.json, fine.json);
    const payload = facade.json as { source?: string; remaining?: unknown[] };
    assert.equal(typeof payload.source, 'string');
    assert.ok(Array.isArray(payload.remaining));
  });

  it('dispatches list_rules with output parity to lint_abap list_rules action', async () => {
    const canonical = {
      objectName: 'ZQUALITY_RULES_DEMO',
      lintPreset: 'btp',
      ruleOverrides: {},
    };
    const fine = await callTool('lint_abap', {
      action: 'list_rules',
      ...canonical,
    });
    const facade = await callTool('sap_quality', {
      action: 'list_rules',
      ...canonical,
    });
    assert.equal(facade.raw.isError, fine.raw.isError);
    assert.deepEqual(facade.json, fine.json);
    const payload = facade.json as { rules?: Array<{ key?: string }> };
    assert.ok(Array.isArray(payload.rules));
    assert.ok(payload.rules.length > 0);
    assert.equal(typeof payload.rules[0]?.key, 'string');
  });

  it('dispatches unit_tests with output parity to run_unit_tests without coverage', async () => {
    const args = {
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
    };
    const fine = await callTool('run_unit_tests', { ...connArgs(), ...args });
    const facade = await callTool('sap_quality', {
      ...connArgs(),
      ...args,
      action: 'unit_tests',
    });
    assert.equal(facade.raw.isError, fine.raw.isError);
    assert.deepEqual(facade.json, fine.json);
    const payload = facade.json as { totalTests?: number; passCount?: number };
    assert.equal(typeof payload.totalTests, 'number');
    assert.equal(typeof payload.passCount, 'number');
  });

  for (const coverageFormat of ['jacoco', 'sonar-generic'] as const) {
    it(`dispatches unit_tests coverage with ${coverageFormat} parity`, async () => {
      const args = {
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        coverage: true,
        coverageFormat,
      };
      const fine = await callTool('run_unit_tests', {
        ...connArgs(),
        ...args,
      });
      const facade = await callTool('sap_quality', {
        ...connArgs(),
        ...args,
        action: 'unit_tests',
      });
      assert.equal(facade.raw.isError, fine.raw.isError);
      assert.deepEqual(facade.json, fine.json);
      const payload = facade.json as {
        coverage?: { format?: string; xml?: string; warning?: string };
      };
      assert.equal(payload.coverage?.format, coverageFormat);
      assert.equal(typeof payload.coverage?.xml, 'string');
    });
  }

  it('defaults facade coverageFormat to jacoco like fine-grained run_unit_tests', async () => {
    const args = {
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
      coverage: true,
    };
    const fine = await callTool('run_unit_tests', { ...connArgs(), ...args });
    const facade = await callTool('sap_quality', {
      ...connArgs(),
      ...args,
      action: 'unit_tests',
    });
    assert.equal(facade.raw.isError, fine.raw.isError);
    assert.deepEqual(facade.json, fine.json);
    const payload = facade.json as { coverage?: { format?: string } };
    assert.equal(payload.coverage?.format, 'jacoco');
  });

  it('dispatches atc_run with output parity to fine-grained atc_run for canonical objects scope', async () => {
    const args = {
      scope: {
        kind: 'objects',
        objects: [{ objectType: 'CLAS', objectName: 'ZCL_EXAMPLE' }],
      },
      variant: 'TEST_VARIANT',
    };
    const fine = await callTool('atc_run', { ...connArgs(), ...args });
    const facade = await callTool('sap_quality', {
      ...connArgs(),
      ...args,
      action: 'atc_run',
    });
    assert.equal(facade.raw.isError, fine.raw.isError);
    assert.deepEqual(facade.json, fine.json);
    const payload = facade.json as {
      checkVariant?: string;
      findings?: Array<Record<string, unknown>>;
    };
    assert.equal(payload.checkVariant, 'TEST_VARIANT');
    assert.ok(Array.isArray(payload.findings));
    assert.doesNotMatch(
      JSON.stringify(payload),
      /(?:objectUri|worklist|\/sap\/bc\/adt)/iu,
      'facade ATC output must preserve the URI-free fine-grained contract',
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

  it('exposes exactly the implemented quality actions in the public enum', async () => {
    const tools = await client.listTools();
    const quality = tools.tools.find((tool) => tool.name === 'sap_quality');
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
    try {
      const result = await callToolOn(offlineClient, 'sap_quality', {
        baseUrl: 'http://offline.invalid',
        ...args,
      });
      return { result, clientFactoryCalls };
    } catch (error) {
      return {
        result: {
          json: error instanceof Error ? error.message : String(error),
          raw: { isError: true as const, content: [] },
        },
        clientFactoryCalls,
      };
    }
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

  it('rejects missing lint_and_fix source before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'lint_and_fix',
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

  it('executes lint_and_fix locally without client resolution or SAP I/O', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'lint_and_fix',
        source: 'REPORT zlocal_fix.',
        objectName: 'ZLOCAL_FIX',
      });
    assert.notEqual(result.raw.isError, true);
    const payload = result.json as { source?: string; remaining?: unknown[] };
    assert.equal(typeof payload.source, 'string');
    assert.ok(Array.isArray(payload.remaining));
    assert.equal(clientFactoryCalls, 0);
  });

  it('executes list_rules locally without source, client resolution, or SAP I/O', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'list_rules',
        objectName: 'ZLOCAL_RULES',
      });
    assert.notEqual(result.raw.isError, true);
    assert.ok(
      Array.isArray((result.json as { rules?: unknown[] }).rules),
      'local rule listing must return a rules array',
    );
    assert.equal(clientFactoryCalls, 0);
  });

  it('rejects missing or empty unit_tests objectName before client resolution', async () => {
    for (const objectName of [undefined, '']) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution({
          action: 'unit_tests',
          ...(objectName === undefined ? {} : { objectName }),
        });
      assert.equal(result.raw.isError, true);
      assert.match(String(result.json), /objectName/u);
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects unit_tests coverage disagreement before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'unit_tests',
        objectName: 'ZCL_EXAMPLE',
        coverage: true,
        withCoverage: false,
      });
    assert.equal(result.raw.isError, true);
    assert.match(String(result.json), /coverage options disagree/u);
    assert.equal(clientFactoryCalls, 0);
  });

  it('rejects unknown quality actions before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'not_a_quality_action',
        objectName: 'ZCL_EXAMPLE',
      });
    assert.equal(result.raw.isError, true);
    assert.match(
      String(result.json),
      /Input validation error|Invalid option|Invalid enum/u,
    );
    assert.equal(clientFactoryCalls, 0);
  });

  it('rejects unit_tests raw URI escape hatches before client resolution', async () => {
    for (const escapeHatch of [
      { objectUri: '/sap/bc/adt/oo/classes/zcl_example' },
      { objectUris: ['/sap/bc/adt/oo/classes/zcl_example'] },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution({
          action: 'unit_tests',
          objectName: 'ZCL_EXAMPLE',
          ...escapeHatch,
        });
      assert.equal(result.raw.isError, true);
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects coverage and ATC union fields for syntax_check before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'syntax_check',
        objectName: 'ZCL_EXAMPLE',
        withCoverage: true,
        coverageFormat: 'jacoco',
        scope: { kind: 'package', packageName: 'ZPACKAGE' },
        variant: 'TEST_VARIANT',
      });
    assert.equal(result.raw.isError, true);
    assert.match(String(result.json), /does not accept/u);
    assert.match(String(result.json), /withCoverage/u);
    assert.match(String(result.json), /coverageFormat/u);
    assert.match(String(result.json), /scope/u);
    assert.match(String(result.json), /variant/u);
    assert.equal(clientFactoryCalls, 0);
  });

  it('rejects syntax and coverage union fields for lint before execution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'lint',
        source: 'REPORT zdemo.',
        objectType: 'CLAS',
        version: 'active',
        coverage: true,
        variant: 'TEST_VARIANT',
      });
    assert.equal(result.raw.isError, true);
    assert.match(String(result.json), /does not accept/u);
    assert.match(String(result.json), /objectType/u);
    assert.match(String(result.json), /version/u);
    assert.match(String(result.json), /coverage/u);
    assert.match(String(result.json), /variant/u);
    assert.equal(clientFactoryCalls, 0);
  });

  it('rejects syntax ATC AUnit and raw URI fields for lint_and_fix before execution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'lint_and_fix',
        source: 'REPORT zdemo.',
        objectType: 'CLAS',
        version: 'active',
        coverage: true,
        scope: { kind: 'package', packageName: 'ZPACKAGE' },
        variant: 'TEST_VARIANT',
      });
    assert.equal(result.raw.isError, true);
    assert.match(String(result.json), /does not accept/u);
    assert.match(String(result.json), /objectType/u);
    assert.match(String(result.json), /version/u);
    assert.match(String(result.json), /coverage/u);
    assert.match(String(result.json), /scope/u);
    assert.match(String(result.json), /variant/u);
    assert.equal(clientFactoryCalls, 0);

    const rawUri = await callFacadeWithoutClientResolution({
      action: 'lint_and_fix',
      source: 'REPORT zdemo.',
      objectUri: '/sap/bc/adt/oo/classes/zcl_example',
    });
    assert.equal(rawUri.result.raw.isError, true);
    assert.equal(rawUri.clientFactoryCalls, 0);
  });

  it('rejects source and other irrelevant union fields for list_rules before execution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'list_rules',
        source: 'REPORT zwrong.',
        objectType: 'CLAS',
        version: 'active',
        withCoverage: true,
        coverageFormat: 'jacoco',
        scope: { kind: 'package', packageName: 'ZPACKAGE' },
        variant: 'TEST_VARIANT',
      });
    assert.equal(result.raw.isError, true);
    assert.match(String(result.json), /does not accept/u);
    assert.match(String(result.json), /source/u);
    assert.match(String(result.json), /objectType/u);
    assert.match(String(result.json), /version/u);
    assert.match(String(result.json), /withCoverage/u);
    assert.match(String(result.json), /coverageFormat/u);
    assert.match(String(result.json), /scope/u);
    assert.match(String(result.json), /variant/u);
    assert.equal(clientFactoryCalls, 0);

    const rawUris = await callFacadeWithoutClientResolution({
      action: 'list_rules',
      objectUris: ['/sap/bc/adt/oo/classes/zcl_example'],
    });
    assert.equal(rawUris.result.raw.isError, true);
    assert.equal(rawUris.clientFactoryCalls, 0);
  });

  it('rejects irrelevant unit_tests union fields before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'unit_tests',
        objectName: 'ZCL_EXAMPLE',
        source: 'REPORT zwrong.',
        version: 'active',
        scope: { kind: 'package', packageName: 'ZPACKAGE' },
      });
    assert.equal(result.raw.isError, true);
    assert.match(String(result.json), /does not accept/u);
    assert.match(String(result.json), /source/u);
    assert.match(String(result.json), /version/u);
    assert.match(String(result.json), /scope/u);
    assert.equal(clientFactoryCalls, 0);
  });

  it('rejects missing or malformed atc_run scope before client resolution', async () => {
    for (const scope of [
      undefined,
      { kind: 'objects', objects: [] },
      { kind: 'object', objectName: 'ZCL_EXAMPLE' },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution({
          action: 'atc_run',
          ...(scope === undefined ? {} : { scope }),
        });
      assert.equal(result.raw.isError, true);
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects irrelevant quality union fields for atc_run before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'atc_run',
        scope: {
          kind: 'objects',
          objects: [{ objectType: 'CLAS', objectName: 'ZCL_EXAMPLE' }],
        },
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        source: 'REPORT zwrong.',
        coverage: true,
      });
    assert.equal(result.raw.isError, true);
    assert.match(String(result.json), /does not accept/u);
    assert.match(String(result.json), /objectName/u);
    assert.match(String(result.json), /objectType/u);
    assert.match(String(result.json), /source/u);
    assert.match(String(result.json), /coverage/u);
    assert.equal(clientFactoryCalls, 0);
  });

  it('rejects atc_run raw URI escape hatches before client resolution', async () => {
    for (const escapeHatch of [
      { objectUri: '/sap/bc/adt/packages/zpackage' },
      { objectUris: ['/sap/bc/adt/packages/zpackage'] },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution({
          action: 'atc_run',
          scope: { kind: 'package', packageName: 'ZPACKAGE' },
          ...escapeHatch,
        });
      assert.equal(result.raw.isError, true);
      assert.equal(clientFactoryCalls, 0);
    }
  });
});
