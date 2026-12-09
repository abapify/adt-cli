import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMockAdtServer, type MockAdtServer } from '@abapify/adt-fixtures';
import { createAdtClient, type AdtClient } from '@abapify/adt-client';
import {
  CheckinService,
  type CheckinResult,
  type WriteSafetyPolicy,
} from '@abapify/adt-services';
import { createMcpServer } from '../src/lib/server';
import type { ConnectionParams } from '../src/lib/types';
import { WRITE_ENABLED_TEST_POLICY } from './write-policy';

const WRITE_SOURCE_TEST_POLICY: WriteSafetyPolicy = {
  readOnly: false,
  allowWrites: true,
};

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

async function parity(
  fineArgs: Record<string, unknown>,
  facadeArgs: Record<string, unknown>,
): Promise<void> {
  const fine = await callTool('update_source', {
    ...connArgs(),
    ...fineArgs,
  });
  const facade = await callTool('sap_write', {
    ...connArgs(),
    ...facadeArgs,
  });
  assert.equal(facade.raw.isError, fine.raw.isError);
  assert.deepEqual(facade.json, fine.json);
}

const sourceWriteEvents: string[] = [];
const sourcePutBodies: string[] = [];
const createdAdtClients: AdtClient[] = [];
let forceCrlfSourceReads = false;

function instrumentedAdtClient(params: ConnectionParams): AdtClient {
  const adtClient = createAdtClient({
    baseUrl: params.baseUrl,
    username: params.username ?? '',
    password: params.password ?? '',
    client: params.client,
  });
  createdAdtClients.push(adtClient);
  const originalFetch = adtClient.fetch.bind(adtClient);
  adtClient.fetch = async (url, options) => {
    const method = (options?.method ?? 'GET').toUpperCase();
    if (url.includes('_action=LOCK')) sourceWriteEvents.push('lock');
    if (url.includes('_action=UNLOCK')) sourceWriteEvents.push('unlock');
    if (url.includes('/source/main') && method === 'GET') {
      sourceWriteEvents.push('read');
    }
    if (url.includes('/source/main') && method === 'PUT') {
      sourceWriteEvents.push('write');
      sourcePutBodies.push(String(options?.body ?? ''));
    }

    const response = await originalFetch(url, options);
    if (
      forceCrlfSourceReads &&
      url.includes('/source/main') &&
      method === 'GET'
    ) {
      return String(response).replaceAll('\n', '\r\n');
    }
    return response;
  };
  return adtClient;
}

