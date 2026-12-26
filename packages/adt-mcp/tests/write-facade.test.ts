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

describe('sap_write canonical facade integration', () => {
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

  it('creates an object shell and writes initial source in one composite', async () => {
    await mockAdt.reset();
    const clientsBefore = createdAdtClients.length;
    const result = await callTool('sap_write', {
      ...connArgs(),
      action: 'create_object_with_source',
      objectName: 'ZCL_COMPOSITE',
      objectType: 'clas',
      description: 'Composite test class',
      packageName: 'ZPKG',
      transport: 'DEVK900001',
      sourceCode: 'CLASS zcl_composite DEFINITION.\nENDCLASS.\n',
    });
    assert.equal(result.raw.isError, undefined, resultText(result));
    assert.deepEqual(result.json, {
      status: 'created_with_source',
      objectName: 'ZCL_COMPOSITE',
      objectType: 'CLAS',
      create: {
        status: 'created',
        objectName: 'ZCL_COMPOSITE',
        objectType: 'CLAS',
        description: 'Composite test class',
        packageName: 'ZPKG',
      },
      write: {
        status: 'updated',
        object: 'ZCL_COMPOSITE',
        action: 'update',
      },
    });

    const requests = mockAdt.requests;
    const createIndex = requests.findIndex(
      (r) =>
        r.method === 'POST' &&
        r.url.startsWith('/sap/bc/adt/oo/classes') &&
        !r.url.includes('_action=') &&
        !r.url.includes('/source/'),
    );
    assert.ok(createIndex >= 0, 'shell creation POST must reach the server');
    const writeIndex = requests.findIndex(
      (r) => r.method === 'PUT' && r.url.includes('/source/main'),
    );
    assert.ok(writeIndex > createIndex, 'source write must follow creation');
    assert.equal(
      mockAdt.locks.get('/sap/bc/adt/oo/classes/zcl_composite'),
      undefined,
      'successful composite write must release the SAP object lock',
    );
    assert.equal(
      createdAdtClients.length - clientsBefore,
      1,
      'the composite must resolve exactly one client',
    );
  });

  it('matches fine-grained create_object payload for the nested create projection', async () => {
    await mockAdt.reset();
    const fine = await callTool('create_object', {
      ...connArgs(),
      objectName: 'ZCL_FINE',
      objectType: 'CLAS',
      description: 'Fine creation',
      packageName: 'ZPKG',
      transport: 'DEVK900001',
    });
    assert.equal(fine.raw.isError, undefined);
    assert.deepEqual(fine.json, {
      status: 'created',
      objectName: 'ZCL_FINE',
      objectType: 'CLAS',
      description: 'Fine creation',
      packageName: 'ZPKG',
    });

    const facade = await callTool('sap_write', {
      ...connArgs(),
      action: 'create_object_with_source',
      objectName: 'ZCL_FINE2',
      objectType: 'CLAS',
      description: 'Fine creation',
      packageName: 'ZPKG',
      transport: 'DEVK900001',
      sourceCode: 'CLASS zcl_fine2 DEFINITION.\nENDCLASS.\n',
    });
    assert.equal(facade.raw.isError, undefined);
    const composite = facade.json as {
      create?: Record<string, unknown>;
    };
    assert.deepEqual(composite.create, {
      ...(fine.json as Record<string, unknown>),
      objectName: 'ZCL_FINE2',
    });
  });

  it('does not attempt the source write when shell creation fails', async () => {
    // Client factory whose typed class-creation endpoint rejects before any
    // SAP write; the rest of the client is the real instrumented mock client.
    const server = createMcpServer({
      toolSurface: 'both',
      writeSafetyPolicy: WRITE_ENABLED_TEST_POLICY,
      clientFactory: (params: ConnectionParams) => {
        const adtClient = instrumentedAdtClient(params);
        const originalPost = adtClient.adt.oo.classes.post.bind(
          adtClient.adt.oo.classes,
        );
        adtClient.adt.oo.classes.post = (async (
          query: unknown,
          body: unknown,
        ) => {
          const name = (body as { abapClass?: { name?: string } }).abapClass
            ?.name;
          if (name === 'ZCL_CREATEFAIL') {
            throw new Error('SAP rejected shell creation');
          }
          return originalPost(
            query as Parameters<typeof originalPost>[0],
            body as Parameters<typeof originalPost>[1],
          );
        }) as typeof adtClient.adt.oo.classes.post;
        return adtClient;
      },
    });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const failingClient = new Client({
      name: 'create-fail-test',
      version: '1',
    });
    await failingClient.connect(clientTransport);
    try {
      sourceWriteEvents.length = 0;
      const result = await callToolOn(failingClient, 'sap_write', {
        ...connArgs(),
        action: 'create_object_with_source',
        objectName: 'ZCL_CREATEFAIL',
        objectType: 'CLAS',
        description: 'Failing creation',
        sourceCode: 'CLASS zcl_createfail DEFINITION.\nENDCLASS.\n',
      });
      assert.equal(result.raw.isError, true);
      assert.match(resultText(result), /object creation/u);
      assert.match(resultText(result), /no source write was attempted/u);
      assert.match(resultText(result), /SAP rejected shell creation/u);
      assert.deepEqual(
        sourceWriteEvents,
        [],
        'creation failure must not attempt locking, reading, or writing',
      );
    } finally {
      await failingClient.close().catch(() => undefined);
      await server.close().catch(() => undefined);
    }
  });

  it('reports the partial shell-created outcome when the write fails after creation', async () => {
    await mockAdt.reset();
    // DDLS creation is mock-backed, but DDLS has no type-based URI mapping,
    // so the source write falls back to quickSearch, which cannot see the
    // newly created shell in the mock fixture. The result is a truthful
    // write failure after successful shell creation — exactly the partial
    // outcome contract. This is mock-only evidence, not a live-DDLS claim.
    const result = await callTool('sap_write', {
      ...connArgs(),
      action: 'create_object_with_source',
      objectName: 'ZDDLS_PARTIAL',
      objectType: 'DDLS',
      description: 'Partial outcome ddl',
      sourceCode:
        'define view entity zddls_partial as select from zdemo { key1 }',
    });
    assert.equal(result.raw.isError, true);
    const parsed = result.json as {
      status?: string;
      objectName?: string;
      objectType?: string;
      create?: { status?: string; objectName?: string };
      writeError?: string;
      partialOutcome?: string;
    };
    assert.equal(parsed.status, 'shell_created_write_failed');
    assert.equal(parsed.create?.status, 'created');
    assert.equal(parsed.create?.objectName, 'ZDDLS_PARTIAL');
    assert.match(String(parsed.writeError), /not found/u);
    assert.match(String(parsed.partialOutcome), /shell may already exist/u);
    assert.match(String(parsed.partialOutcome), /never rolls back or deletes/u);
    const ddlCreate = mockAdt.requests.find(
      (r) =>
        r.method === 'POST' &&
        r.url.split('?')[0] === '/sap/bc/adt/ddic/ddl/sources',
    );
    assert.ok(ddlCreate, 'expected a DDLS creation POST');
    assert.match(ddlCreate.body, /<ddl:ddlSource/u);
    assert.match(ddlCreate.body, /adtcore:name="ZDDLS_PARTIAL"/u);
    assert.equal(
      mockAdt.requests.some(
        (r) => r.method === 'DELETE' && r.url.includes('zddls_partial'),
      ),
      false,
      'the composite must not roll back or delete the created shell',
    );
    assert.equal(
      mockAdt.requests.some((r) => r.url.includes('/sap/bc/adt/activation')),
      false,
      'the composite must not activate even on the failure path',
    );
  });

  it('threads lintBeforeWrite/lintPreset through the exact shared write gate', async () => {
    await mockAdt.reset();
    // The shared lint gate (inherited verbatim by fine-grained update_source,
    // facade update_source, and this composite) resolves a real abaplint
    // object-artifact filename from object type/URI, so blocking parser,
    // cloud, and strict-sql diagnostics fire. Clean source must pass through
    // unchanged on every surface.
    const result = await callTool('sap_write', {
      ...connArgs(),
      action: 'create_object_with_source',
      objectName: 'ZCL_LINTPASS',
      objectType: 'CLAS',
      description: 'Lint passthrough class',
      lintBeforeWrite: true,
      lintPreset: 'btp',
      sourceCode: 'CLASS zcl_lintpass DEFINITION.\nENDCLASS.\n',
    });
    assert.equal(result.raw.isError, undefined, resultText(result));
    const parsed = result.json as {
      status?: string;
      write?: { status?: string; action?: string };
    };
    assert.equal(parsed.status, 'created_with_source');
    assert.deepEqual(parsed.write, {
      status: 'updated',
      object: 'ZCL_LINTPASS',
      action: 'update',
    });
    // Same input shape on the facade update_source action must behave
    // identically, proving one shared gate implementation.
    const update = await callTool('sap_write', {
      ...connArgs(),
      action: 'update_source',
      objectName: 'ZCL_LINTPASS',
      objectType: 'CLAS',
      lintBeforeWrite: true,
      lintPreset: 'btp',
      sourceCode: 'CLASS zcl_lintpass DEFINITION.\nENDCLASS.\n',
    });
    assert.equal(update.raw.isError, undefined, resultText(update));
  });

  it('blocks parser-error source through the shared lint gate on all write surfaces', async () => {
    // Regression coverage for the pre-fix defect: the gate used to lint with
    // `<objectName>.abap`, which abaplint artifact resolution never parses, so
    // blocking parser_error diagnostics could not fire. The broken source
    // below yields a parser_error as soon as a real object artifact filename
    // is used.
    const brokenSource =
      'CLASS zcl_lintpass DEFINITION.\nENDCLASS.\n@@@garbage###\n';
    const lintArgs = {
      objectName: 'ZCL_LINTPASS',
      objectType: 'CLAS',
      lintBeforeWrite: true,
      lintPreset: 'btp',
      sourceCode: brokenSource,
    } as const;

    const assertBlocked = (
      result: { json: unknown; raw: { isError?: boolean; content: unknown } },
      surface: string,
    ) => {
      assert.equal(
        result.raw.isError,
        true,
        `${surface} must fail with a lint-blocked error, got: ${resultText(result)}`,
      );
      const text = resultText(result);
      assert.match(text, /blocked_by_lint/, `${surface} must be lint-blocked`);
      assert.match(
        text,
        /parser_error/,
        `${surface} must report the parser_error diagnostic`,
      );
    };

    // Fine-grained update_source surface.
    await mockAdt.reset();
    sourceWriteEvents.length = 0;
    const fine = await callTool('update_source', {
      ...connArgs(),
      ...lintArgs,
    });
    assertBlocked(fine, 'fine-grained update_source');
    assert.equal(
      sourceWriteEvents.includes('write'),
      false,
      'lint-blocked fine-grained write must not PUT source',
    );

    // Canonical facade sap_write.update_source surface.
    await mockAdt.reset();
    sourceWriteEvents.length = 0;
    const facade = await callTool('sap_write', {
      ...connArgs(),
      action: 'update_source',
      ...lintArgs,
    });
    assertBlocked(facade, 'facade sap_write.update_source');
    assert.equal(
      sourceWriteEvents.includes('write'),
      false,
      'lint-blocked facade write must not PUT source',
    );

    // Composite create_object_with_source shares the exact same gate.
    await mockAdt.reset();
    sourceWriteEvents.length = 0;
    const composite = await callTool('sap_write', {
      ...connArgs(),
      action: 'create_object_with_source',
      description: 'Lint blocked class',
      ...lintArgs,
    });
    assertBlocked(composite, 'composite create_object_with_source');
    assert.equal(
      sourceWriteEvents.includes('write'),
      false,
      'lint-blocked composite write must not PUT source',
    );
  });

  it('creates BDEF and SRVD shells with initial source through type-based URI resolution', async () => {
    for (const objectType of ['BDEF', 'SRVD'] as const) {
      await mockAdt.reset();
      const objectName =
        objectType === 'BDEF' ? 'ZBDEF_COMPOSITE' : 'ZSRVD_COMPOSITE';
      const sourceCode =
        objectType === 'BDEF'
          ? 'managed implementation in class zbp_mock_bdef unique;\n' +
            'strict ( 2 );\n\n' +
            'define behavior for ZI_MOCK_ROOT alias Root\n' +
            '{\n  create;\n  update;\n  delete;\n}'
          : 'define service ZSRVD_COMPOSITE { expose ZI_MOCK_ROOT; }';
      const result = await callTool('sap_write', {
        ...connArgs(),
        action: 'create_object_with_source',
        objectName,
        objectType,
        description: `${objectType} composite`,
        packageName: '$TMP',
        lintBeforeWrite: true,
        sourceCode,
      });
      assert.equal(result.raw.isError, undefined, resultText(result));
      const parsed = result.json as {
        status?: string;
        objectType?: string;
        write?: { status?: string; object?: string; action?: string };
      };
      assert.equal(parsed.status, 'created_with_source');
      assert.equal(parsed.objectType, objectType);
      assert.deepEqual(parsed.write, {
        status: 'updated',
        object: objectName,
        action: 'update',
      });
      assert.equal(
        mockAdt.requests.some((r) => r.url.includes('/sap/bc/adt/activation')),
        false,
        `${objectType} composite must not activate`,
      );
    }
  });

  it('clones a CLAS through source read, creation, deterministic URI, and lock/PUT/unlock ordering', async () => {
    await mockAdt.reset();
    sourceWriteEvents.length = 0;
    sourcePutBodies.length = 0;
    const clientsBefore = createdAdtClients.length;

    const result = await callTool('sap_write', {
      ...connArgs(),
      action: 'clone_object',
      sourceObjectName: 'zcl_example',
      sourceObjectType: 'clas/oc',
      targetObjectName: 'zcl_example_copy',
      targetDescription: 'Copy of ZCL_EXAMPLE',
      targetPackage: 'ZPKG',
      transport: 'DEVK900001',
    });

    assert.equal(result.raw.isError, undefined, resultText(result));
    assert.deepEqual(result.json, {
      status: 'cloned',
      sourceObject: { name: 'ZCL_EXAMPLE', type: 'CLAS' },
      targetObject: {
        name: 'ZCL_EXAMPLE_COPY',
        type: 'CLAS',
        description: 'Copy of ZCL_EXAMPLE',
        uri: '/sap/bc/adt/oo/classes/zcl_example_copy',
      },
    });
    assert.deepEqual(sourceWriteEvents, ['lock', 'write', 'unlock']);
    assert.equal(sourcePutBodies.length, 1);
    assert.ok(
      sourcePutBodies[0]?.includes(
        'CLASS zcl_example DEFINITION PUBLIC FINAL CREATE PUBLIC.',
      ),
    );

    const requests = mockAdt.requests;
    const sourceReadIndex = requests.findIndex(
      (r) =>
        r.method === 'GET' &&
        r.url.startsWith('/sap/bc/adt/oo/classes/zcl_example/source/main'),
    );
    const createIndex = requests.findIndex(
      (r) =>
        r.method === 'POST' && r.url.split('?')[0] === '/sap/bc/adt/oo/classes',
    );
    const lockIndex = requests.findIndex(
      (r) =>
        r.method === 'POST' &&
        r.url.startsWith('/sap/bc/adt/oo/classes/zcl_example_copy?') &&
        r.url.includes('_action=LOCK'),
    );
    const putIndex = requests.findIndex(
      (r) =>
        r.method === 'PUT' &&
        r.url.startsWith(
          '/sap/bc/adt/oo/classes/zcl_example_copy/source/main?',
        ),
    );
    const unlockIndex = requests.findIndex(
      (r) =>
        r.method === 'POST' &&
        r.url.startsWith('/sap/bc/adt/oo/classes/zcl_example_copy?') &&
        r.url.includes('_action=UNLOCK'),
    );
    for (const index of [
      sourceReadIndex,
      createIndex,
      lockIndex,
      putIndex,
      unlockIndex,
    ]) {
      assert.ok(index >= 0, 'missing expected clone request');
    }
    assert.ok(sourceReadIndex < createIndex, 'source read precedes creation');
    assert.ok(createIndex < lockIndex, 'creation precedes lock');
    assert.ok(lockIndex < putIndex, 'lock precedes PUT');
    assert.ok(putIndex < unlockIndex, 'PUT precedes unlock');

    const createRequest = requests[createIndex];
    assert.match(createRequest.url, /corrNr=DEVK900001/u);
    assert.match(createRequest.body, /adtcore:name="ZCL_EXAMPLE_COPY"/u);
    const putRequest = requests[putIndex];
    assert.match(putRequest.url, /lockHandle=/u);
    assert.match(putRequest.url, /corrNr=DEVK900001/u);
    assert.equal(
      mockAdt.locks.get('/sap/bc/adt/oo/classes/zcl_example_copy'),
      undefined,
      'successful facade clone must release the SAP object lock',
    );
    assert.equal(
      requests.some((r) => r.url.includes('/sap/bc/adt/activation')),
      false,
      'clone must not activate the target',
    );
    assert.equal(
      requests.some(
        (r) => r.method === 'DELETE' && r.url.includes('zcl_example_copy'),
      ),
      false,
      'clone must not roll back or delete the target shell',
    );
    assert.equal(
      createdAdtClients.length - clientsBefore,
      1,
      'facade clone must resolve exactly one client',
    );
  });

  it('matches fine-grained clone_object output exactly for the same input', async () => {
    const input = {
      sourceObjectName: 'zcl_example',
      sourceObjectType: 'clas/oc',
      targetObjectName: 'zcl_parity_copy',
      targetDescription: 'Copy of ZCL_EXAMPLE',
      targetPackage: 'ZPKG',
      transport: 'DEVK900001',
    };

    await mockAdt.reset();
    const fine = await callTool('clone_object', {
      ...connArgs(),
      ...input,
    });
    await mockAdt.reset();
    const facade = await callTool('sap_write', {
      ...connArgs(),
      action: 'clone_object',
      ...input,
    });

    assert.equal(fine.raw.isError, undefined, resultText(fine));
    assert.equal(facade.raw.isError, undefined, resultText(facade));
    assert.deepEqual(facade.json, fine.json);
    assert.deepEqual(facade.json, {
      status: 'cloned',
      sourceObject: { name: 'ZCL_EXAMPLE', type: 'CLAS' },
      targetObject: {
        name: 'ZCL_PARITY_COPY',
        type: 'CLAS',
        description: 'Copy of ZCL_EXAMPLE',
        uri: '/sap/bc/adt/oo/classes/zcl_parity_copy',
      },
    });
  });

  it('never activates the object in the composite', async () => {
    await mockAdt.reset();
    const result = await callTool('sap_write', {
      ...connArgs(),
      action: 'create_object_with_source',
      objectName: 'ZCL_NOACTIVATE',
      objectType: 'CLAS',
      description: 'No activation class',
      sourceCode: 'CLASS zcl_noactivate DEFINITION.\nENDCLASS.\n',
    });
    assert.equal(result.raw.isError, undefined, resultText(result));
    assert.equal(
      mockAdt.requests.some((r) => r.url.includes('/sap/bc/adt/activation')),
      false,
      'the composite must not activate the object',
    );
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

function typedUnionSchemaValue(extraKey: string): unknown {
  if (extraKey === 'activate' || extraKey === 'unlock') return true;
  if (extraKey === 'objectTypes') return ['CLAS'];
  return 'x';
}

async function assertSourceWriteKeyRejected(
  validBase: Record<string, unknown>,
  extraKey: string,
): Promise<void> {
  const { result, clientFactoryCalls } =
    await callFacadeWithoutClientResolution({
      ...validBase,
      [extraKey]: typedUnionSchemaValue(extraKey),
    });
  assert.equal(result.raw.isError, true, `expected ${extraKey} rejection`);
  if (extraKey !== 'objectUri' && extraKey !== 'objectUris') {
    assert.ok(
      resultText(result).includes(`does not accept ${extraKey}`),
      `expected ${extraKey} to be named in the rejection`,
    );
  }
  assert.equal(
    clientFactoryCalls,
    0,
    `expected no client resolution for ${extraKey}`,
  );
}

const SOURCE_WRITE_COMMON_REJECTED_KEYS = [
  // Creation-only fields.
  'description',
  'packageName',
  // Deletion/clone source and target fields.
  'sourceObjectName',
  'sourceObjectType',
  'targetObjectName',
  'targetDescription',
  'targetPackage',
  // Checkin-only fields.
  'sourceDir',
  'format',
  'rootPackage',
  'objectTypes',
  'unlock',
  'abapLanguageVersion',
  'dryRun',
  // Activation intentionally remains a separate explicit facade step.
  'activate',
  // Raw object URI escape hatches.
  'objectUri',
  'objectUris',
  // Truly unknown keys fail closed as well.
  'totallyUnknownField',
  'lint',
] as const;

describe('sap_write validation ordering', () => {
  it('rejects an unimplemented action before client resolution', async () => {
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
            action: 'rename_object',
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

  it('rejects cross-action and unknown keys for source-write actions before client resolution', async () => {
    const cases: readonly {
      validBase: Record<string, unknown>;
      rejectedKeys: readonly string[];
    }[] = [
      {
        validBase: {
          action: 'update_source',
          objectName: 'ZCL_EXAMPLE',
          sourceCode: 'REPORT ztest.',
        },
        rejectedKeys: [
          // Method-scoped edit field is a different action's input.
          'methodName',
          ...SOURCE_WRITE_COMMON_REJECTED_KEYS,
        ],
      },
      {
        validBase: {
          action: 'edit_method',
          objectName: 'ZCL_EXAMPLE',
          methodName: 'do_something',
          sourceCode: 'WRITE: / 1.',
        },
        rejectedKeys: SOURCE_WRITE_COMMON_REJECTED_KEYS,
      },
    ];

    for (const testCase of cases) {
      for (const extraKey of testCase.rejectedKeys) {
        // Values are typed to pass the union input schema so the exact
        // facade action boundary — not SDK-level union validation — is
        // what rejects the key. objectUri/objectUris are z.never() in the
        // union shape, so they are rejected even earlier; both layers are
        // pre-client-resolution fail-closed boundaries.
        await assertSourceWriteKeyRejected(testCase.validBase, extraKey);
      }
    }
  });

  it('accepts the exact action-specific input contract keys for source-write actions', async () => {
    for (const args of [
      {
        action: 'update_source',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        sourceCode: 'REPORT ztest.',
        lintBeforeWrite: false,
        lintPreset: 'btp',
        transport: 'DUMMYK900001',
      },
      {
        action: 'edit_method',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        methodName: 'do_something',
        sourceCode: 'WRITE: / 1.',
        lintBeforeWrite: false,
        lintPreset: 'onpremise',
        transport: 'DUMMYK900001',
      },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(args);
      assert.equal(
        clientFactoryCalls,
        1,
        'valid action-specific input must reach client resolution',
      );
      assert.equal(result.raw.isError, true);
      assert.match(
        resultText(result),
        /client resolution must not happen/u,
        'the injected client-resolution failure proves validation already passed',
      );
    }
  });

  it('rejects invalid create_object_with_source input before client resolution', async () => {
    for (const args of [
      // Missing required fields.
      {
        action: 'create_object_with_source',
        objectType: 'CLAS',
        description: 'd',
        sourceCode: 'x',
      },
      {
        action: 'create_object_with_source',
        objectName: 'ZCL_X',
        description: 'd',
        sourceCode: 'x',
      },
      {
        action: 'create_object_with_source',
        objectName: 'ZCL_X',
        objectType: 'CLAS',
        sourceCode: 'x',
      },
      {
        action: 'create_object_with_source',
        objectName: 'ZCL_X',
        objectType: 'CLAS',
        description: 'd',
      },
      // Blank or padded required strings.
      {
        action: 'create_object_with_source',
        objectName: '  ',
        objectType: 'CLAS',
        description: 'd',
        sourceCode: 'x',
      },
      {
        action: 'create_object_with_source',
        objectName: ' ZCL_X ',
        objectType: 'CLAS',
        description: 'd',
        sourceCode: 'x',
      },
      {
        action: 'create_object_with_source',
        objectName: 'ZCL_X',
        objectType: ' CLAS',
        description: 'd',
        sourceCode: 'x',
      },
      // Padded optional strings.
      {
        action: 'create_object_with_source',
        objectName: 'ZCL_X',
        objectType: 'CLAS',
        description: 'd',
        sourceCode: 'x',
        packageName: ' ZPKG ',
      },
      {
        action: 'create_object_with_source',
        objectName: 'ZCL_X',
        objectType: 'CLAS',
        description: 'd',
        sourceCode: 'x',
        transport: '',
      },
      // Non-source-backed creation types are outside the composite boundary.
      {
        action: 'create_object_with_source',
        objectName: 'ZCL_X',
        objectType: 'FUGR',
        description: 'd',
        sourceCode: 'x',
      },
      {
        action: 'create_object_with_source',
        objectName: 'ZCL_X',
        objectType: 'DEVC',
        description: 'd',
        sourceCode: 'x',
      },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(args);
      assert.equal(result.raw.isError, true, JSON.stringify(args));
      assert.equal(clientFactoryCalls, 0, JSON.stringify(args));
    }
  });

  it('rejects activation, method-edit, checkin, raw dryRun, URI, and unknown fields before client resolution', async () => {
    const base = {
      action: 'create_object_with_source',
      objectName: 'ZCL_X',
      objectType: 'CLAS',
      description: 'd',
      sourceCode: 'x',
    };
    for (const extra of [
      { activate: true },
      { methodName: 'run' },
      { sourceDir: '/tmp/x' },
      { format: 'abapgit' },
      { rootPackage: 'ZROOT' },
      { objectTypes: ['CLAS'] },
      { unlock: true },
      { abapLanguageVersion: '5' },
      { dryRun: true },
      { objectUri: '/sap/bc/adt/oo/classes/zcl_x' },
      { objectUris: ['/sap/bc/adt/oo/classes/zcl_x'] },
      { unexpectedField: true },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution({ ...base, ...extra });
      assert.equal(result.raw.isError, true, JSON.stringify(extra));
      assert.equal(clientFactoryCalls, 0, JSON.stringify(extra));
    }
  });

  it('rejects invalid clone_object input before client resolution', async () => {
    const valid = {
      action: 'clone_object',
      sourceObjectName: 'ZCL_SOURCE',
      sourceObjectType: 'CLAS',
      targetObjectName: 'ZCL_TARGET',
    };
    for (const args of [
      { action: 'clone_object' },
      { ...valid, sourceObjectName: '' },
      { ...valid, sourceObjectName: ' ZCL_SOURCE ' },
      { ...valid, sourceObjectType: '  ' },
      { ...valid, sourceObjectType: ' CLAS ' },
      { ...valid, targetObjectName: '' },
      { ...valid, targetObjectName: ' ZCL_TARGET ' },
      { ...valid, targetPackage: ' ZPKG ' },
      { ...valid, transport: '' },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(args);
      assert.equal(result.raw.isError, true, JSON.stringify(args));
      assert.equal(clientFactoryCalls, 0, JSON.stringify(args));
    }
  });

  it('rejects clone_object cross-action, activation, raw dryRun, raw URI, and unknown fields before client resolution', async () => {
    const base = {
      action: 'clone_object',
      sourceObjectName: 'ZCL_SOURCE',
      sourceObjectType: 'CLAS',
      targetObjectName: 'ZCL_TARGET',
    };
    for (const extra of [
      { objectName: 'ZCL_TARGET' },
      { objectType: 'CLAS' },
      { packageName: 'ZPKG' },
      { description: 'generic' },
      { sourceCode: 'CLASS x.' },
      { lintBeforeWrite: true },
      { lintPreset: 'btp' },
      { methodName: 'run' },
      { activate: true },
      { sourceDir: '/tmp/x' },
      { format: 'abapgit' },
      { rootPackage: 'ZROOT' },
      { objectTypes: ['CLAS'] },
      { unlock: true },
      { abapLanguageVersion: '5' },
      { dryRun: true },
      { releaseAll: true },
      { recursive: true },
      { objectUri: '/sap/bc/adt/oo/classes/zcl_target' },
      { objectUris: ['/sap/bc/adt/oo/classes/zcl_target'] },
      { unexpectedField: true },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution({ ...base, ...extra });
      assert.equal(result.raw.isError, true, JSON.stringify(extra));
      assert.equal(clientFactoryCalls, 0, JSON.stringify(extra));
    }
  });

  it('fails unsupported clone base types before client resolution with exact compatibility text', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution({
        action: 'clone_object',
        sourceObjectName: 'Z_SOURCE',
        sourceObjectType: 'ddls/df',
        targetObjectName: 'Z_TARGET',
      });
    assert.equal(result.raw.isError, true);
    assert.equal(
      result.json,
      "Object type 'DDLS' is not supported for cloning. Supported types: PROG, CLAS, INTF",
    );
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
        action: 'create_object_with_source',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        description: 'denied composite',
        sourceCode: 'REPORT ztest.',
      },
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
      {
        action: 'clone_object',
        sourceObjectName: 'ZCL_EXAMPLE',
        sourceObjectType: 'CLAS',
        targetObjectName: 'ZCL_EXAMPLE_COPY',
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

  it('allows facade clone to reach exactly one client resolution with explicit write opt-in', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution(
        {
          action: 'clone_object',
          sourceObjectName: 'ZCL_EXAMPLE',
          sourceObjectType: 'CLAS',
          targetObjectName: 'ZCL_EXAMPLE_COPY',
        },
        WRITE_SOURCE_TEST_POLICY,
      );
    assert.equal(result.raw.isError, true);
    assert.match(
      resultText(result),
      /Clone object failed: client resolution must not happen/u,
    );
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

describe('sap_write delete_object action', () => {
  beforeAll(async () => {
    // The outer integration describe stops its shared mock server in
    // afterAll, so this block owns a fresh mock-backed server connection.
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
    client = new Client({ name: 'write-facade-delete-test', version: '1' });
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    await client.close().catch(() => undefined);
    await mcpServer.close().catch(() => undefined);
    await mockAdt.stop();
  });

  it('deletes a class with exact output parity to fine-grained delete_object', async () => {
    await mockAdt.reset();
    const fine = await callTool('delete_object', {
      ...connArgs(),
      objectName: 'zcl_example',
      objectType: 'clas',
      transport: 'DEVK900001',
    });
    assert.equal(fine.raw.isError, undefined, resultText(fine));
    assert.deepEqual(fine.json, {
      status: 'deleted',
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
    });

    const facade = await callTool('sap_write', {
      ...connArgs(),
      action: 'delete_object',
      objectName: 'zcl_example',
      objectType: 'clas',
      transport: 'DEVK900001',
    });
    assert.equal(facade.raw.isError, undefined, resultText(facade));
    assert.deepEqual(facade.json, fine.json);
  });

  it('uses the typed lowercase class DELETE path with corrNr and exactly one client', async () => {
    await mockAdt.reset();
    const clientsBefore = createdAdtClients.length;
    const result = await callTool('sap_write', {
      ...connArgs(),
      action: 'delete_object',
      objectName: 'ZCL_TYPED',
      objectType: 'CLAS',
      transport: 'DEVK900001',
    });
    assert.equal(result.raw.isError, undefined, resultText(result));
    const deletion = mockAdt.requests.find(
      (r) =>
        r.method === 'DELETE' && r.url.startsWith('/sap/bc/adt/oo/classes/'),
    );
    assert.ok(deletion, 'typed class DELETE must reach the server');
    assert.equal(
      deletion.url,
      '/sap/bc/adt/oo/classes/zcl_typed?corrNr=DEVK900001&sap-client=100',
    );
    assert.equal(
      createdAdtClients.length - clientsBefore,
      1,
      'facade deletion must resolve exactly one client',
    );
    assert.equal(
      mockAdt.requests.some((r) => r.url.includes('/sap/bc/adt/activation')),
      false,
      'facade deletion must never activate',
    );
  });

  it('omits corrNr when no transport is given', async () => {
    await mockAdt.reset();
    const result = await callTool('sap_write', {
      ...connArgs(),
      action: 'delete_object',
      objectName: 'ZCL_NOTRANSPORT',
      objectType: 'CLAS',
    });
    assert.equal(result.raw.isError, undefined, resultText(result));
    const deletion = mockAdt.requests.find(
      (r) =>
        r.method === 'DELETE' && r.url.startsWith('/sap/bc/adt/oo/classes/'),
    );
    assert.equal(
      deletion?.url,
      '/sap/bc/adt/oo/classes/zcl_notransport?sap-client=100',
    );
  });

  it('returns the exact fallback not-found error for unresolvable types', async () => {
    for (const surface of ['fine', 'facade'] as const) {
      const result =
        surface === 'fine'
          ? await callTool('delete_object', {
              ...connArgs(),
              objectName: 'ZNO_SUCH_OBJECT',
              objectType: 'XXXX',
            })
          : await callTool('sap_write', {
              ...connArgs(),
              action: 'delete_object',
              objectName: 'ZNO_SUCH_OBJECT',
              objectType: 'XXXX',
            });
      assert.equal(result.raw.isError, true, surface);
      assert.equal(result.json, "Object 'ZNO_SUCH_OBJECT' not found", surface);
    }
  });

  it('preserves the Delete object failed prefix on SAP failure', async () => {
    const server = createMcpServer({
      toolSurface: 'both',
      writeSafetyPolicy: WRITE_ENABLED_TEST_POLICY,
      clientFactory: (params: ConnectionParams) => {
        const adtClient = instrumentedAdtClient(params);
        adtClient.adt.oo.classes.delete = (async () => {
          throw new Error('SAP rejected deletion');
        }) as typeof adtClient.adt.oo.classes.delete;
        return adtClient;
      },
    });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const failingClient = new Client({
      name: 'delete-fail-test',
      version: '1',
    });
    await failingClient.connect(clientTransport);
    try {
      for (const [tool, extra] of [
        ['delete_object', {}],
        ['sap_write', { action: 'delete_object' }],
      ] as const) {
        const result = await callToolOn(failingClient, tool, {
          ...connArgs(),
          ...extra,
          objectName: 'ZCL_FAIL',
          objectType: 'CLAS',
        });
        assert.equal(result.raw.isError, true, tool);
        assert.equal(
          result.json,
          'Delete object failed: SAP rejected deletion',
          tool,
        );
      }
    } finally {
      await failingClient.close().catch(() => undefined);
      await server.close().catch(() => undefined);
    }
  });

  it('rejects invalid delete_object input before client resolution', async () => {
    for (const args of [
      // Missing required fields.
      { action: 'delete_object', objectType: 'CLAS' },
      { action: 'delete_object', objectName: 'ZCL_X' },
      // Blank or padded required strings.
      { action: 'delete_object', objectName: '  ', objectType: 'CLAS' },
      { action: 'delete_object', objectName: ' ZCL_X ', objectType: 'CLAS' },
      { action: 'delete_object', objectName: 'ZCL_X', objectType: ' CLAS' },
      { action: 'delete_object', objectName: 'ZCL_X', objectType: '' },
      // Blank or padded optional transport.
      {
        action: 'delete_object',
        objectName: 'ZCL_X',
        objectType: 'CLAS',
        transport: '',
      },
      {
        action: 'delete_object',
        objectName: 'ZCL_X',
        objectType: 'CLAS',
        transport: ' DEVK900001 ',
      },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution(args);
      assert.equal(result.raw.isError, true, JSON.stringify(args));
      assert.equal(clientFactoryCalls, 0, JSON.stringify(args));
    }
  });

  it('rejects creation, source-write, method-edit, checkin, activation, raw dryRun, raw URI, and unknown fields before client resolution', async () => {
    const base = {
      action: 'delete_object',
      objectName: 'ZCL_X',
      objectType: 'CLAS',
    };
    for (const extra of [
      { description: 'd' },
      { packageName: 'ZPKG' },
      { methodName: 'run' },
      { sourceCode: 'x' },
      { lintBeforeWrite: true },
      { lintPreset: 'btp' },
      { activate: true },
      { sourceDir: '/tmp/x' },
      { format: 'abapgit' },
      { rootPackage: 'ZROOT' },
      { objectTypes: ['CLAS'] },
      { unlock: true },
      { abapLanguageVersion: '5' },
      { dryRun: true },
      { objectUri: '/sap/bc/adt/oo/classes/zcl_x' },
      { objectUris: ['/sap/bc/adt/oo/classes/zcl_x'] },
      { unexpectedField: true },
    ]) {
      const { result, clientFactoryCalls } =
        await callFacadeWithoutClientResolution({ ...base, ...extra });
      assert.equal(result.raw.isError, true, JSON.stringify(extra));
      assert.equal(clientFactoryCalls, 0, JSON.stringify(extra));
    }
  });

  it('denies deletion in default read-only mode before client resolution', async () => {
    const { result, clientFactoryCalls } =
      await callFacadeWithoutClientResolution(
        {
          action: 'delete_object',
          objectName: 'ZCL_X',
          objectType: 'CLAS',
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

  it('keeps the destructive-delete gate separate from general write opt-in', async () => {
    const args = {
      action: 'delete_object',
      objectName: 'ZCL_X',
      objectType: 'CLAS',
      transport: 'DEVK900001',
    };
    const writeOnly = await callFacadeWithoutClientResolution(
      args,
      WRITE_SOURCE_TEST_POLICY,
    );
    assert.equal(writeOnly.result.raw.isError, true);
    assert.equal(
      (writeOnly.result.json as { error?: { code?: string } }).error?.code,
      'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
    );
    assert.equal(writeOnly.clientFactoryCalls, 0);

    const destructiveEnabled = await callFacadeWithoutClientResolution(args, {
      ...WRITE_SOURCE_TEST_POLICY,
      allowDestructiveDelete: true,
    });
    assert.equal(destructiveEnabled.result.raw.isError, true);
    assert.match(
      resultText(destructiveEnabled.result),
      /client resolution must not happen/u,
    );
    assert.equal(destructiveEnabled.clientFactoryCalls, 1);
  });
});