describe('sap_write partial facade integration', () => {
  beforeAll(async () => {
    mockAdt = createMockAdtServer();
    port = (await mockAdt.start()).port;
    mcpServer = createMcpServer({
      toolSurface: 'both',
      writeSafetyPolicy: WRITE_ENABLED_TEST_POLICY,
      clientFactory: instrumentedAdtClient,
    });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await mcpServer.connect(serverTransport);
    client = new Client({ name: 'write-facade-test', version: '1' });
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    await client.close().catch(() => undefined);
    await mcpServer.close().catch(() => undefined);
    await mockAdt.stop();
  });

  it('dispatches update_source with output parity to fine-grained update', async () => {
    await parity(
      {
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        sourceCode: 'CLASS zcl_example DEFINITION.\nENDCLASS.\n',
      },
      {
        action: 'update_source',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        sourceCode: 'CLASS zcl_example DEFINITION.\nENDCLASS.\n',
      },
    );
    assert.equal(
      mockAdt.locks.get('/sap/bc/adt/oo/classes/zcl_example'),
      undefined,
      'successful facade write must release the SAP object lock',
    );
  });

  it('dispatches edit_method with output parity to fine-grained editMethod', async () => {
    const replacement = "WRITE: / 'changed'.";
    await parity(
      {
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        action: 'editMethod',
        methodName: 'do_something',
        sourceCode: replacement,
      },
      {
        action: 'edit_method',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        methodName: 'do_something',
        sourceCode: replacement,
      },
    );
    sourceWriteEvents.length = 0;
    sourcePutBodies.length = 0;
    const facade = await callTool('sap_write', {
      ...connArgs(),
      action: 'edit_method',
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
      methodName: 'do_something',
      sourceCode: replacement,
    });
    assert.deepEqual(facade.json, {
      status: 'updated',
      object: 'ZCL_EXAMPLE',
      action: 'editMethod',
    });
    assert.deepEqual(sourceWriteEvents, ['lock', 'read', 'write', 'unlock']);
    assert.equal(sourcePutBodies.length, 1);
    const writtenSource = sourcePutBodies[0] ?? '';
    assert.ok(writtenSource.includes(replacement));
    assert.ok(
      writtenSource.includes(
        'CLASS zcl_example DEFINITION PUBLIC FINAL CREATE PUBLIC.',
      ),
    );
    assert.ok(writtenSource.includes('CLASS zcl_example IMPLEMENTATION.'));
    assert.ok(writtenSource.includes('ENDCLASS.'));
    assert.equal(
      mockAdt.locks.get('/sap/bc/adt/oo/classes/zcl_example'),
      undefined,
      'successful facade method edit must release the SAP object lock',
    );
  });

  it('preserves CRLF line endings in method-scoped writes', async () => {
    sourceWriteEvents.length = 0;
    sourcePutBodies.length = 0;
    forceCrlfSourceReads = true;
    try {
      const facade = await callTool('sap_write', {
        ...connArgs(),
        action: 'edit_method',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        methodName: 'do_something',
        sourceCode: "WRITE: / 'crlf changed'.",
      });
      assert.deepEqual(facade.json, {
        status: 'updated',
        object: 'ZCL_EXAMPLE',
        action: 'editMethod',
      });
    } finally {
      forceCrlfSourceReads = false;
    }

    const writtenSource = sourcePutBodies.at(-1) ?? '';
    assert.ok(writtenSource.includes("WRITE: / 'crlf changed'."));
    assert.ok(writtenSource.includes('\r\n'));
    assert.equal(
      writtenSource.split('\n').length - 1,
      writtenSource.split('\r\n').length - 1,
      'every line feed in the reconstructed source must be part of CRLF',
    );
  });

  it('rejects raw object URI escape hatches', async () => {
    const updateResult = await callTool('sap_write', {
      ...connArgs(),
      action: 'update_source',
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
      sourceCode: 'CLASS zcl_example DEFINITION.\nENDCLASS.\n',
      objectUri: '/sap/bc/adt/oo/classes/zcl_example',
    });
    assert.equal(updateResult.raw.isError, true);

    const editResult = await callTool('sap_write', {
      ...connArgs(),
      action: 'edit_method',
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
      methodName: 'do_something',
      sourceCode: "WRITE: / 'changed'.",
      objectUris: ['/sap/bc/adt/oo/classes/zcl_example'],
    });
    assert.equal(editResult.raw.isError, true);
  });

  it('exposes exactly the implemented action enum in tools/list', async () => {
    const tools = await client.listTools();
    const write = tools.tools.find((tool) => tool.name === 'sap_write');
    assert.deepEqual(
      (write?.inputSchema.properties?.action as { enum?: string[] })?.enum,
      ['update_source', 'edit_method', 'checkin_dry_run', 'checkin_apply'],
    );
  });

  it('dispatches checkin_dry_run with exact output parity to fine-grained checkin', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sap-write-checkin-empty-'));
    const fine = await callTool('checkin', {
      ...connArgs(),
      sourceDir: dir,
      dryRun: true,
    });
    const facade = await callTool('sap_write', {
      ...connArgs(),
      action: 'checkin_dry_run',
      sourceDir: dir,
    });
    assert.equal(fine.raw.isError, undefined);
    assert.equal(facade.raw.isError, undefined);
    assert.deepEqual(facade.json, fine.json);
    assert.equal((facade.json as { discovered?: number }).discovered, 0);
    assert.deepEqual((facade.json as { totals?: unknown }).totals, {
      saved: 0,
      failed: 0,
      unchanged: 0,
      activated: 0,
    });
  });

  it('maps checkin_apply to CheckinService with dryRun=false', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sap-write-checkin-apply-'));
    const prototype = CheckinService.prototype as CheckinService;
    const original = prototype.checkin;
    const observedInputs: Array<Parameters<CheckinService['checkin']>[0]> = [];
    prototype.checkin = function (input) {
      observedInputs.push(input);
      return original.call(this, input);
    };
    try {
      const facade = await callTool('sap_write', {
        ...connArgs(),
        action: 'checkin_apply',
        sourceDir: dir,
        format: 'abapgit',
        rootPackage: 'ZCHECKIN',
        transport: 'DEVK900001',
        objectTypes: ['CLAS', 'INTF'],
        activate: false,
        unlock: true,
        abapLanguageVersion: '5',
      });
      assert.equal(facade.raw.isError, undefined);
      assert.equal((facade.json as { discovered?: number }).discovered, 0);
      assert.equal(observedInputs.length, 1);
      const { adkContext, ...serviceInput } = observedInputs[0];
      assert.deepEqual(serviceInput, {
        sourceDir: dir,
        format: 'abapgit',
        rootPackage: 'ZCHECKIN',
        transport: 'DEVK900001',
        objectTypes: ['CLAS', 'INTF'],
        dryRun: false,
        activate: false,
        unlock: true,
        abapLanguageVersion: '5',
      });
      assert.ok(adkContext, 'checkin must use a request-scoped ADK context');
      assert.equal(adkContext.client, createdAdtClients.at(-1));
      assert.ok(adkContext.lockStore);
      assert.ok(adkContext.lockService);
    } finally {
      prototype.checkin = original;
    }
  });

  it('marks incomplete checkin apply as a tool error on fine and facade surfaces', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sap-write-checkin-failed-'));
    const failedResult: CheckinResult = {
      sourceDir: dir,
      format: 'abapgit',
      discovered: 1,
      actions: { update: 1 },
      apply: {
        tiers: [
          {
            tier: 'app',
            size: 1,
            saved: 0,
            failed: 1,
            unchanged: 0,
            activated: 0,
            errors: [
              { name: 'ZCL_EXAMPLE', type: 'CLAS', error: 'save failed' },
            ],
          },
        ],
        totals: { saved: 0, failed: 1, unchanged: 0, activated: 0 },
        aborted: false,
      },
      groups: [
        {
          tier: 'app',
          entries: [{ name: 'ZCL_EXAMPLE', type: 'CLAS', action: 'update' }],
        },
      ],
      aborted: false,
      summary: '1 object failed to save',
    };
    const prototype = CheckinService.prototype as CheckinService;
    const original = prototype.checkin;
    prototype.checkin = async () => failedResult;
    try {
      const fine = await callTool('checkin', {
        ...connArgs(),
        sourceDir: dir,
      });
      const facade = await callTool('sap_write', {
        ...connArgs(),
        action: 'checkin_apply',
        sourceDir: dir,
      });
      assert.equal(fine.raw.isError, true);
      assert.equal(facade.raw.isError, true);
      assert.deepEqual(facade.json, fine.json);
      assert.equal(
        (facade.json as { totals?: { failed?: number } }).totals?.failed,
        1,
      );
    } finally {
      prototype.checkin = original;
    }
  });
});

async function callFacadeWithoutClientResolution(
  args: Record<string, unknown>,
  writeSafetyPolicy: WriteSafetyPolicy = {
    ...WRITE_SOURCE_TEST_POLICY,
    allowActivation: true,
  },
): Promise<{
  result: { json: unknown; raw: { isError?: boolean; content: unknown } };
  clientFactoryCalls: number;
}> {
  let clientFactoryCalls = 0;
  const server = createMcpServer({
    toolSurface: 'facade',
    writeSafetyPolicy,
    clientFactory: () => {
      clientFactoryCalls++;
      throw new Error('client resolution must not happen');
    },
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const offlineClient = new Client({
    name: 'write-validation-test',
    version: '1',
  });
  await server.connect(serverTransport);
  await offlineClient.connect(clientTransport);
  try {
    const result = await callToolOn(offlineClient, 'sap_write', {
      baseUrl: 'http://offline.invalid',
      ...args,
    });
    return { result, clientFactoryCalls };
  } finally {
    await offlineClient.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}

function resultText(result: {
  json: unknown;
  raw: { isError?: boolean; content: unknown };
}): string {
  if (typeof result.json === 'string') return result.json;
  return JSON.stringify(result.json);
}

describe('sap_write validation ordering', () => {
  it('rejects an unknown action before client resolution', async () => {
    let clientFactoryCalls = 0;
    const server = createMcpServer({
      toolSurface: 'facade',
      writeSafetyPolicy: WRITE_SOURCE_TEST_POLICY,
      clientFactory: () => {
        clientFactoryCalls++;
        throw new Error('client resolution must not happen');
      },
    });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const offlineClient = new Client({
      name: 'write-unknown-action-test',
      version: '1',
    });
    await server.connect(serverTransport);
    await offlineClient.connect(clientTransport);
    try {
      const outcome = await offlineClient
        .callTool({
          name: 'sap_write',
          arguments: {
            baseUrl: 'http://offline.invalid',
            action: 'create_object_with_source',
          },
        })
        .then(
          (result) => ({ result }),
          (error: unknown) => ({ error }),
        );
      if ('error' in outcome) {
        assert.match(String(outcome.error), /invalid|enum|action/iu);
      } else {
        assert.equal(outcome.result.isError, true);
      }
      assert.equal(clientFactoryCalls, 0);
    } finally {
      await offlineClient.close().catch(() => undefined);
      await server.close().catch(() => undefined);
    }
  });

  it('rejects missing objectName before client resolution', async () => {
    for (const args of [
      { action: 'update_source', sourceCode: 'REPORT ztest.' },
      {
        action: 'edit_method',
        methodName: 'do_something',
        sourceCode: 'WRITE: / 1.',
      },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(args);
      assert.equal(result.raw.isError, true);
      assert.match(resultText(result), /objectName/u);
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects missing sourceCode before client resolution', async () => {
    for (const args of [
      { action: 'update_source', objectName: 'ZCL_EXAMPLE' },
      {
        action: 'edit_method',
        objectName: 'ZCL_EXAMPLE',
        methodName: 'do_something',
      },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(args);
      assert.equal(result.raw.isError, true);
      assert.match(resultText(result), /sourceCode/u);
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects missing or empty methodName before client resolution', async () => {
    for (const args of [
      {
        action: 'edit_method',
        objectName: 'ZCL_EXAMPLE',
        sourceCode: 'WRITE: / 1.',
      },
      {
        action: 'edit_method',
        objectName: 'ZCL_EXAMPLE',
        methodName: '',
        sourceCode: 'WRITE: / 1.',
      },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(args);
      assert.equal(result.raw.isError, true);
      assert.match(resultText(result), /methodName/u);
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects empty object names and types before client resolution', async () => {
    for (const args of [
      {
        action: 'update_source',
        objectName: '',
        sourceCode: 'REPORT ztest.',
      },
      {
        action: 'update_source',
        objectName: 'ZCL_EXAMPLE',
        objectType: '',
        sourceCode: 'REPORT ztest.',
      },
      {
        action: 'edit_method',
        objectName: '',
        methodName: 'do_something',
        sourceCode: 'WRITE: / 1.',
      },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(args);
      assert.equal(result.raw.isError, true);
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects methodName as irrelevant for update_source before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'update_source',
        objectName: 'ZCL_EXAMPLE',
        methodName: 'do_something',
        sourceCode: 'REPORT ztest.',
      });
    assert.equal(result.raw.isError, true);
    assert.match(resultText(result), /does not accept methodName/u);
    assert.equal(clientFactoryCalls, 0);
  });

  it('rejects raw objectUri input before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'update_source',
        objectName: 'ZCL_EXAMPLE',
        sourceCode: 'REPORT ztest.',
        objectUri: '/sap/bc/adt/oo/classes/zcl_example',
      });
    assert.equal(result.raw.isError, true);
    assert.equal(clientFactoryCalls, 0);
  });
});

describe('sap_write checkin validation ordering', () => {
  it('rejects missing and blank sourceDir before client resolution', async () => {
    for (const args of [
      { action: 'checkin_dry_run' },
      { action: 'checkin_apply', sourceDir: '   ' },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(args);
      assert.equal(result.raw.isError, true);
      assert.match(resultText(result), /sourceDir/u);
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects raw dryRun because the facade action encodes the phase', async () => {
    for (const [action, dryRun] of [
      ['checkin_dry_run', true],
      ['checkin_apply', false],
    ] as const) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution({
          action,
          sourceDir: '/tmp/checkin-fixture',
          dryRun,
        });
      assert.equal(result.raw.isError, true);
      assert.match(resultText(result), /dryRun/u);
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('rejects source-write-only, raw URI, and unknown fields before client resolution', async () => {
    for (const extra of [
      { objectName: 'ZCL_EXAMPLE' },
      { objectType: 'CLAS' },
      { methodName: 'run' },
      { sourceCode: 'REPORT ztest.' },
      { lintBeforeWrite: true },
      { lintPreset: 'btp' },
      { objectUri: '/sap/bc/adt/oo/classes/zcl_example' },
      { objectUris: ['/sap/bc/adt/oo/classes/zcl_example'] },
      { unexpectedField: true },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution({
          action: 'checkin_dry_run',
          sourceDir: '/tmp/checkin-fixture',
          ...extra,
        });
      assert.equal(result.raw.isError, true, JSON.stringify(extra));
      assert.equal(clientFactoryCalls, 0, JSON.stringify(extra));
    }
  });

  it('rejects invalid optional checkin fields before client resolution', async () => {
    for (const extra of [
      { objectTypes: ['CLAS', ''] },
      { objectTypes: [' CLAS '] },
      { activate: 'false' },
      { unlock: 1 },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution({
          action: 'checkin_apply',
          sourceDir: '/tmp/checkin-fixture',
          ...extra,
        });
      assert.equal(result.raw.isError, true, JSON.stringify(extra));
      assert.equal(clientFactoryCalls, 0, JSON.stringify(extra));
    }
  });
});

describe('sap_write write-safety ordering', () => {
  it('denies valid source writes in default read-only mode before client resolution', async () => {
    for (const args of [
      {
        action: 'update_source',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        sourceCode: 'REPORT ztest.',
      },
      {
        action: 'edit_method',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        methodName: 'do_something',
        sourceCode: 'WRITE: / 1.',
      },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(args, {});
      assert.equal(result.raw.isError, true);
      assert.equal(
        (result.json as { error?: { code?: string } }).error?.code,
        'WRITE_SAFETY_READ_ONLY_MODE',
      );
      assert.equal(clientFactoryCalls, 0);
    }
  });

  it('allows valid source writes to reach client resolution only with explicit write opt-in', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution(
        {
          action: 'update_source',
          objectName: 'ZCL_EXAMPLE',
          objectType: 'CLAS',
          sourceCode: 'REPORT ztest.',
        },
        WRITE_SOURCE_TEST_POLICY,
      );
    assert.equal(result.raw.isError, true);
    assert.match(resultText(result), /client resolution must not happen/u);
    assert.equal(clientFactoryCalls, 1);
  });

  it('allows facade checkin dry-run as documented read behavior in default read-only mode', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution(
        {
          action: 'checkin_dry_run',
          sourceDir: '/tmp/checkin-fixture',
          activate: true,
        },
        {},
      );
    assert.equal(result.raw.isError, true);
    assert.match(resultText(result), /client resolution must not happen/u);
    assert.doesNotMatch(resultText(result), /WRITE_SAFETY_/u);
    assert.equal(clientFactoryCalls, 1);
  });

  it('denies facade checkin apply in default read-only mode before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution(
        {
          action: 'checkin_apply',
          sourceDir: '/tmp/checkin-fixture',
        },
        {},
      );
    assert.equal(result.raw.isError, true);
    assert.equal(
      (result.json as { error?: { code?: string } }).error?.code,
      'WRITE_SAFETY_READ_ONLY_MODE',
    );
    assert.equal(clientFactoryCalls, 0);
  });

  it('preserves activation/write risk replacement for facade checkin apply', async () => {
    const activating = await callFacadeWithoutClientResolution(
      {
        action: 'checkin_apply',
        sourceDir: '/tmp/checkin-fixture',
      },
      WRITE_SOURCE_TEST_POLICY,
    );
    assert.equal(activating.result.raw.isError, true);
    assert.equal(
      (activating.result.json as { error?: { code?: string } }).error?.code,
      'WRITE_SAFETY_ACTIVATION_NOT_ENABLED',
    );
    assert.equal(activating.clientFactoryCalls, 0);

    const writeOnly = await callFacadeWithoutClientResolution(
      {
        action: 'checkin_apply',
        sourceDir: '/tmp/checkin-fixture',
        activate: false,
      },
      WRITE_SOURCE_TEST_POLICY,
    );
    assert.equal(writeOnly.result.raw.isError, true);
    assert.match(
      resultText(writeOnly.result),
      /client resolution must not happen/u,
    );
    assert.equal(writeOnly.clientFactoryCalls, 1);
  });
});
