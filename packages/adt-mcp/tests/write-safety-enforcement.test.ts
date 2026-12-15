import { describe, it, beforeAll, afterAll } from 'vitest';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMockAdtServer, type MockAdtServer } from '@abapify/adt-fixtures';
import { createAdtClient } from '@abapify/adt-client';
import {
  createWriteSafetyRuntimeScope,
  currentWriteSafetyRuntimeContext,
  writeSafetyAuditEventForDecision,
  runWithWriteSafetyRuntimeScope,
  type WriteSafetyPolicy,
} from '@abapify/adt-services';
import { createMcpServer } from '../src/lib/server';
import { registerTools } from '../src/lib/tools/index';
import type { ConnectionParams, ToolContext } from '../src/lib/types';
import {
  evaluateMcpWriteSafety,
  mcpWriteSafetyInvocation,
  writeSafetyInterceptionWithRuntimeContext,
  writeSafetyInvocationsForMcpTool,
  writeSafetyServer,
} from '../src/lib/tools/write-safety';
import { destinationModeServer } from '../src/lib/tools/destination-mode';
import {
  MCP_TOOL_SCOPE_CATALOGUE,
  type McpRequestAccess,
} from '../src/lib/tools/scope-catalogue';
import { createDestinationContextRegistry } from '../src/lib/session/destination-registry';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  MCP_WRITE_SAFETY_ENV,
  writeSafetyPolicyFromEnv,
} from '../src/lib/write-safety-config';

let mockAdt: MockAdtServer;
let mockPort: number;
const mockCredential = randomBytes(16).toString('hex');

const WRITE_OPT_IN: WriteSafetyPolicy = {
  readOnly: false,
  allowWrites: true,
};

type McpWriteSafetyDecision = ReturnType<typeof evaluateMcpWriteSafety>;

function assertAllowedReadInventoryDecision(
  decision: McpWriteSafetyDecision,
  label: string,
  matchedEntryId?: string,
  matchedAction?: string,
): void {
  assert.equal(decision?.decision, 'allow', label);
  assert.equal(decision?.reasonCode, 'WRITE_SAFETY_ALLOWED_READ', label);
  assert.equal(decision?.unknownOperation, false, label);
  if (matchedEntryId !== undefined) {
    assert.equal(decision?.matchedEntry?.id, matchedEntryId, label);
  }
  if (matchedAction !== undefined) {
    assert.equal(decision?.matchedBinding?.action, matchedAction, label);
  }
}

function assertDeniedUnknownDecision(
  decision: McpWriteSafetyDecision,
  label: string,
): void {
  assert.equal(decision?.decision, 'deny', label);
  assert.equal(decision?.unknownOperation, true, label);
}

function connArgs(): Record<string, string> {
  return {
    baseUrl: `http://localhost:${mockPort}`,
    username: 'DEVELOPER',
    password: mockCredential,
    client: '100',
  };
}

async function callOnce(
  policy: WriteSafetyPolicy | undefined,
  name: string,
  args: Record<string, unknown>,
  // Fine-grained write-safety inventory tests use the explicit advanced full
  // surface; facade coverage passes 'facade' or 'both' explicitly per call.
  toolSurface: 'full' | 'facade' | 'both' = 'full',
): Promise<{
  result: {
    isError?: boolean;
    content: Array<{ type: string; text: string }>;
  };
  clientFactoryCalls: number;
}> {
  let clientFactoryCalls = 0;
  const server = createMcpServer({
    ...(policy ? { writeSafetyPolicy: policy } : {}),
    toolSurface,
    clientFactory: (params: ConnectionParams) => {
      clientFactoryCalls++;
      // Use the real factory path against the mock ADT server rather than a
      // handler double; a denied call must never reach this point.
      return createMcpServerClient(params);
    },
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'write-safety-test', version: '0.0.1' });
  await client.connect(clientTransport);
  try {
    const result = (await client.callTool({
      name,
      arguments: args,
    })) as {
      isError?: boolean;
      content: Array<{ type: string; text: string }>;
    };
    return { result, clientFactoryCalls };
  } finally {
    await client.close();
    await server.close();
  }
}

async function callOnceWithDefaultClient(
  policy: WriteSafetyPolicy,
  name: string,
  args: Record<string, unknown>,
): Promise<{
  isError?: boolean;
  content: Array<{ type: string; text: string }>;
}> {
  // Write-safety inventory tests exercise fine-grained tools through the
  // explicit advanced full surface.
  const server = createMcpServer({
    writeSafetyPolicy: policy,
    toolSurface: 'full',
  });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'write-safety-test', version: '0.0.1' });
  await client.connect(clientTransport);
  try {
    return (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      content: Array<{ type: string; text: string }>;
    };
  } finally {
    await client.close();
    await server.close();
  }
}

// Kept separate so the counting factory above has no hidden network behavior.
function createMcpServerClient(params: ConnectionParams) {
  return createAdtClient({
    baseUrl: params.baseUrl,
    username: params.username ?? '',
    password: params.password ?? '',
    client: params.client,
  });
}

function directRegistrationContext(): ToolContext {
  return {
    getClient: () => {
      throw new Error('direct registration test must not create a client');
    },
  };
}

function createDirectRegistrationServer(): McpServer {
  return new McpServer(
    { name: 'direct-registration-test', version: '0.0.1' },
    { capabilities: { tools: {} } },
  );
}

function payload(result: {
  content: Array<{ type: string; text: string }>;
}): Record<string, unknown> {
  return JSON.parse(result.content[0]?.text ?? '{}') as Record<string, unknown>;
}

function denialCode(result: {
  content: Array<{ type: string; text: string }>;
}): string {
  const body = payload(result);
  const error = body.error as { code?: string } | undefined;
  assert.equal(typeof error?.code, 'string');
  return error.code;
}

describe('MCP write-safety enforcement', () => {
  beforeAll(async () => {
    mockAdt = createMockAdtServer();
    const info = await mockAdt.start();
    mockPort = info.port;
  });

  afterAll(async () => {
    await mockAdt?.stop();
  });

  it('denies a default mutating tool before the client factory or SAP handler runs', async () => {
    const savedEnv = new Map<string, string | undefined>();
    for (const name of Object.values(MCP_WRITE_SAFETY_ENV)) {
      savedEnv.set(name, process.env[name]);
      delete process.env[name];
    }
    let outcome: Awaited<ReturnType<typeof callOnce>>;
    try {
      outcome = await callOnce(undefined, 'update_source', {
        ...connArgs(),
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        sourceCode: 'CLASS zcl_example DEFINITION.\nENDCLASS.\n',
        transport: 'DEVK900001',
      });
    } finally {
      for (const [name, value] of savedEnv) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
    assert.equal(outcome.result.isError, true);
    assert.equal(outcome.clientFactoryCalls, 0);
    assert.equal(denialCode(outcome.result), 'WRITE_SAFETY_READ_ONLY_MODE');
  });

  it('validates an explicit policy during direct tool registration', () => {
    assert.throws(
      () =>
        registerTools(
          createDirectRegistrationServer(),
          directRegistrationContext(),
          { allowPackagePatterns: ['*'] },
        ),
      /Unsupported package pattern/,
    );
  });

  it('keeps direct registration on the environment fallback without an explicit policy', () => {
    const name = MCP_WRITE_SAFETY_ENV.allowObjectTypes;
    const saved = process.env[name];
    process.env[name] = 'CLAS,,INTF';
    try {
      assert.throws(
        () =>
          registerTools(
            createDirectRegistrationServer(),
            directRegistrationContext(),
          ),
        /without empty entries/,
      );
    } finally {
      if (saved === undefined) delete process.env[name];
      else process.env[name] = saved;
    }
  });

  it('keeps a normal read tool reachable with the default policy', async () => {
    const { result, clientFactoryCalls } = await callOnce(
      {},
      'discovery',
      connArgs(),
    );
    assert.notEqual(result.isError, true);
    assert.equal(clientFactoryCalls, 1);
    assert.ok(payload(result).workspaces);
  });

  it('allows a representative write only after explicit write opt-in', async () => {
    const { result, clientFactoryCalls } = await callOnce(
      WRITE_OPT_IN,
      'update_source',
      {
        ...connArgs(),
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        sourceCode: 'CLASS zcl_example DEFINITION.\nENDCLASS.\n',
      },
    );
    assert.notEqual(result.isError, true);
    assert.equal(clientFactoryCalls, 1);
    assert.equal((payload(result) as { status?: string }).status, 'updated');
  });

  it('denies sap_write.delete_object before client resolution even when writes and destructive delete are enabled', async () => {
    const outcome = await callOnce(
      {
        ...WRITE_OPT_IN,
        allowDestructiveDelete: true,
        denyActions: ['sap_write.delete_object'],
      },
      'sap_write',
      {
        ...connArgs(),
        action: 'delete_object',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        transport: 'DEVK900001',
      },
      'facade',
    );

    assert.equal(outcome.result.isError, true);
    assert.equal(outcome.clientFactoryCalls, 0);
    assert.equal(denialCode(outcome.result), 'WRITE_SAFETY_ACTION_DENIED');
    assert.ok(
      outcome.result.content[0]?.text.includes('sap_write.delete_object'),
    );
  });

  it('denies a matching sap_admin gCTS mutation through an action prefix wildcard', async () => {
    const outcome = await callOnce(
      { ...WRITE_OPT_IN, denyActions: ['sap_admin.gcts_*'] },
      'sap_admin',
      {
        ...connArgs(),
        action: 'gcts_push',
        rid: 'example-repo',
      },
      'facade',
    );

    assert.equal(outcome.result.isError, true);
    assert.equal(outcome.clientFactoryCalls, 0);
    assert.equal(denialCode(outcome.result), 'WRITE_SAFETY_ACTION_DENIED');
  });

  it('denies sap_read.source explicitly despite its read-only inventory classification', async () => {
    const outcome = await callOnce(
      { denyActions: ['sap_read.source'] },
      'sap_read',
      {
        ...connArgs(),
        action: 'source',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
      },
      'facade',
    );

    assert.equal(outcome.result.isError, true);
    assert.equal(outcome.clientFactoryCalls, 0);
    assert.equal(denialCode(outcome.result), 'WRITE_SAFETY_ACTION_DENIED');
  });

  it('denies sap_admin.connect explicitly while preserving the lifecycle carveout without the rule', () => {
    const denied = writeSafetyInterceptionWithRuntimeContext(
      'sap_admin',
      { action: 'connect', username: 'DEVELOPER' },
      { denyActions: ['sap_admin.connect'] },
    );
    assert.equal(denied?.isError, true);
    assert.equal(
      denialCode(denied ?? { content: [] }),
      'WRITE_SAFETY_ACTION_DENIED',
    );

    const allowed = writeSafetyInterceptionWithRuntimeContext(
      'sap_admin',
      { action: 'connect', username: 'DEVELOPER' },
      {},
    );
    assert.equal(allowed, undefined);
  });

  it('evaluates the SAP-returned parent correlation before dispatching the mutation', async () => {
    const inputTask = 'DEVK900002';
    const parentRequest = 'DEVK900001';
    const outcome = await callOnce(
      { ...WRITE_OPT_IN, denyTransports: [parentRequest] },
      'update_source',
      {
        ...connArgs(),
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        sourceCode: 'CLASS zcl_example DEFINITION.\nENDCLASS.\n',
        transport: inputTask,
      },
    );
    const result = outcome.result;
    assert.equal(outcome.clientFactoryCalls, 1);

    const text = result.content[0]?.text ?? '';
    assert.equal(result.isError, true);
    assert.equal(denialCode(result), 'WRITE_SAFETY_TRANSPORT_DENIED');
    assert.equal(text.includes(inputTask), false);
    assert.equal(text.includes(parentRequest), false);
    assert.equal(text.includes('ZCL_EXAMPLE'), false);
    assert.equal(text.includes(mockCredential), false);

    // The denial is raised inside the source write, so update_source cleanup
    // must still release the lock acquired for correlation discovery.
    const followUp = await callOnceWithDefaultClient(
      { ...WRITE_OPT_IN, allowTransports: [inputTask, parentRequest] },
      'update_source',
      {
        ...connArgs(),
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        sourceCode: 'CLASS zcl_example DEFINITION.\nENDCLASS.\n',
        transport: inputTask,
      },
    );
    assert.notEqual(followUp.isError, true);
    assert.equal((payload(followUp) as { status?: string }).status, 'updated');
  });

  it('uses effective parent correlation for positive transport allow scope', async () => {
    const inputTask = 'DEVK900002';
    const parentRequest = 'DEVK900001';
    const denied = await callOnceWithDefaultClient(
      { ...WRITE_OPT_IN, allowTransports: [inputTask] },
      'update_source',
      {
        ...connArgs(),
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        sourceCode: 'CLASS zcl_example DEFINITION.\nENDCLASS.\n',
        transport: inputTask,
      },
    );
    assert.equal(denied.isError, true);
    assert.equal(denialCode(denied), 'WRITE_SAFETY_TRANSPORT_NOT_ALLOWED');

    const allowed = await callOnceWithDefaultClient(
      { ...WRITE_OPT_IN, allowTransports: [inputTask, parentRequest] },
      'update_source',
      {
        ...connArgs(),
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        sourceCode: 'CLASS zcl_example DEFINITION.\nENDCLASS.\n',
        transport: inputTask,
      },
    );
    assert.notEqual(allowed.isError, true);
    assert.equal((payload(allowed) as { status?: string }).status, 'updated');
  });

  it.each([
    ['activate_object', 'WRITE_SAFETY_ACTIVATION_NOT_ENABLED'],
    ['cts_create_transport', 'WRITE_SAFETY_TRANSPORT_MUTATION_NOT_ENABLED'],
    ['delete_object', 'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED'],
  ] as const)('keeps high-risk gate for %s separate', async (tool, code) => {
    const args: Record<string, unknown> = { ...connArgs() };
    if (tool === 'activate_object' || tool === 'delete_object') {
      Object.assign(args, { objectName: 'ZCL_EXAMPLE', objectType: 'CLAS' });
    }
    if (tool === 'delete_object')
      Object.assign(args, { transport: 'DEVK900001' });
    if (tool === 'cts_create_transport')
      Object.assign(args, { description: 'test' });
    const { result, clientFactoryCalls } = await callOnce(
      WRITE_OPT_IN,
      tool,
      args,
    );
    assert.equal(result.isError, true);
    assert.equal(clientFactoryCalls, 0);
    assert.equal(denialCode(result), code);
  });

  it('does not echo secrets or invocation input values in denials', async () => {
    const objectName = 'ZCL_SECRET_CONTEXT';
    const transport = 'DEVK999999';
    const source = 'CLASS secret IMPLEMENTATION. ENDCLASS.';
    const { result } = await callOnce({}, 'update_source', {
      ...connArgs(),
      objectName,
      objectType: 'CLAS',
      transport,
      sourceCode: source,
    });
    const text = result.content[0]?.text ?? '';
    assert.equal(result.isError, true);
    assert.equal(text.includes(mockCredential), false);
    assert.equal(text.includes(objectName), false);
    assert.equal(text.includes(transport), false);
    assert.equal(text.includes(source), false);
    const body = payload(result);
    assert.equal(typeof (body.error as { message?: string }).message, 'string');
    assert.equal(
      (body.writeSafety as { operation?: string }).operation,
      'update_source',
    );
  });

  it('keeps SAP session bind/release infrastructure usable in read-only mode', () => {
    for (const operation of ['sap_connect', 'sap_disconnect']) {
      assert.equal(evaluateMcpWriteSafety(operation, {}, {}), undefined);
    }
    for (const action of ['connect', 'disconnect'] as const) {
      assert.equal(
        evaluateMcpWriteSafety('sap_admin', { action }, {}),
        undefined,
        `sap_admin/${action} uses the exact transport-control carveout`,
      );
    }

    const changeset = evaluateMcpWriteSafety('changeset_begin', {}, {});
    assert.equal(changeset?.decision, 'deny');
    assert.equal(changeset?.reasonCode, 'WRITE_SAFETY_READ_ONLY_MODE');
  });

  it('uses exact inventory bindings for every catalogued write or safe-execute tool', () => {
    const checked: string[] = [];
    for (const [name, scope] of Object.entries(MCP_TOOL_SCOPE_CATALOGUE)) {
      const operations =
        'actionClasses' in scope
          ? Object.entries(scope.actionClasses)
              .filter(([, operationClass]) => operationClass === 'write')
              .map(([action]) => action)
          : scope.operationClass === 'write' ||
              scope.operationClass === 'safe_execute'
            ? [undefined]
            : [];
      for (const action of operations) {
        const args = action ? { action } : {};
        const decision = evaluateMcpWriteSafety(name, args, {});
        checked.push(action ? `${name}/${action}` : name);
        if (name === 'sap_write' && action === 'checkin_dry_run') {
          assert.equal(decision?.decision, 'allow', `${name}/${action}`);
          assert.equal(decision?.mutationSuppressed, true);
        } else {
          assert.equal(decision?.decision, 'deny', `${name}/${action}`);
        }
        assert.equal(
          decision?.unknownOperation,
          false,
          `${name}/${action} must use an exact inventory binding`,
        );
      }
    }
    assert.ok(checked.length > 40);
  });

  it('uses exact mixed-action bindings for gcts_config', () => {
    const getDecision = evaluateMcpWriteSafety(
      'gcts_config',
      { action: 'get' },
      {},
    );
    assert.equal(getDecision?.decision, 'allow');
    assert.equal(getDecision?.reasonCode, 'WRITE_SAFETY_ALLOWED_READ');
    const setDecision = evaluateMcpWriteSafety(
      'gcts_config',
      { action: 'set' },
      {},
    );
    assert.equal(setDecision?.decision, 'deny');
    assert.equal(setDecision?.reasonCode, 'WRITE_SAFETY_READ_ONLY_MODE');
    const missingAction = evaluateMcpWriteSafety('gcts_config', {}, {});
    assert.equal(missingAction?.decision, 'deny');
    assert.equal(missingAction?.unknownOperation, true);
  });

  it('uses exact read inventory bindings for canonical read-only facade actions', () => {
    const readActions = [
      'source',
      'object',
      'object_structure',
      'package_overview',
      'system_info',
    ] as const;
    for (const action of readActions) {
      assertAllowedReadInventoryDecision(
        evaluateMcpWriteSafety('sap_read', { action }, {}),
        `sap_read/${action}`,
      );
    }

    const searchActions = ['objects', 'object_source', 'packages'] as const;
    for (const action of searchActions) {
      assertAllowedReadInventoryDecision(
        evaluateMcpWriteSafety('sap_search', { action }, {}),
        `sap_search/${action}`,
      );
    }

    const navigateActions = [
      'definition',
      'references',
      'callers',
      'callees',
      'impact',
      'type_hierarchy',
    ] as const;
    for (const action of navigateActions) {
      assertAllowedReadInventoryDecision(
        evaluateMcpWriteSafety('sap_navigate', { action }, {}),
        `sap_navigate/${action}`,
      );
    }

    const qualityActions = [
      'syntax_check',
      'lint',
      'lint_and_fix',
      'list_rules',
    ] as const;
    for (const action of qualityActions) {
      assertAllowedReadInventoryDecision(
        evaluateMcpWriteSafety('sap_quality', { action }, {}),
        `sap_quality/${action}`,
      );
    }

    const adminActions = [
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
    ] as const;
    for (const action of adminActions) {
      assertAllowedReadInventoryDecision(
        evaluateMcpWriteSafety('sap_admin', { action }, {}),
        `sap_admin/${action}`,
        'control.read.mcp_admin_facade',
        action,
      );
    }
    for (const action of ['gcts_config_get', 'gcts_config_list'] as const) {
      assertAllowedReadInventoryDecision(
        evaluateMcpWriteSafety('sap_admin', { action }, {}),
        `sap_admin/${action}`,
        'control.read.gcts_config',
        action,
      );
    }
    for (const action of [
      'gcts',
      'flp',
      'certificates',
      'operation',
      'gcts_repo_push',
      'gcts_branch_delete',
    ] as const) {
      assertDeniedUnknownDecision(
        evaluateMcpWriteSafety('sap_admin', { action }, {}),
        `sap_admin/${action}`,
      );
    }
    assertDeniedUnknownDecision(
      evaluateMcpWriteSafety('sap_admin', {}, {}),
      'sap_admin without action',
    );
  });

  it('does not project gCTS rid or key as repository policy evidence', () => {
    for (const args of [
      { action: 'gcts_get_repo', rid: 'example-repo' },
      { action: 'gcts_list_branches', rid: 'example-repo' },
      { action: 'gcts_log', rid: 'example-repo' },
      {
        action: 'gcts_config_get',
        rid: 'example-repo',
        key: 'VCS_TARGET_DIR',
      },
      { action: 'gcts_config_list', rid: 'example-repo' },
      {
        action: 'gcts_config_set',
        rid: 'example-repo',
        key: 'CLIENT_VCS_AUTH_TOKEN',
        value: 'redacted-config-value-marker',
        activate: true,
        transport: 'DEVK900001',
        objectType: 'CLAS',
        objectName: 'ZCL_WRONG',
        packageName: 'ZWRONG',
      },
      {
        action: 'gcts_config_unset',
        rid: 'example-repo',
        key: 'CLIENT_VCS_AUTH_TOKEN',
        dryRun: true,
        transportNumber: 'DEVK900001',
      },
      {
        action: 'gcts_create_branch',
        rid: 'example-repo',
        name: 'feature/policy',
        activate: true,
        transport: 'DEVK900001',
        objectType: 'CLAS',
        objectName: 'ZCL_WRONG',
        packageName: 'ZWRONG',
      },
      {
        action: 'gcts_checkout_branch',
        rid: 'example-repo',
        branch: 'feature/policy',
        currentBranch: 'main',
        dryRun: true,
        transportNumber: 'DEVK900001',
        objectName: 'ZCL_WRONG',
      },
      {
        action: 'gcts_switch_branch',
        rid: 'example-repo',
        target: 'feature/policy',
        currentBranch: 'main',
        releaseAll: true,
        transportRequest: 'DEVK900001',
        packageName: 'ZWRONG',
      },
      {
        action: 'gcts_create_repo',
        rid: 'example-repo',
        url: 'https://example.com/git/example-repo',
        vsid: '7IT',
        role: 'TARGET',
        type: 'GIT',
        startingFolder: 'src/custom',
        vcsToken: 'redacted-vcs-token-marker',
        activate: true,
        transport: 'DEVK900001',
        objectType: 'CLAS',
        objectName: 'ZCL_WRONG',
        packageName: 'ZWRONG',
      },
      {
        action: 'gcts_clone_repo',
        rid: 'example-repo',
        dryRun: true,
        transportNumber: 'DEVK900001',
        objectName: 'ZCL_WRONG',
      },
      {
        action: 'gcts_delete_repo',
        rid: 'example-repo',
        dryRun: true,
        transportNumber: 'DEVK900001',
        objectType: 'CLAS',
        objectName: 'ZCL_WRONG',
        packageName: 'ZWRONG',
      },
      {
        action: 'gcts_pull',
        rid: 'example-repo',
        recursive: true,
        transportRequest: 'DEVK900001',
        packageName: 'ZWRONG',
      },
      {
        action: 'gcts_push',
        rid: 'example-repo',
        activate: true,
        transport: 'DEVK900001',
        objectType: 'CLAS',
        objectName: 'ZCL_WRONG',
        packageName: 'ZWRONG',
      },
      {
        action: 'gcts_delete_branch',
        rid: 'example-repo',
        name: 'feature/policy',
        dryRun: true,
        transportNumber: 'DEVK900001',
        objectType: 'CLAS',
        objectName: 'ZCL_WRONG',
        packageName: 'ZWRONG',
      },
    ] as const) {
      const invocation = mcpWriteSafetyInvocation('sap_admin', args);
      assert.equal(invocation.objectType, undefined, args.action);
      assert.equal(invocation.objectName, undefined, args.action);
      assert.equal(invocation.packageName, undefined, args.action);
      assert.equal(invocation.transportRequest, undefined, args.action);
      assert.deepEqual(invocation.input, {}, args.action);
    }
  });

  it('uses exact admin certificate mutation inventory bindings', () => {
    const defaultUpload = evaluateMcpWriteSafety(
      'sap_admin',
      {
        action: 'certificates_upload',
        context: 'SSLC',
        applic: 'DFAULT',
        pem: '-----BEGIN CERTIFICATE-----',
      },
      {},
    );
    assert.equal(defaultUpload?.decision, 'deny');
    assert.equal(defaultUpload?.reasonCode, 'WRITE_SAFETY_READ_ONLY_MODE');
    assert.equal(
      defaultUpload?.matchedEntry?.id,
      'sap.strust.certificate.write',
    );
    assert.equal(defaultUpload?.matchedBinding?.action, 'certificates_upload');

    const writeEnabledUpload = evaluateMcpWriteSafety(
      'sap_admin',
      {
        action: 'certificates_upload',
        context: 'SSLC',
        applic: 'DFAULT',
        pem: '-----BEGIN CERTIFICATE-----',
      },
      WRITE_OPT_IN,
    );
    assert.equal(writeEnabledUpload?.decision, 'allow');
    assert.equal(
      writeEnabledUpload?.matchedEntry?.id,
      'sap.strust.certificate.write',
    );

    const deleteArgs = {
      action: 'certificates_delete',
      context: 'SSLC',
      applic: 'DFAULT',
      certId: '1',
    };
    const defaultDelete = evaluateMcpWriteSafety('sap_admin', deleteArgs, {});
    assert.equal(defaultDelete?.decision, 'deny');
    assert.equal(defaultDelete?.reasonCode, 'WRITE_SAFETY_READ_ONLY_MODE');
    assert.equal(
      defaultDelete?.matchedEntry?.id,
      'sap.strust.certificate.delete',
    );

    const writeOnlyDelete = evaluateMcpWriteSafety(
      'sap_admin',
      deleteArgs,
      WRITE_OPT_IN,
    );
    assert.equal(writeOnlyDelete?.decision, 'deny');
    assert.equal(
      writeOnlyDelete?.reasonCode,
      'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
    );

    const destructiveDelete = evaluateMcpWriteSafety('sap_admin', deleteArgs, {
      ...WRITE_OPT_IN,
      allowDestructiveDelete: true,
    });
    assert.equal(destructiveDelete?.decision, 'allow');
    assert.equal(
      destructiveDelete?.matchedEntry?.id,
      'sap.strust.certificate.delete',
    );
    assert.equal(
      destructiveDelete?.matchedBinding?.action,
      'certificates_delete',
    );
  });

  it('uses exact admin RFC inventory binding', () => {
    const rfcArgs = {
      action: 'rfc',
      functionModule: 'STFC_CONNECTION',
      parameters: { REQUTEXT: 'hello' },
    };
    const defaultRfc = evaluateMcpWriteSafety('sap_admin', rfcArgs, {});
    assert.equal(defaultRfc?.decision, 'deny');
    assert.equal(defaultRfc?.reasonCode, 'WRITE_SAFETY_READ_ONLY_MODE');
    assert.equal(defaultRfc?.matchedEntry?.id, 'sap.execution.rfc_call');
    assert.equal(defaultRfc?.matchedBinding?.action, 'rfc');
    assert.equal(defaultRfc?.unknownOperation, false);

    const writeOnlyRfc = evaluateMcpWriteSafety(
      'sap_admin',
      rfcArgs,
      WRITE_OPT_IN,
    );
    assert.equal(writeOnlyRfc?.decision, 'deny');
    assert.equal(
      writeOnlyRfc?.reasonCode,
      'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
    );

    const externalRfc = evaluateMcpWriteSafety('sap_admin', rfcArgs, {
      ...WRITE_OPT_IN,
      allowExternalSideEffects: true,
    });
    assert.equal(externalRfc?.decision, 'allow');
    assert.equal(externalRfc?.matchedEntry?.id, 'sap.execution.rfc_call');
    assert.equal(externalRfc?.matchedBinding?.action, 'rfc');
  });

  it('uses exact admin gCTS config mutation inventory bindings', () => {
    for (const [action, args] of [
      [
        'gcts_config_set',
        {
          action: 'gcts_config_set',
          rid: 'example-repo',
          key: 'MY_KEY',
          value: 'my-value',
        },
      ],
      [
        'gcts_config_unset',
        {
          action: 'gcts_config_unset',
          rid: 'example-repo',
          key: 'MY_KEY',
        },
      ],
    ] as const) {
      const defaultConfig = evaluateMcpWriteSafety('sap_admin', args, {});
      assert.equal(defaultConfig?.decision, 'deny', action);
      assert.equal(
        defaultConfig?.reasonCode,
        'WRITE_SAFETY_READ_ONLY_MODE',
        action,
      );
      assert.equal(
        defaultConfig?.matchedEntry?.id,
        'sap.gcts.config.write',
        action,
      );
      assert.equal(defaultConfig?.matchedBinding?.action, action, action);
      assert.equal(defaultConfig?.unknownOperation, false, action);

      const writeEnabledConfig = evaluateMcpWriteSafety(
        'sap_admin',
        args,
        WRITE_OPT_IN,
      );
      assert.equal(writeEnabledConfig?.decision, 'allow', action);
      assert.equal(
        writeEnabledConfig?.matchedEntry?.id,
        'sap.gcts.config.write',
        action,
      );
      assert.equal(writeEnabledConfig?.matchedBinding?.action, action, action);
    }
  });

  it('uses exact admin gCTS branch mutation inventory bindings', () => {
    for (const [action, args] of [
      [
        'gcts_create_branch',
        {
          action: 'gcts_create_branch',
          rid: 'example-repo',
          name: 'feature/policy',
        },
      ],
      [
        'gcts_checkout_branch',
        {
          action: 'gcts_checkout_branch',
          rid: 'example-repo',
          branch: 'feature/policy',
          currentBranch: 'main',
        },
      ],
      [
        'gcts_switch_branch',
        {
          action: 'gcts_switch_branch',
          rid: 'example-repo',
          target: 'feature/policy',
          currentBranch: 'main',
        },
      ],
    ] as const) {
      const defaultBranch = evaluateMcpWriteSafety('sap_admin', args, {});
      assert.equal(defaultBranch?.decision, 'deny', action);
      assert.equal(
        defaultBranch?.reasonCode,
        'WRITE_SAFETY_READ_ONLY_MODE',
        action,
      );
      assert.equal(
        defaultBranch?.matchedEntry?.id,
        'sap.gcts.branch.write',
        action,
      );
      assert.equal(defaultBranch?.matchedBinding?.action, action, action);
      assert.equal(defaultBranch?.unknownOperation, false, action);

      const writeOnlyBranch = evaluateMcpWriteSafety(
        'sap_admin',
        args,
        WRITE_OPT_IN,
      );
      assert.equal(writeOnlyBranch?.decision, 'deny', action);
      assert.equal(
        writeOnlyBranch?.reasonCode,
        'WRITE_SAFETY_TRANSPORT_MUTATION_NOT_ENABLED',
        action,
      );
      assert.equal(
        writeOnlyBranch?.matchedEntry?.id,
        'sap.gcts.branch.write',
        action,
      );

      const transportEnabledBranch = evaluateMcpWriteSafety('sap_admin', args, {
        ...WRITE_OPT_IN,
        allowTransportMutation: true,
      });
      assert.equal(transportEnabledBranch?.decision, 'allow', action);
      assert.equal(
        transportEnabledBranch?.matchedEntry?.id,
        'sap.gcts.branch.write',
        action,
      );
      assert.equal(
        transportEnabledBranch?.matchedBinding?.action,
        action,
        action,
      );
      assert.equal(
        transportEnabledBranch?.matchedEntry?.riskClass,
        'transport_mutation',
        action,
      );
    }
  });

  it('uses exact admin gCTS repository mutation inventory bindings and transport-mutation gate', () => {
    for (const [action, args, id] of [
      [
        'gcts_create_repo',
        {
          action: 'gcts_create_repo',
          rid: 'example-repo',
          url: 'https://example.com/git/example-repo',
        },
        'sap.gcts.repository.create',
      ],
      [
        'gcts_clone_repo',
        { action: 'gcts_clone_repo', rid: 'example-repo' },
        'sap.gcts.repository.clone',
      ],
      [
        'gcts_pull',
        { action: 'gcts_pull', rid: 'example-repo' },
        'sap.gcts.repository.pull',
      ],
    ] as const) {
      const defaultRepositoryMutation = evaluateMcpWriteSafety(
        'sap_admin',
        args,
        {},
      );
      assert.equal(defaultRepositoryMutation?.decision, 'deny', action);
      assert.equal(
        defaultRepositoryMutation?.reasonCode,
        'WRITE_SAFETY_READ_ONLY_MODE',
        action,
      );
      assert.equal(defaultRepositoryMutation?.matchedEntry?.id, id, action);
      assert.equal(
        defaultRepositoryMutation?.matchedBinding?.action,
        action,
        action,
      );
      assert.equal(defaultRepositoryMutation?.unknownOperation, false, action);

      const writeOnlyRepositoryMutation = evaluateMcpWriteSafety(
        'sap_admin',
        args,
        WRITE_OPT_IN,
      );
      assert.equal(writeOnlyRepositoryMutation?.decision, 'deny', action);
      assert.equal(
        writeOnlyRepositoryMutation?.reasonCode,
        'WRITE_SAFETY_TRANSPORT_MUTATION_NOT_ENABLED',
        action,
      );
      assert.equal(writeOnlyRepositoryMutation?.matchedEntry?.id, id, action);

      const transportEnabledRepositoryMutation = evaluateMcpWriteSafety(
        'sap_admin',
        args,
        { ...WRITE_OPT_IN, allowTransportMutation: true },
      );
      assert.equal(
        transportEnabledRepositoryMutation?.decision,
        'allow',
        action,
      );
      assert.equal(
        transportEnabledRepositoryMutation?.matchedEntry?.id,
        id,
        action,
      );
      assert.equal(
        transportEnabledRepositoryMutation?.matchedBinding?.action,
        action,
        action,
      );
      assert.equal(
        transportEnabledRepositoryMutation?.matchedEntry?.riskClass,
        'transport_mutation',
        action,
      );
    }
  });

  it('uses exact fine and admin gCTS push/branch-delete inventory bindings and distinct granular gates', () => {
    const facadePushArgs = {
      action: 'gcts_push',
      rid: 'example-repo',
    } as const;
    const facadeDeleteBranchArgs = {
      action: 'gcts_delete_branch',
      rid: 'example-repo',
      name: 'feature/policy',
    } as const;

    for (const [operation, args, id, missingGate] of [
      [
        'sap_admin',
        facadePushArgs,
        'sap.gcts.repository.push',
        'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
      ],
      [
        'sap_admin',
        facadeDeleteBranchArgs,
        'sap.gcts.branch.delete',
        'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
      ],
      [
        'gcts_push',
        { rid: 'example-repo' },
        'sap.gcts.repository.push',
        'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
      ],
      [
        'gcts_delete_branch',
        { rid: 'example-repo', name: 'feature/policy' },
        'sap.gcts.branch.delete',
        'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
      ],
    ] as const) {
      const defaultDecision = evaluateMcpWriteSafety(operation, args, {});
      assert.equal(defaultDecision?.decision, 'deny', id);
      assert.equal(
        defaultDecision?.reasonCode,
        'WRITE_SAFETY_READ_ONLY_MODE',
        id,
      );
      assert.equal(defaultDecision?.matchedEntry?.id, id, id);
      assert.equal(defaultDecision?.unknownOperation, false, id);
      if (operation === 'sap_admin') {
        assert.equal(defaultDecision?.matchedBinding?.action, args.action, id);
      } else {
        assert.equal(defaultDecision?.matchedBinding?.operation, operation, id);
      }

      const writeOnlyDecision = evaluateMcpWriteSafety(
        operation,
        args,
        WRITE_OPT_IN,
      );
      assert.equal(writeOnlyDecision?.decision, 'deny', id);
      assert.equal(writeOnlyDecision?.reasonCode, missingGate, id);
      assert.equal(writeOnlyDecision?.matchedEntry?.id, id, id);
    }

    const pushWithDestructiveOnly = evaluateMcpWriteSafety(
      'sap_admin',
      facadePushArgs,
      { ...WRITE_OPT_IN, allowDestructiveDelete: true },
    );
    assert.equal(pushWithDestructiveOnly?.decision, 'deny');
    assert.equal(
      pushWithDestructiveOnly?.reasonCode,
      'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
      'a destructive-delete opt-in must not admit push',
    );

    const deleteBranchWithExternalOnly = evaluateMcpWriteSafety(
      'sap_admin',
      facadeDeleteBranchArgs,
      { ...WRITE_OPT_IN, allowExternalSideEffects: true },
    );
    assert.equal(deleteBranchWithExternalOnly?.decision, 'deny');
    assert.equal(
      deleteBranchWithExternalOnly?.reasonCode,
      'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
      'an external-side-effects opt-in must not admit branch delete',
    );

    const admittedPush = evaluateMcpWriteSafety('sap_admin', facadePushArgs, {
      ...WRITE_OPT_IN,
      allowExternalSideEffects: true,
    });
    assert.equal(admittedPush?.decision, 'allow');
    assert.equal(admittedPush?.matchedEntry?.id, 'sap.gcts.repository.push');
    assert.equal(
      admittedPush?.matchedEntry?.riskClass,
      'external_side_effects',
    );
    assert.equal(admittedPush?.matchedBinding?.action, 'gcts_push');

    const admittedDeleteBranch = evaluateMcpWriteSafety(
      'sap_admin',
      facadeDeleteBranchArgs,
      { ...WRITE_OPT_IN, allowDestructiveDelete: true },
    );
    assert.equal(admittedDeleteBranch?.decision, 'allow');
    assert.equal(
      admittedDeleteBranch?.matchedEntry?.id,
      'sap.gcts.branch.delete',
    );
    assert.equal(
      admittedDeleteBranch?.matchedEntry?.riskClass,
      'destructive_delete',
    );
    assert.equal(
      admittedDeleteBranch?.matchedBinding?.action,
      'gcts_delete_branch',
    );
  });

  it('uses exact admin gCTS delete/commit inventory bindings and distinct granular gates', () => {
    const deleteArgs = {
      action: 'gcts_delete_repo',
      rid: 'example-repo',
    } as const;
    const commitArgs = {
      action: 'gcts_commit',
      rid: 'example-repo',
      corrnr: 'DEVK900001',
    } as const;

    for (const [args, id, missingGate] of [
      [
        deleteArgs,
        'sap.gcts.repository.delete',
        'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
      ],
      [
        commitArgs,
        'sap.gcts.commit',
        'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
      ],
    ] as const) {
      const defaultDecision = evaluateMcpWriteSafety('sap_admin', args, {});
      assert.equal(defaultDecision?.decision, 'deny', id);
      assert.equal(
        defaultDecision?.reasonCode,
        'WRITE_SAFETY_READ_ONLY_MODE',
        id,
      );
      assert.equal(defaultDecision?.matchedEntry?.id, id, id);
      assert.equal(defaultDecision?.matchedBinding?.action, args.action, id);
      assert.equal(defaultDecision?.unknownOperation, false, id);

      const writeOnlyDecision = evaluateMcpWriteSafety(
        'sap_admin',
        args,
        WRITE_OPT_IN,
      );
      assert.equal(writeOnlyDecision?.decision, 'deny', id);
      assert.equal(writeOnlyDecision?.reasonCode, missingGate, id);
      assert.equal(writeOnlyDecision?.matchedEntry?.id, id, id);
    }

    const deleteWithExternalOnly = evaluateMcpWriteSafety(
      'sap_admin',
      deleteArgs,
      { ...WRITE_OPT_IN, allowExternalSideEffects: true },
    );
    assert.equal(deleteWithExternalOnly?.decision, 'deny');
    assert.equal(
      deleteWithExternalOnly?.reasonCode,
      'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
      'an external-side-effects opt-in must not admit repository delete',
    );

    const commitWithDestructiveOnly = evaluateMcpWriteSafety(
      'sap_admin',
      commitArgs,
      { ...WRITE_OPT_IN, allowDestructiveDelete: true },
    );
    assert.equal(commitWithDestructiveOnly?.decision, 'deny');
    assert.equal(
      commitWithDestructiveOnly?.reasonCode,
      'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
      'a destructive-delete opt-in must not admit commit',
    );

    const admittedDelete = evaluateMcpWriteSafety('sap_admin', deleteArgs, {
      ...WRITE_OPT_IN,
      allowDestructiveDelete: true,
    });
    assert.equal(admittedDelete?.decision, 'allow');
    assert.equal(
      admittedDelete?.matchedEntry?.id,
      'sap.gcts.repository.delete',
    );
    assert.equal(admittedDelete?.matchedEntry?.riskClass, 'destructive_delete');
    assert.equal(admittedDelete?.matchedBinding?.action, 'gcts_delete_repo');

    const admittedCommit = evaluateMcpWriteSafety('sap_admin', commitArgs, {
      ...WRITE_OPT_IN,
      allowExternalSideEffects: true,
    });
    assert.equal(admittedCommit?.decision, 'allow');
    assert.equal(admittedCommit?.matchedEntry?.id, 'sap.gcts.commit');
    assert.equal(
      admittedCommit?.matchedEntry?.riskClass,
      'external_side_effects',
    );
    assert.equal(admittedCommit?.matchedBinding?.action, 'gcts_commit');
  });

  it('uses exact quality external execution facade inventory bindings', () => {
    const defaultFacadeAunit = evaluateMcpWriteSafety(
      'sap_quality',
      {
        action: 'unit_tests',
        objectType: 'CLAS',
        objectName: 'ZCL_EXAMPLE',
      },
      {},
    );
    assert.equal(defaultFacadeAunit?.decision, 'deny');
    assert.equal(
      defaultFacadeAunit?.matchedEntry?.id,
      'sap.execution.unit_tests',
    );
    assert.equal(defaultFacadeAunit?.matchedBinding?.action, 'unit_tests');

    const writeOnlyFacadeAunit = evaluateMcpWriteSafety(
      'sap_quality',
      {
        action: 'unit_tests',
        objectType: 'CLAS',
        objectName: 'ZCL_EXAMPLE',
      },
      WRITE_OPT_IN,
    );
    assert.equal(writeOnlyFacadeAunit?.decision, 'deny');
    assert.equal(
      writeOnlyFacadeAunit?.reasonCode,
      'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
    );

    const defaultFacadeAtc = evaluateMcpWriteSafety(
      'sap_quality',
      {
        action: 'atc_run',
        scope: {
          kind: 'objects',
          objects: [{ objectType: 'CLAS', objectName: 'ZCL_EXAMPLE' }],
        },
      },
      {},
    );
    assert.equal(defaultFacadeAtc?.decision, 'deny');
    assert.equal(defaultFacadeAtc?.matchedEntry?.id, 'sap.execution.atc_run');
    assert.equal(defaultFacadeAtc?.matchedBinding?.action, 'atc_run');

    const writeOnlyFacadeAtc = evaluateMcpWriteSafety(
      'sap_quality',
      {
        action: 'atc_run',
        scope: {
          kind: 'objects',
          objects: [{ objectType: 'CLAS', objectName: 'ZCL_EXAMPLE' }],
        },
      },
      WRITE_OPT_IN,
    );
    assert.equal(writeOnlyFacadeAtc?.decision, 'deny');
    assert.equal(
      writeOnlyFacadeAtc?.reasonCode,
      'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
    );

    const strictKnownQualityAtc = evaluateMcpWriteSafety(
      'sap_quality',
      {
        action: 'atc_run',
        scope: {
          kind: 'objects',
          objects: [{ objectType: 'CLAS', objectName: 'ZCL_EXAMPLE' }],
        },
      },
      { unknownOperations: 'deny' },
    );
    assert.equal(strictKnownQualityAtc?.decision, 'deny');
    assert.equal(strictKnownQualityAtc?.unknownOperation, false);
    assert.equal(
      strictKnownQualityAtc?.matchedEntry?.id,
      'sap.execution.atc_run',
    );

    const missingNavigateAction = evaluateMcpWriteSafety(
      'sap_navigate',
      {},
      {},
    );
    assertDeniedUnknownDecision(
      missingNavigateAction,
      'sap_navigate without action',
    );
  });

  it('uses exact transport facade inventory bindings', () => {
    const transportActions = [
      'inspect_current',
      'list',
      'inspect',
      'objects',
      'metadata',
    ] as const;
    for (const action of transportActions) {
      const decision = evaluateMcpWriteSafety(
        'sap_transport',
        { action, transport: 'DEVK900001' },
        {},
      );
      assert.equal(decision?.decision, 'allow', `sap_transport/${action}`);
      assert.equal(decision?.reasonCode, 'WRITE_SAFETY_ALLOWED_READ');
      assert.equal(decision?.unknownOperation, false);
      assert.equal(
        decision?.matchedEntry?.id,
        'control.read.mcp_transport_facade',
      );
      assert.equal(decision?.matchedBinding?.action, action);
    }

    const deleteBinding = evaluateMcpWriteSafety(
      'sap_transport',
      { action: 'delete', transport: 'DEVK900001' },
      {},
    );
    assert.equal(deleteBinding?.decision, 'deny');
    assert.equal(deleteBinding?.unknownOperation, false);
    assert.equal(
      deleteBinding?.matchedEntry?.id,
      'sap.transport.request.delete',
    );
    assert.equal(deleteBinding?.matchedBinding?.action, 'delete');

    const unknownTransportAction = evaluateMcpWriteSafety(
      'sap_transport',
      { action: 'manage_tasks', transport: 'DEVK900001' },
      { unknownOperations: 'deny' },
    );
    assert.equal(unknownTransportAction?.decision, 'deny');
    assert.equal(unknownTransportAction?.unknownOperation, true);

    const releaseBinding = evaluateMcpWriteSafety(
      'sap_transport',
      { action: 'release', transport: 'DEVK900001' },
      {},
    );
    assert.equal(releaseBinding?.decision, 'deny');
    assert.equal(releaseBinding?.unknownOperation, false);
    assert.equal(
      releaseBinding?.matchedEntry?.id,
      'sap.transport.request.release',
    );
    assert.equal(releaseBinding?.matchedBinding?.action, 'release');
  });

  it('evaluates create_task write gates and transport scopes', () => {
    const defaultCreateTask = evaluateMcpWriteSafety(
      'sap_transport',
      {
        action: 'create_task',
        transport: 'DEVK900001',
        owner: 'NEWOWNER',
      },
      {},
    );
    assert.equal(defaultCreateTask?.decision, 'deny');
    assert.equal(defaultCreateTask?.reasonCode, 'WRITE_SAFETY_READ_ONLY_MODE');
    assert.equal(defaultCreateTask?.unknownOperation, false);
    assert.equal(
      defaultCreateTask?.matchedEntry?.id,
      'sap.transport.task.create',
    );
    assert.equal(defaultCreateTask?.matchedBinding?.action, 'create_task');

    const writeOnlyCreateTask = evaluateMcpWriteSafety(
      'sap_transport',
      {
        action: 'create_task',
        transport: 'DEVK900001',
        owner: 'NEWOWNER',
      },
      WRITE_OPT_IN,
    );
    assert.equal(writeOnlyCreateTask?.decision, 'deny');
    assert.equal(
      writeOnlyCreateTask?.reasonCode,
      'WRITE_SAFETY_TRANSPORT_MUTATION_NOT_ENABLED',
    );

    const admittedCreateTask = evaluateMcpWriteSafety(
      'sap_transport',
      {
        action: 'create_task',
        transport: 'DEVK900001',
        owner: 'NEWOWNER',
      },
      { ...WRITE_OPT_IN, allowTransportMutation: true },
    );
    assert.equal(admittedCreateTask?.decision, 'allow');
    assert.equal(
      admittedCreateTask?.matchedEntry?.id,
      'sap.transport.task.create',
    );

    const scopedOutCreateTask = evaluateMcpWriteSafety(
      'sap_transport',
      {
        action: 'create_task',
        transport: 'DEVK900003',
        owner: 'NEWOWNER',
      },
      {
        ...WRITE_OPT_IN,
        allowTransportMutation: true,
        allowTransports: ['DEVK900001'],
      },
    );
    assert.equal(scopedOutCreateTask?.decision, 'deny');
    assert.equal(
      scopedOutCreateTask?.reasonCode,
      'WRITE_SAFETY_TRANSPORT_NOT_ALLOWED',
    );
  });

  it('evaluates create_request_with_task as a dual transport mutation', () => {
    const args = {
      action: 'create_request_with_task',
      description: 'Valid composite transport',
      owner: 'JOHN.DOE',
    };

    const defaultDecision = evaluateMcpWriteSafety('sap_transport', args, {});
    assert.equal(defaultDecision?.decision, 'deny');
    assert.equal(defaultDecision?.reasonCode, 'WRITE_SAFETY_READ_ONLY_MODE');
    assert.equal(defaultDecision?.unknownOperation, false);

    const writeOnlyDecision = evaluateMcpWriteSafety(
      'sap_transport',
      args,
      WRITE_OPT_IN,
    );
    assert.equal(writeOnlyDecision?.decision, 'deny');
    assert.equal(
      writeOnlyDecision?.reasonCode,
      'WRITE_SAFETY_TRANSPORT_MUTATION_NOT_ENABLED',
    );

    const admittedDecision = evaluateMcpWriteSafety('sap_transport', args, {
      ...WRITE_OPT_IN,
      allowTransportMutation: true,
    });
    assert.equal(admittedDecision?.decision, 'allow');
    assert.equal(admittedDecision?.unknownOperation, false);
    assert.equal(
      admittedDecision?.matchedEntry?.id,
      'sap.transport.request.create',
    );
    assert.equal(
      admittedDecision?.matchedBinding?.action,
      'create_request_with_task',
    );
  });

  it('fails positive transport scope closed for create_request_with_task without fabricated evidence', () => {
    const invocation = mcpWriteSafetyInvocation('sap_transport', {
      action: 'create_request_with_task',
      description: 'Valid composite transport',
      owner: 'JOHN.DOE',
      transport: 'DEVK900999',
      objectType: 'CLAS',
      objectName: 'ZCL_FABRICATED',
      packageName: 'ZFABRICATED',
    });
    assert.equal(invocation.transportRequest, undefined);
    assert.equal(invocation.objectType, undefined);
    assert.equal(invocation.objectName, undefined);
    assert.equal(invocation.packageName, undefined);

    const decision = evaluateMcpWriteSafety(
      'sap_transport',
      {
        action: 'create_request_with_task',
        description: 'Valid composite transport',
        owner: 'JOHN.DOE',
        transport: 'DEVK900999',
      },
      {
        ...WRITE_OPT_IN,
        allowTransportMutation: true,
        allowTransports: ['DEVK900001'],
      },
    );
    assert.equal(decision?.decision, 'deny');
    assert.equal(decision?.reasonCode, 'WRITE_SAFETY_TRANSPORT_REQUIRED');
  });

  it('denies create_request_with_task before client resolution by default and admits full mutation opt-in', async () => {
    const args = {
      ...connArgs(),
      action: 'create_request_with_task',
      description: 'Write safety composite transport',
      owner: 'JOHN.DOE',
    };
    const denied = await callOnce({}, 'sap_transport', args, 'facade');
    assert.equal(denied.result.isError, true);
    assert.equal(denied.clientFactoryCalls, 0);
    assert.equal(denialCode(denied.result), 'WRITE_SAFETY_READ_ONLY_MODE');

    const writeOnly = await callOnce(
      WRITE_OPT_IN,
      'sap_transport',
      args,
      'facade',
    );
    assert.equal(writeOnly.result.isError, true);
    assert.equal(writeOnly.clientFactoryCalls, 0);
    assert.equal(
      denialCode(writeOnly.result),
      'WRITE_SAFETY_TRANSPORT_MUTATION_NOT_ENABLED',
    );

    const admitted = await callOnce(
      {
        readOnly: false,
        allowWrites: true,
        allowTransportMutation: true,
      },
      'sap_transport',
      args,
      'facade',
    );
    assert.notEqual(admitted.result.isError, true, payload(admitted.result));
    assert.equal(admitted.clientFactoryCalls, 1);
    await mockAdt.reset();
  });

  it('evaluates release write gates and transport scopes with fine-grained release semantics', () => {
    const facadeArgs = {
      action: 'release',
      transport: 'DEVK900001',
    };
    const fineArgs = { transport: 'DEVK900001' };

    const defaultRelease = evaluateMcpWriteSafety(
      'sap_transport',
      facadeArgs,
      {},
    );
    assert.equal(defaultRelease?.decision, 'deny');
    assert.equal(defaultRelease?.reasonCode, 'WRITE_SAFETY_READ_ONLY_MODE');
    assert.equal(defaultRelease?.unknownOperation, false);
    assert.equal(
      defaultRelease?.matchedEntry?.id,
      'sap.transport.request.release',
    );
    assert.equal(defaultRelease?.matchedBinding?.action, 'release');

    const writeOnlyRelease = evaluateMcpWriteSafety(
      'sap_transport',
      facadeArgs,
      WRITE_OPT_IN,
    );
    assert.equal(writeOnlyRelease?.decision, 'deny');
    assert.equal(
      writeOnlyRelease?.reasonCode,
      'WRITE_SAFETY_TRANSPORT_MUTATION_NOT_ENABLED',
    );

    const mutationOptIn = {
      ...WRITE_OPT_IN,
      allowTransportMutation: true,
    };
    const admittedRelease = evaluateMcpWriteSafety(
      'sap_transport',
      facadeArgs,
      mutationOptIn,
    );
    assert.equal(admittedRelease?.decision, 'allow');
    assert.equal(
      admittedRelease?.matchedEntry?.id,
      'sap.transport.request.release',
    );

    const positiveOutside = evaluateMcpWriteSafety(
      'sap_transport',
      facadeArgs,
      { ...mutationOptIn, allowTransports: ['DEVK900999'] },
    );
    assert.equal(positiveOutside?.decision, 'deny');
    assert.equal(
      positiveOutside?.reasonCode,
      'WRITE_SAFETY_TRANSPORT_NOT_ALLOWED',
    );

    const positiveExact = evaluateMcpWriteSafety('sap_transport', facadeArgs, {
      ...mutationOptIn,
      allowTransports: ['DEVK900001'],
    });
    assert.equal(positiveExact?.decision, 'allow');

    const negativeExact = evaluateMcpWriteSafety('sap_transport', facadeArgs, {
      ...mutationOptIn,
      denyTransports: ['DEVK900001'],
    });
    assert.equal(negativeExact?.decision, 'deny');
    assert.equal(negativeExact?.reasonCode, 'WRITE_SAFETY_TRANSPORT_DENIED');

    for (const releaseAll of [false, true] as const) {
      for (const scope of [
        { allowTransports: ['DEVK900001'] },
        { denyTransports: ['DEVK900001'] },
      ] as const) {
        const policy = { ...mutationOptIn, ...scope };
        const facade = evaluateMcpWriteSafety(
          'sap_transport',
          { ...facadeArgs, releaseAll },
          policy,
        );
        const fine = evaluateMcpWriteSafety(
          'cts_release_transport',
          { ...fineArgs, releaseAll },
          policy,
        );
        assert.equal(facade?.decision, fine?.decision);
        assert.equal(facade?.reasonCode, fine?.reasonCode);
      }
    }

    const releaseAllPositiveExact = evaluateMcpWriteSafety(
      'sap_transport',
      { ...facadeArgs, releaseAll: true },
      { ...mutationOptIn, allowTransports: ['DEVK900001'] },
    );
    assert.equal(releaseAllPositiveExact?.decision, 'deny');
    assert.equal(
      releaseAllPositiveExact?.reasonCode,
      'WRITE_SAFETY_TRANSPORT_REQUIRED',
    );
  });

  it('preserves exact facade release transport and releaseAll input as pre-dispatch evidence', () => {
    for (const releaseAll of [false, true] as const) {
      runWithWriteSafetyRuntimeScope(createWriteSafetyRuntimeScope(), () => {
        const interception = writeSafetyInterceptionWithRuntimeContext(
          'sap_transport',
          {
            action: 'release',
            transport: 'devk900001',
            releaseAll,
          },
          {
            readOnly: false,
            allowWrites: true,
            allowTransportMutation: true,
          },
        );
        assert.equal(interception, undefined);
        const context = currentWriteSafetyRuntimeContext();
        assert.equal(context?.invocations[0]?.operation, 'sap_transport');
        assert.equal(context?.invocations[0]?.action, 'release');
        assert.equal(context?.invocations[0]?.transportRequest, 'devk900001');
        assert.deepEqual(context?.invocations[0]?.input, { releaseAll });
        assert.equal(context?.invocations[0]?.objectType, undefined);
        assert.equal(context?.invocations[0]?.objectName, undefined);
        assert.equal(context?.invocations[0]?.packageName, undefined);
      });
    }
  });

  it('denies release before client resolution by default and admits full write plus transport-mutation opt-in', async () => {
    const args = {
      ...connArgs(),
      action: 'release',
      transport: 'DEVK900001',
    };
    const denied = await callOnce({}, 'sap_transport', args, 'facade');
    assert.equal(denied.result.isError, true);
    assert.equal(denied.clientFactoryCalls, 0);
    assert.equal(denialCode(denied.result), 'WRITE_SAFETY_READ_ONLY_MODE');

    const writeOnly = await callOnce(
      WRITE_OPT_IN,
      'sap_transport',
      args,
      'facade',
    );
    assert.equal(writeOnly.result.isError, true);
    assert.equal(writeOnly.clientFactoryCalls, 0);
    assert.equal(
      denialCode(writeOnly.result),
      'WRITE_SAFETY_TRANSPORT_MUTATION_NOT_ENABLED',
    );

    const admitted = await callOnce(
      {
        readOnly: false,
        allowWrites: true,
        allowTransportMutation: true,
      },
      'sap_transport',
      args,
      'facade',
    );
    assert.notEqual(admitted.result.isError, true, payload(admitted.result));
    assert.equal(admitted.clientFactoryCalls, 1);
    assert.deepEqual(payload(admitted.result), {
      status: 'released',
      transport: 'DEVK900001',
      releaseAll: false,
      result: { success: true },
    });
    await mockAdt.reset();
  });

  it('evaluates reassign write gates and transport scopes with fine-grained reassign semantics', () => {
    const facadeArgs = {
      action: 'reassign',
      transport: 'DEVK900001',
      newOwner: 'NEWOWNER',
    };
    const fineArgs = {
      transportNumber: 'DEVK900001',
      targetUser: 'NEWOWNER',
    };

    const defaultReassign = evaluateMcpWriteSafety(
      'sap_transport',
      facadeArgs,
      {},
    );
    assert.equal(defaultReassign?.decision, 'deny');
    assert.equal(defaultReassign?.reasonCode, 'WRITE_SAFETY_READ_ONLY_MODE');
    assert.equal(defaultReassign?.unknownOperation, false);
    assert.equal(
      defaultReassign?.matchedEntry?.id,
      'sap.transport.request.reassign',
    );
    assert.equal(defaultReassign?.matchedBinding?.action, 'reassign');

    const writeOnlyReassign = evaluateMcpWriteSafety(
      'sap_transport',
      facadeArgs,
      WRITE_OPT_IN,
    );
    assert.equal(writeOnlyReassign?.decision, 'deny');
    assert.equal(
      writeOnlyReassign?.reasonCode,
      'WRITE_SAFETY_TRANSPORT_MUTATION_NOT_ENABLED',
    );

    const mutationOptIn = {
      ...WRITE_OPT_IN,
      allowTransportMutation: true,
    };
    const admittedReassign = evaluateMcpWriteSafety(
      'sap_transport',
      facadeArgs,
      mutationOptIn,
    );
    assert.equal(admittedReassign?.decision, 'allow');
    assert.equal(
      admittedReassign?.matchedEntry?.id,
      'sap.transport.request.reassign',
    );

    const positiveOutside = evaluateMcpWriteSafety(
      'sap_transport',
      facadeArgs,
      { ...mutationOptIn, allowTransports: ['DEVK900999'] },
    );
    assert.equal(positiveOutside?.decision, 'deny');
    assert.equal(
      positiveOutside?.reasonCode,
      'WRITE_SAFETY_TRANSPORT_NOT_ALLOWED',
    );

    const positiveExact = evaluateMcpWriteSafety('sap_transport', facadeArgs, {
      ...mutationOptIn,
      allowTransports: ['DEVK900001'],
    });
    assert.equal(positiveExact?.decision, 'allow');

    const negativeExact = evaluateMcpWriteSafety('sap_transport', facadeArgs, {
      ...mutationOptIn,
      denyTransports: ['DEVK900001'],
    });
    assert.equal(negativeExact?.decision, 'deny');
    assert.equal(negativeExact?.reasonCode, 'WRITE_SAFETY_TRANSPORT_DENIED');

    for (const recursive of [false, true] as const) {
      for (const scope of [
        { allowTransports: ['DEVK900001'] },
        { denyTransports: ['DEVK900001'] },
      ] as const) {
        const policy = { ...mutationOptIn, ...scope };
        const facade = evaluateMcpWriteSafety(
          'sap_transport',
          { ...facadeArgs, recursive },
          policy,
        );
        const fine = evaluateMcpWriteSafety(
          'cts_reassign_transport',
          { ...fineArgs, recursive },
          policy,
        );
        assert.equal(facade?.decision, fine?.decision);
        assert.equal(facade?.reasonCode, fine?.reasonCode);
      }
    }

    const recursivePositiveExact = evaluateMcpWriteSafety(
      'sap_transport',
      { ...facadeArgs, recursive: true },
      { ...mutationOptIn, allowTransports: ['DEVK900001'] },
    );
    assert.equal(recursivePositiveExact?.decision, 'deny');
    assert.equal(
      recursivePositiveExact?.reasonCode,
      'WRITE_SAFETY_TRANSPORT_REQUIRED',
    );
  });

  it('preserves exact facade reassign transport, newOwner, and recursive input as pre-dispatch evidence', () => {
    for (const recursive of [false, true] as const) {
      runWithWriteSafetyRuntimeScope(createWriteSafetyRuntimeScope(), () => {
        const interception = writeSafetyInterceptionWithRuntimeContext(
          'sap_transport',
          {
            action: 'reassign',
            transport: 'devk900001',
            newOwner: 'newowner',
            recursive,
          },
          {
            readOnly: false,
            allowWrites: true,
            allowTransportMutation: true,
          },
        );
        assert.equal(interception, undefined);
        const context = currentWriteSafetyRuntimeContext();
        assert.equal(context?.invocations[0]?.operation, 'sap_transport');
        assert.equal(context?.invocations[0]?.action, 'reassign');
        assert.equal(context?.invocations[0]?.transportRequest, 'devk900001');
        assert.deepEqual(context?.invocations[0]?.input, {
          recursive,
          newOwner: 'newowner',
        });
        assert.equal(context?.invocations[0]?.objectType, undefined);
        assert.equal(context?.invocations[0]?.objectName, undefined);
        assert.equal(context?.invocations[0]?.packageName, undefined);
      });
    }
  });

  it('preserves fine-grained reassign targetUser evidence in the same input form', () => {
    const invocation = mcpWriteSafetyInvocation('cts_reassign_transport', {
      transportNumber: 'DEVK900001',
      targetUser: 'NEWOWNER',
      recursive: false,
    });
    assert.equal(invocation.transportRequest, 'DEVK900001');
    assert.deepEqual(invocation.input, {
      recursive: false,
      targetUser: 'NEWOWNER',
    });
  });

  it('denies reassign before client resolution by default and admits full write plus transport-mutation opt-in', async () => {
    const args = {
      ...connArgs(),
      action: 'reassign',
      transport: 'DEVK900001',
      newOwner: 'NEWOWNER',
    };
    const denied = await callOnce({}, 'sap_transport', args, 'facade');
    assert.equal(denied.result.isError, true);
    assert.equal(denied.clientFactoryCalls, 0);
    assert.equal(denialCode(denied.result), 'WRITE_SAFETY_READ_ONLY_MODE');

    const writeOnly = await callOnce(
      WRITE_OPT_IN,
      'sap_transport',
      args,
      'facade',
    );
    assert.equal(writeOnly.result.isError, true);
    assert.equal(writeOnly.clientFactoryCalls, 0);
    assert.equal(
      denialCode(writeOnly.result),
      'WRITE_SAFETY_TRANSPORT_MUTATION_NOT_ENABLED',
    );

    const admitted = await callOnce(
      {
        readOnly: false,
        allowWrites: true,
        allowTransportMutation: true,
      },
      'sap_transport',
      args,
      'facade',
    );
    assert.notEqual(admitted.result.isError, true, payload(admitted.result));
    assert.equal(admitted.clientFactoryCalls, 1);
    assert.deepEqual(payload(admitted.result), {
      status: 'reassigned',
      transport: 'DEVK900001',
      previousOwner: 'DEVELOPER',
      newOwner: 'NEWOWNER',
      recursive: false,
    });
    await mockAdt.reset();
  });

  it('evaluates update write gates and transport scopes with fine-grained update semantics', () => {
    const facadeArgs = {
      action: 'update',
      transport: 'DEVK900001',
      description: 'Updated description',
      target: 'QAS',
      project: 'CTS_PROJECT',
    };
    const fineArgs = {
      transportNumber: 'DEVK900001',
      description: 'Updated description',
      target: 'QAS',
      project: 'CTS_PROJECT',
    };

    const defaultUpdate = evaluateMcpWriteSafety(
      'sap_transport',
      facadeArgs,
      {},
    );
    assert.equal(defaultUpdate?.decision, 'deny');
    assert.equal(defaultUpdate?.reasonCode, 'WRITE_SAFETY_READ_ONLY_MODE');
    assert.equal(defaultUpdate?.unknownOperation, false);
    assert.equal(
      defaultUpdate?.matchedEntry?.id,
      'sap.transport.request.update',
    );
    assert.equal(defaultUpdate?.matchedBinding?.action, 'update');

    const writeOnlyUpdate = evaluateMcpWriteSafety(
      'sap_transport',
      facadeArgs,
      WRITE_OPT_IN,
    );
    assert.equal(writeOnlyUpdate?.decision, 'deny');
    assert.equal(
      writeOnlyUpdate?.reasonCode,
      'WRITE_SAFETY_TRANSPORT_MUTATION_NOT_ENABLED',
    );

    const mutationOptIn = {
      ...WRITE_OPT_IN,
      allowTransportMutation: true,
    };
    const admittedUpdate = evaluateMcpWriteSafety(
      'sap_transport',
      facadeArgs,
      mutationOptIn,
    );
    assert.equal(admittedUpdate?.decision, 'allow');
    assert.equal(
      admittedUpdate?.matchedEntry?.id,
      'sap.transport.request.update',
    );

    const positiveOutside = evaluateMcpWriteSafety(
      'sap_transport',
      facadeArgs,
      { ...mutationOptIn, allowTransports: ['DEVK900999'] },
    );
    assert.equal(positiveOutside?.decision, 'deny');
    assert.equal(
      positiveOutside?.reasonCode,
      'WRITE_SAFETY_TRANSPORT_NOT_ALLOWED',
    );

    const positiveExact = evaluateMcpWriteSafety('sap_transport', facadeArgs, {
      ...mutationOptIn,
      allowTransports: ['DEVK900001'],
    });
    assert.equal(positiveExact?.decision, 'allow');

    const negativeExact = evaluateMcpWriteSafety('sap_transport', facadeArgs, {
      ...mutationOptIn,
      denyTransports: ['DEVK900001'],
    });
    assert.equal(negativeExact?.decision, 'deny');
    assert.equal(negativeExact?.reasonCode, 'WRITE_SAFETY_TRANSPORT_DENIED');

    for (const scope of [
      { allowTransports: ['DEVK900001'] },
      { denyTransports: ['DEVK900001'] },
    ] as const) {
      const policy = { ...mutationOptIn, ...scope };
      const facade = evaluateMcpWriteSafety(
        'sap_transport',
        facadeArgs,
        policy,
      );
      const fine = evaluateMcpWriteSafety(
        'cts_update_transport',
        fineArgs,
        policy,
      );
      assert.equal(facade?.decision, fine?.decision);
      assert.equal(facade?.reasonCode, fine?.reasonCode);
      assert.equal(facade?.matchedEntry?.id, fine?.matchedEntry?.id);
    }
  });

  it('preserves exact facade and fine-grained update input as pre-dispatch evidence', () => {
    runWithWriteSafetyRuntimeScope(createWriteSafetyRuntimeScope(), () => {
      const interception = writeSafetyInterceptionWithRuntimeContext(
        'sap_transport',
        {
          action: 'update',
          transport: 'devk900001',
          description: 'Updated description',
          target: 'QAS',
          project: 'CTS_PROJECT',
        },
        {
          readOnly: false,
          allowWrites: true,
          allowTransportMutation: true,
        },
      );
      assert.equal(interception, undefined);
      const context = currentWriteSafetyRuntimeContext();
      assert.equal(context?.invocations[0]?.operation, 'sap_transport');
      assert.equal(context?.invocations[0]?.action, 'update');
      assert.equal(context?.invocations[0]?.transportRequest, 'devk900001');
      assert.deepEqual(context?.invocations[0]?.input, {
        description: 'Updated description',
        target: 'QAS',
        project: 'CTS_PROJECT',
      });
      assert.equal(context?.invocations[0]?.objectType, undefined);
      assert.equal(context?.invocations[0]?.objectName, undefined);
      assert.equal(context?.invocations[0]?.packageName, undefined);
    });

    const invocation = mcpWriteSafetyInvocation('cts_update_transport', {
      transportNumber: 'DEVK900001',
      description: 'Updated description',
      target: 'QAS',
      project: 'CTS_PROJECT',
    });
    assert.equal(invocation.transportRequest, 'DEVK900001');
    assert.deepEqual(invocation.input, {
      description: 'Updated description',
      target: 'QAS',
      project: 'CTS_PROJECT',
    });
  });

  it('denies update before client resolution by default and admits full write plus transport-mutation opt-in', async () => {
    const args = {
      ...connArgs(),
      action: 'update',
      transport: 'DEVK900001',
      description: 'Updated description',
      target: 'QAS',
      project: 'CTS_PROJECT',
    };
    const denied = await callOnce({}, 'sap_transport', args, 'facade');
    assert.equal(denied.result.isError, true);
    assert.equal(denied.clientFactoryCalls, 0);
    assert.equal(denialCode(denied.result), 'WRITE_SAFETY_READ_ONLY_MODE');

    const writeOnly = await callOnce(
      WRITE_OPT_IN,
      'sap_transport',
      args,
      'facade',
    );
    assert.equal(writeOnly.result.isError, true);
    assert.equal(writeOnly.clientFactoryCalls, 0);
    assert.equal(
      denialCode(writeOnly.result),
      'WRITE_SAFETY_TRANSPORT_MUTATION_NOT_ENABLED',
    );

    const admitted = await callOnce(
      {
        readOnly: false,
        allowWrites: true,
        allowTransportMutation: true,
      },
      'sap_transport',
      args,
      'facade',
    );
    assert.notEqual(admitted.result.isError, true, payload(admitted.result));
    assert.equal(admitted.clientFactoryCalls, 1);
    assert.deepEqual(payload(admitted.result), {
      status: 'updated',
      transport: 'DEVK900001',
      description: 'Updated description',
      target: 'QAS',
      project: 'CTS_PROJECT',
    });
    await mockAdt.reset();
  });

  it('evaluates delete write gates and transport scopes with fine-grained delete semantics', () => {
    const facadeArgs = {
      action: 'delete',
      transport: 'DEVK900001',
    };
    const fineArgs = { transport: 'DEVK900001' };

    const defaultDelete = evaluateMcpWriteSafety(
      'sap_transport',
      facadeArgs,
      {},
    );
    assert.equal(defaultDelete?.decision, 'deny');
    assert.equal(defaultDelete?.reasonCode, 'WRITE_SAFETY_READ_ONLY_MODE');
    assert.equal(defaultDelete?.unknownOperation, false);
    assert.equal(
      defaultDelete?.matchedEntry?.id,
      'sap.transport.request.delete',
    );
    assert.equal(defaultDelete?.matchedBinding?.action, 'delete');

    const writeOnlyDelete = evaluateMcpWriteSafety(
      'sap_transport',
      facadeArgs,
      WRITE_OPT_IN,
    );
    assert.equal(writeOnlyDelete?.decision, 'deny');
    assert.equal(
      writeOnlyDelete?.reasonCode,
      'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
    );

    const transportOnlyDelete = evaluateMcpWriteSafety(
      'sap_transport',
      facadeArgs,
      { ...WRITE_OPT_IN, allowTransportMutation: true },
    );
    assert.equal(transportOnlyDelete?.decision, 'deny');
    assert.equal(
      transportOnlyDelete?.reasonCode,
      'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
    );

    const destructiveOnlyDelete = evaluateMcpWriteSafety(
      'sap_transport',
      facadeArgs,
      { ...WRITE_OPT_IN, allowDestructiveDelete: true },
    );
    assert.equal(destructiveOnlyDelete?.decision, 'allow');
    assert.equal(
      destructiveOnlyDelete?.matchedEntry?.id,
      'sap.transport.request.delete',
    );

    const deleteOptIn = {
      ...WRITE_OPT_IN,
      allowTransportMutation: true,
      allowDestructiveDelete: true,
    };
    const admittedDelete = evaluateMcpWriteSafety(
      'sap_transport',
      facadeArgs,
      deleteOptIn,
    );
    assert.equal(admittedDelete?.decision, 'allow');
    assert.equal(
      admittedDelete?.matchedEntry?.id,
      'sap.transport.request.delete',
    );

    const positiveOutside = evaluateMcpWriteSafety(
      'sap_transport',
      facadeArgs,
      { ...deleteOptIn, allowTransports: ['DEVK900999'] },
    );
    assert.equal(positiveOutside?.decision, 'deny');
    assert.equal(
      positiveOutside?.reasonCode,
      'WRITE_SAFETY_TRANSPORT_NOT_ALLOWED',
    );

    const positiveExact = evaluateMcpWriteSafety('sap_transport', facadeArgs, {
      ...deleteOptIn,
      allowTransports: ['DEVK900001'],
    });
    assert.equal(positiveExact?.decision, 'allow');

    const negativeExact = evaluateMcpWriteSafety('sap_transport', facadeArgs, {
      ...deleteOptIn,
      denyTransports: ['DEVK900001'],
    });
    assert.equal(negativeExact?.decision, 'deny');
    assert.equal(negativeExact?.reasonCode, 'WRITE_SAFETY_TRANSPORT_DENIED');

    for (const scope of [
      { allowTransports: ['DEVK900001'] },
      { denyTransports: ['DEVK900001'] },
    ] as const) {
      const policy = { ...deleteOptIn, ...scope };
      const facade = evaluateMcpWriteSafety(
        'sap_transport',
        facadeArgs,
        policy,
      );
      const fine = evaluateMcpWriteSafety(
        'cts_delete_transport',
        fineArgs,
        policy,
      );
      assert.equal(facade?.decision, fine?.decision);
      assert.equal(facade?.reasonCode, fine?.reasonCode);
      assert.equal(facade?.matchedEntry?.id, fine?.matchedEntry?.id);
    }
  });

  it('preserves exact facade delete transport as pre-dispatch evidence', () => {
    runWithWriteSafetyRuntimeScope(createWriteSafetyRuntimeScope(), () => {
      const interception = writeSafetyInterceptionWithRuntimeContext(
        'sap_transport',
        {
          action: 'delete',
          transport: 'devk900001',
        },
        {
          readOnly: false,
          allowWrites: true,
          allowDestructiveDelete: true,
        },
      );
      assert.equal(interception, undefined);
      const context = currentWriteSafetyRuntimeContext();
      assert.equal(context?.invocations[0]?.operation, 'sap_transport');
      assert.equal(context?.invocations[0]?.action, 'delete');
      assert.equal(context?.invocations[0]?.transportRequest, 'devk900001');
      assert.equal(context?.invocations[0]?.objectType, undefined);
      assert.equal(context?.invocations[0]?.objectName, undefined);
      assert.equal(context?.invocations[0]?.packageName, undefined);
    });

    const invocation = mcpWriteSafetyInvocation('cts_delete_transport', {
      transport: 'DEVK900001',
    });
    assert.equal(invocation.transportRequest, 'DEVK900001');
  });

  it('denies delete before client resolution by default and admits write plus destructive-delete opt-in', async () => {
    const args = {
      ...connArgs(),
      action: 'delete',
      transport: 'DEVK900001',
    };
    const denied = await callOnce({}, 'sap_transport', args, 'facade');
    assert.equal(denied.result.isError, true);
    assert.equal(denied.clientFactoryCalls, 0);
    assert.equal(denialCode(denied.result), 'WRITE_SAFETY_READ_ONLY_MODE');

    const writeOnly = await callOnce(
      WRITE_OPT_IN,
      'sap_transport',
      args,
      'facade',
    );
    assert.equal(writeOnly.result.isError, true);
    assert.equal(writeOnly.clientFactoryCalls, 0);
    assert.equal(
      denialCode(writeOnly.result),
      'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
    );

    const transportOnly = await callOnce(
      {
        readOnly: false,
        allowWrites: true,
        allowTransportMutation: true,
      },
      'sap_transport',
      args,
      'facade',
    );
    assert.equal(transportOnly.result.isError, true);
    assert.equal(transportOnly.clientFactoryCalls, 0);
    assert.equal(
      denialCode(transportOnly.result),
      'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
    );

    await mockAdt.reset();
    const admitted = await callOnce(
      {
        readOnly: false,
        allowWrites: true,
        allowDestructiveDelete: true,
      },
      'sap_transport',
      args,
      'facade',
    );
    assert.notEqual(admitted.result.isError, true, payload(admitted.result));
    assert.equal(admitted.clientFactoryCalls, 1);
    assert.deepEqual(payload(admitted.result), {
      status: 'deleted',
      transport: 'DEVK900001',
    });
    await mockAdt.reset();
  });

  it('keeps facade RFC input evidence empty without copying invocation payload detail', () => {
    const invocation = mcpWriteSafetyInvocation('sap_admin', {
      action: 'rfc',
      functionModule: 'STFC_CONNECTION',
      parameters: { REQUTEXT: 'hello' },
      activate: true,
      dryRun: true,
      releaseAll: true,
      recursive: true,
    });
    assert.equal(invocation.operation, 'sap_admin');
    assert.equal(invocation.action, 'rfc');
    assert.deepEqual(invocation.input, {});
    assert.equal(invocation.objectType, undefined);
    assert.equal(invocation.objectName, undefined);
    assert.equal(invocation.packageName, undefined);
    assert.equal(invocation.transportRequest, undefined);

    const decision = evaluateMcpWriteSafety(
      'sap_admin',
      {
        action: 'rfc',
        functionModule: 'STFC_CONNECTION',
        parameters: { REQUTEXT: 'hello' },
      },
      { ...WRITE_OPT_IN, allowExternalSideEffects: true },
    );
    assert.ok(decision);
    const auditEvent = writeSafetyAuditEventForDecision({
      invocation,
      decision,
      evaluationPoint: 'surface',
      correlationId: 'rfc-facade-test',
    });
    const serializedAudit = JSON.stringify(auditEvent);
    assert.equal(serializedAudit.includes('REQUTEXT'), false);
    assert.equal(serializedAudit.includes('parameters'), false);
    assert.equal(serializedAudit.includes('STFC_CONNECTION'), false);
  });

  it('projects certificate mutation input evidence without PEM payload', () => {
    const pem =
      '-----BEGIN CERTIFICATE-----\nMIIBIjANmock==\n-----END CERTIFICATE-----\n';
    const upload = mcpWriteSafetyInvocation('sap_admin', {
      action: 'certificates_upload',
      context: 'SSLC',
      applic: 'DFAULT',
      pem,
    });
    assert.deepEqual(upload.input, { context: 'SSLC', applic: 'DFAULT' });
    assert.equal(
      JSON.stringify(upload.input).includes('BEGIN CERTIFICATE'),
      false,
    );
    assert.equal('pem' in upload.input, false);

    const fineUpload = mcpWriteSafetyInvocation('upload_cert', {
      context: 'SSLC',
      applic: 'DFAULT',
      pem,
    });
    assert.deepEqual(fineUpload.input, { context: 'SSLC', applic: 'DFAULT' });
    assert.equal('pem' in fineUpload.input, false);

    const deleteInvocation = mcpWriteSafetyInvocation('sap_admin', {
      action: 'certificates_delete',
      context: 'SSLC',
      applic: 'DFAULT',
      certId: '1',
    });
    assert.deepEqual(deleteInvocation.input, {
      context: 'SSLC',
      applic: 'DFAULT',
      certId: '1',
    });

    const fineDelete = mcpWriteSafetyInvocation('delete_cert', {
      context: 'SSLC',
      applic: 'DFAULT',
      certId: '1',
    });
    assert.deepEqual(fineDelete.input, {
      context: 'SSLC',
      applic: 'DFAULT',
      certId: '1',
    });

    const decision = evaluateMcpWriteSafety(
      'sap_admin',
      {
        action: 'certificates_upload',
        context: 'SSLC',
        applic: 'DFAULT',
        pem,
      },
      WRITE_OPT_IN,
    );
    assert.ok(decision);
    const auditEvent = writeSafetyAuditEventForDecision({
      invocation: upload,
      decision,
      evaluationPoint: 'surface',
      correlationId: 'certificate-upload-test',
    });
    const serializedAudit = JSON.stringify(auditEvent);
    assert.equal(serializedAudit.includes('BEGIN CERTIFICATE'), false);
    assert.equal(serializedAudit.includes('"pem"'), false);
  });

  it('denies facade RFC before client resolution by default and applies the external-side-effects gate', async () => {
    const rfcArgs = {
      ...connArgs(),
      action: 'rfc',
      functionModule: 'STFC_CONNECTION',
      parameters: { REQUTEXT: 'hello' },
    };

    const readOnlyDenied = await callOnce({}, 'sap_admin', rfcArgs, 'facade');
    assert.equal(readOnlyDenied.result.isError, true);
    assert.equal(readOnlyDenied.clientFactoryCalls, 0);
    assert.equal(
      denialCode(readOnlyDenied.result),
      'WRITE_SAFETY_READ_ONLY_MODE',
    );

    const writeOnlyDenied = await callOnce(
      WRITE_OPT_IN,
      'sap_admin',
      rfcArgs,
      'facade',
    );
    assert.equal(writeOnlyDenied.result.isError, true);
    assert.equal(writeOnlyDenied.clientFactoryCalls, 0);
    assert.equal(
      denialCode(writeOnlyDenied.result),
      'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
    );

    await mockAdt.reset();
    const admitted = await callOnce(
      { ...WRITE_OPT_IN, allowExternalSideEffects: true },
      'sap_admin',
      rfcArgs,
      'facade',
    );
    assert.notEqual(admitted.result.isError, true, payload(admitted.result));
    assert.equal(admitted.clientFactoryCalls, 1);
    assert.deepEqual(payload(admitted.result), {
      ECHOTEXT: 'hello',
      RESPTEXT: 'MOCK SAP SYSTEM Sysid: MCK',
    });
    await mockAdt.reset();
  });

  it('keeps gCTS config mutation invocation and audit evidence free of rid key and sensitive values', () => {
    const sensitiveConfigValue = 'redacted-config-value-marker';
    const invocation = mcpWriteSafetyInvocation('sap_admin', {
      action: 'gcts_config_set',
      rid: 'example-repo',
      key: 'CLIENT_VCS_AUTH_TOKEN',
      value: sensitiveConfigValue,
      activate: true,
      dryRun: true,
      releaseAll: true,
      recursive: true,
      transport: 'DEVK900001',
      objectType: 'CLAS',
      objectName: 'ZCL_WRONG',
      packageName: 'ZWRONG',
    });
    assert.equal(invocation.operation, 'sap_admin');
    assert.equal(invocation.action, 'gcts_config_set');
    assert.deepEqual(invocation.input, {});
    assert.equal(invocation.objectType, undefined);
    assert.equal(invocation.objectName, undefined);
    assert.equal(invocation.packageName, undefined);
    assert.equal(invocation.transportRequest, undefined);

    const unsetInvocation = mcpWriteSafetyInvocation('sap_admin', {
      action: 'gcts_config_unset',
      rid: 'example-repo',
      key: 'CLIENT_VCS_AUTH_TOKEN',
      transportRequest: 'DEVK900001',
    });
    assert.deepEqual(unsetInvocation.input, {});
    assert.equal(unsetInvocation.objectType, undefined);
    assert.equal(unsetInvocation.objectName, undefined);
    assert.equal(unsetInvocation.packageName, undefined);
    assert.equal(unsetInvocation.transportRequest, undefined);

    const decision = evaluateMcpWriteSafety(
      'sap_admin',
      {
        action: 'gcts_config_set',
        rid: 'example-repo',
        key: 'CLIENT_VCS_AUTH_TOKEN',
        value: sensitiveConfigValue,
      },
      WRITE_OPT_IN,
    );
    assert.ok(decision);
    const auditEvent = writeSafetyAuditEventForDecision({
      invocation,
      decision,
      evaluationPoint: 'surface',
      correlationId: 'gcts-config-set-test',
    });
    const serializedAudit = JSON.stringify(auditEvent);
    for (const forbidden of [
      sensitiveConfigValue,
      'CLIENT_VCS_AUTH_TOKEN',
      'example-repo',
      '"rid"',
      '"key"',
      '"value"',
    ]) {
      assert.equal(serializedAudit.includes(forbidden), false, forbidden);
    }
  });

  it('keeps gCTS repository mutation invocation and audit evidence free of ancillary input and vcsToken', () => {
    const sensitiveVcsToken = 'redacted-vcs-token-marker';
    const invocation = mcpWriteSafetyInvocation('sap_admin', {
      action: 'gcts_create_repo',
      rid: 'example-repo',
      url: 'https://example.com/git/example-repo',
      vsid: '7IT',
      role: 'TARGET',
      type: 'GIT',
      startingFolder: 'src/custom',
      vcsToken: sensitiveVcsToken,
      activate: true,
      dryRun: true,
      releaseAll: true,
      recursive: true,
      transport: 'DEVK900001',
      objectType: 'CLAS',
      objectName: 'ZCL_WRONG',
      packageName: 'ZWRONG',
    });
    assert.equal(invocation.operation, 'sap_admin');
    assert.equal(invocation.action, 'gcts_create_repo');
    assert.deepEqual(invocation.input, {});
    assert.equal(invocation.objectType, undefined);
    assert.equal(invocation.objectName, undefined);
    assert.equal(invocation.packageName, undefined);
    assert.equal(invocation.transportRequest, undefined);

    for (const action of [
      'gcts_clone_repo',
      'gcts_pull',
      'gcts_push',
    ] as const) {
      const repositoryInvocation = mcpWriteSafetyInvocation('sap_admin', {
        action,
        rid: 'example-repo',
        activate: true,
        transportRequest: 'DEVK900001',
        objectType: 'CLAS',
        objectName: 'ZCL_WRONG',
        packageName: 'ZWRONG',
      });
      assert.deepEqual(repositoryInvocation.input, {}, action);
      assert.equal(repositoryInvocation.objectType, undefined, action);
      assert.equal(repositoryInvocation.objectName, undefined, action);
      assert.equal(repositoryInvocation.packageName, undefined, action);
      assert.equal(repositoryInvocation.transportRequest, undefined, action);
    }

    const branchDeleteInvocation = mcpWriteSafetyInvocation('sap_admin', {
      action: 'gcts_delete_branch',
      rid: 'example-repo',
      name: 'feature/policy',
      activate: true,
      transportRequest: 'DEVK900001',
      objectType: 'CLAS',
      objectName: 'ZCL_WRONG',
      packageName: 'ZWRONG',
    });
    assert.deepEqual(branchDeleteInvocation.input, {});
    assert.equal(branchDeleteInvocation.objectType, undefined);
    assert.equal(branchDeleteInvocation.objectName, undefined);
    assert.equal(branchDeleteInvocation.packageName, undefined);
    assert.equal(branchDeleteInvocation.transportRequest, undefined);

    const decision = evaluateMcpWriteSafety(
      'sap_admin',
      {
        action: 'gcts_create_repo',
        rid: 'example-repo',
        url: 'https://example.com/git/example-repo',
        vcsToken: sensitiveVcsToken,
      },
      { ...WRITE_OPT_IN, allowTransportMutation: true },
    );
    assert.ok(decision);
    const auditEvent = writeSafetyAuditEventForDecision({
      invocation,
      decision,
      evaluationPoint: 'surface',
      correlationId: 'gcts-create-repo-test',
    });
    const serializedAudit = JSON.stringify(auditEvent);
    for (const forbidden of [
      sensitiveVcsToken,
      'redacted-vcs-token-marker',
      'example-repo',
      'https://example.com/git/example-repo',
      'src/custom',
      'feature/policy',
      '"rid"',
      '"url"',
      '"vsid"',
      '"role"',
      '"type"',
      '"startingFolder"',
      '"vcsToken"',
      '"name"',
    ]) {
      assert.equal(serializedAudit.includes(forbidden), false, forbidden);
    }
  });

  it('preserves exact facade gCTS commit policy evidence and excludes metadata or invalid generic fields', () => {
    const sensitiveMessage = 'redacted-commit-message-marker';
    const sensitiveDescription = 'redacted-commit-description-marker';
    const corrnrInvocation = mcpWriteSafetyInvocation('sap_admin', {
      action: 'gcts_commit',
      rid: 'example-repo',
      corrnr: 'DEVK900001',
      devc: 'ZSHOULD_NOT_WIN',
      message: sensitiveMessage,
      description: sensitiveDescription,
      activate: true,
      dryRun: true,
      releaseAll: true,
      recursive: true,
      transport: 'DEVK900999',
      objectType: 'CLAS',
      objectName: 'ZCL_WRONG',
      packageName: 'ZWRONG',
      branch: 'feature/not-evidence',
      url: 'https://example.com/git/not-evidence',
    });
    assert.equal(corrnrInvocation.operation, 'sap_admin');
    assert.equal(corrnrInvocation.action, 'gcts_commit');
    assert.equal(corrnrInvocation.transportRequest, 'DEVK900001');
    assert.equal(
      corrnrInvocation.packageName,
      undefined,
      'corrnr commit has no package evidence even when irrelevant package-like fields are present',
    );
    assert.equal(corrnrInvocation.objectType, undefined);
    assert.equal(corrnrInvocation.objectName, undefined);
    assert.deepEqual(corrnrInvocation.input, {});

    const explicitPackageInvocation = mcpWriteSafetyInvocation('sap_admin', {
      action: 'gcts_commit',
      rid: 'example-repo',
      devc: 'zmock_pkg',
      message: sensitiveMessage,
      description: sensitiveDescription,
    });
    assert.equal(explicitPackageInvocation.packageName, 'zmock_pkg');
    assert.equal(explicitPackageInvocation.transportRequest, undefined);
    assert.deepEqual(explicitPackageInvocation.input, {});

    const fallbackPackageInvocation = mcpWriteSafetyInvocation('sap_admin', {
      action: 'gcts_commit',
      rid: 'example-repo',
      message: sensitiveMessage,
      description: sensitiveDescription,
    });
    assert.equal(fallbackPackageInvocation.packageName, 'example-repo');
    assert.equal(fallbackPackageInvocation.transportRequest, undefined);
    assert.deepEqual(fallbackPackageInvocation.input, {});

    const decision = evaluateMcpWriteSafety(
      'sap_admin',
      {
        action: 'gcts_commit',
        rid: 'example-repo',
        corrnr: 'DEVK900001',
        message: sensitiveMessage,
        description: sensitiveDescription,
      },
      { ...WRITE_OPT_IN, allowExternalSideEffects: true },
    );
    assert.ok(decision);
    const auditEvent = writeSafetyAuditEventForDecision({
      invocation: corrnrInvocation,
      decision,
      evaluationPoint: 'surface',
      correlationId: 'gcts-commit-test',
    });
    const serializedAudit = JSON.stringify(auditEvent);
    assert.equal(
      serializedAudit.includes('DEVK900001'),
      true,
      'corrnr is legitimate exact transport audit evidence',
    );
    for (const forbidden of [
      sensitiveMessage,
      sensitiveDescription,
      'example-repo',
      'ZSHOULD_NOT_WIN',
      'ZWRONG',
      'ZCL_WRONG',
      'DEVK900999',
      'feature/not-evidence',
      '"message"',
      '"description"',
      '"rid"',
      '"devc"',
      '"activate"',
      '"dryRun"',
      '"releaseAll"',
      '"recursive"',
    ]) {
      assert.equal(serializedAudit.includes(forbidden), false, forbidden);
    }
  });

  it('denies facade gCTS config mutations before client resolution by default and admits them with writes enabled', async () => {
    const setArgs = {
      ...connArgs(),
      action: 'gcts_config_set',
      rid: 'example-repo',
      key: 'MY_KEY',
      value: 'my-value',
    };
    const unsetArgs = {
      ...connArgs(),
      action: 'gcts_config_unset',
      rid: 'example-repo',
      key: 'MY_KEY',
    };

    for (const args of [setArgs, unsetArgs]) {
      const denied = await callOnce({}, 'sap_admin', args, 'facade');
      assert.equal(denied.result.isError, true);
      assert.equal(denied.clientFactoryCalls, 0);
      assert.equal(denialCode(denied.result), 'WRITE_SAFETY_READ_ONLY_MODE');
    }

    await mockAdt.reset();
    for (const args of [setArgs, unsetArgs]) {
      const admitted = await callOnce(
        WRITE_OPT_IN,
        'sap_admin',
        args,
        'facade',
      );
      assert.notEqual(admitted.result.isError, true, payload(admitted.result));
      assert.equal(admitted.clientFactoryCalls, 1);
    }
    assert.deepEqual(
      mockAdt.requests
        .filter((request) => request.url.includes('/sap/bc/cts_abapvcs/'))
        .map((request) => [
          request.method,
          request.url.replace('?sap-client=100', ''),
        ]),
      [
        ['POST', '/sap/bc/cts_abapvcs/repository/example-repo/config'],
        ['DELETE', '/sap/bc/cts_abapvcs/repository/example-repo/config/MY_KEY'],
      ],
    );
    await mockAdt.reset();
  });

  it('denies facade gCTS branch mutations before client resolution until write and transport-mutation opt-in', async () => {
    const cases = [
      [
        'gcts_create_branch',
        {
          ...connArgs(),
          action: 'gcts_create_branch',
          rid: 'example-repo',
          name: 'feature/policy',
        },
      ],
      [
        'gcts_checkout_branch',
        {
          ...connArgs(),
          action: 'gcts_checkout_branch',
          rid: 'example-repo',
          branch: 'feature/policy',
          currentBranch: 'main',
        },
      ],
      [
        'gcts_switch_branch',
        {
          ...connArgs(),
          action: 'gcts_switch_branch',
          rid: 'example-repo',
          target: 'feature/policy',
          currentBranch: 'main',
        },
      ],
    ] as const;

    for (const [action, args] of cases) {
      const readOnlyDenied = await callOnce({}, 'sap_admin', args, 'facade');
      assert.equal(readOnlyDenied.result.isError, true, action);
      assert.equal(readOnlyDenied.clientFactoryCalls, 0, action);
      assert.equal(
        denialCode(readOnlyDenied.result),
        'WRITE_SAFETY_READ_ONLY_MODE',
        action,
      );

      const writeOnlyDenied = await callOnce(
        WRITE_OPT_IN,
        'sap_admin',
        args,
        'facade',
      );
      assert.equal(writeOnlyDenied.result.isError, true, action);
      assert.equal(writeOnlyDenied.clientFactoryCalls, 0, action);
      assert.equal(
        denialCode(writeOnlyDenied.result),
        'WRITE_SAFETY_TRANSPORT_MUTATION_NOT_ENABLED',
        action,
      );
    }

    await mockAdt.reset();
    for (const [action, args] of cases) {
      const admitted = await callOnce(
        { ...WRITE_OPT_IN, allowTransportMutation: true },
        'sap_admin',
        args,
        'facade',
      );
      assert.notEqual(admitted.result.isError, true, payload(admitted.result));
      assert.equal(admitted.clientFactoryCalls, 1, action);
    }
    assert.deepEqual(
      mockAdt.requests
        .filter(
          (request) =>
            request.method !== 'HEAD' &&
            request.url.includes('/sap/bc/cts_abapvcs/'),
        )
        .map((request) => [
          request.method,
          request.url.split('?')[0],
          request.url.includes('branch=feature%2Fpolicy') ||
          request.url.includes('branch=feature/policy')
            ? 'branch=feature/policy'
            : '',
        ]),
      [
        ['POST', '/sap/bc/cts_abapvcs/repository/example-repo/branches', ''],
        [
          'GET',
          '/sap/bc/cts_abapvcs/repository/example-repo/branches/main/switch',
          'branch=feature/policy',
        ],
        [
          'GET',
          '/sap/bc/cts_abapvcs/repository/example-repo/branches/main/switch',
          'branch=feature/policy',
        ],
      ],
    );
    assert.ok(
      !mockAdt.requests.some(
        (request) =>
          request.url.split('?')[0] ===
          '/sap/bc/cts_abapvcs/repository/example-repo',
      ),
      'explicit currentBranch admissions must not perform repository auto-detection',
    );
    await mockAdt.reset();
  });

  it('denies facade gCTS repository mutations before client resolution until write and transport-mutation opt-in', async () => {
    const cases = [
      [
        'gcts_create_repo',
        {
          ...connArgs(),
          action: 'gcts_create_repo',
          rid: 'example-repo',
          url: 'https://example.com/git/example-repo',
        },
      ],
      [
        'gcts_clone_repo',
        {
          ...connArgs(),
          action: 'gcts_clone_repo',
          rid: 'example-repo',
        },
      ],
      [
        'gcts_pull',
        {
          ...connArgs(),
          action: 'gcts_pull',
          rid: 'example-repo',
        },
      ],
    ] as const;

    for (const [action, args] of cases) {
      const readOnlyDenied = await callOnce({}, 'sap_admin', args, 'facade');
      assert.equal(readOnlyDenied.result.isError, true, action);
      assert.equal(readOnlyDenied.clientFactoryCalls, 0, action);
      assert.equal(
        denialCode(readOnlyDenied.result),
        'WRITE_SAFETY_READ_ONLY_MODE',
        action,
      );

      const writeOnlyDenied = await callOnce(
        WRITE_OPT_IN,
        'sap_admin',
        args,
        'facade',
      );
      assert.equal(writeOnlyDenied.result.isError, true, action);
      assert.equal(writeOnlyDenied.clientFactoryCalls, 0, action);
      assert.equal(
        denialCode(writeOnlyDenied.result),
        'WRITE_SAFETY_TRANSPORT_MUTATION_NOT_ENABLED',
        action,
      );
    }

    await mockAdt.reset();
    for (const [action, args] of cases) {
      const admitted = await callOnce(
        { ...WRITE_OPT_IN, allowTransportMutation: true },
        'sap_admin',
        args,
        'facade',
      );
      assert.notEqual(admitted.result.isError, true, payload(admitted.result));
      assert.equal(admitted.clientFactoryCalls, 1, action);
    }
    assert.deepEqual(
      mockAdt.requests
        .filter(
          (request) =>
            request.method !== 'HEAD' &&
            request.url.includes('/sap/bc/cts_abapvcs/repository'),
        )
        .map((request) => [request.method, request.url.split('?')[0]]),
      [
        ['POST', '/sap/bc/cts_abapvcs/repository'],
        ['POST', '/sap/bc/cts_abapvcs/repository/example-repo/clone'],
        ['GET', '/sap/bc/cts_abapvcs/repository/example-repo/pullByCommit'],
      ],
    );
    await mockAdt.reset();
  });

  it('denies facade gCTS delete and commit before client resolution until their distinct granular opt-ins', async () => {
    const cases = [
      [
        'gcts_delete_repo',
        {
          ...connArgs(),
          action: 'gcts_delete_repo',
          rid: 'example-repo',
        },
        'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
        { ...WRITE_OPT_IN, allowDestructiveDelete: true },
      ],
      [
        'gcts_commit',
        {
          ...connArgs(),
          action: 'gcts_commit',
          rid: 'example-repo',
          corrnr: 'DEVK900001',
        },
        'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
        { ...WRITE_OPT_IN, allowExternalSideEffects: true },
      ],
    ] as const;

    for (const [action, args, granularDenial, admittedPolicy] of cases) {
      const readOnlyDenied = await callOnce({}, 'sap_admin', args, 'facade');
      assert.equal(readOnlyDenied.result.isError, true, action);
      assert.equal(readOnlyDenied.clientFactoryCalls, 0, action);
      assert.equal(
        denialCode(readOnlyDenied.result),
        'WRITE_SAFETY_READ_ONLY_MODE',
        action,
      );

      const writeOnlyDenied = await callOnce(
        WRITE_OPT_IN,
        'sap_admin',
        args,
        'facade',
      );
      assert.equal(writeOnlyDenied.result.isError, true, action);
      assert.equal(writeOnlyDenied.clientFactoryCalls, 0, action);
      assert.equal(denialCode(writeOnlyDenied.result), granularDenial, action);

      const admitted = await callOnce(
        admittedPolicy,
        'sap_admin',
        args,
        'facade',
      );
      assert.notEqual(admitted.result.isError, true, payload(admitted.result));
      assert.equal(admitted.clientFactoryCalls, 1, action);
    }

    assert.deepEqual(
      mockAdt.requests
        .filter(
          (request) =>
            request.method !== 'HEAD' &&
            request.url.includes('/sap/bc/cts_abapvcs/'),
        )
        .map((request) => [request.method, request.url.split('?')[0]]),
      [
        ['DELETE', '/sap/bc/cts_abapvcs/repository/example-repo'],
        ['POST', '/sap/bc/cts_abapvcs/repository/example-repo/commit'],
      ],
    );
    await mockAdt.reset();
  });

  it('denies fine and facade gCTS push/branch-delete before client resolution until their distinct granular opt-ins', async () => {
    const facadeCases = [
      [
        'gcts_push',
        {
          ...connArgs(),
          action: 'gcts_push',
          rid: 'example-repo',
        },
        'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
        { ...WRITE_OPT_IN, allowExternalSideEffects: true },
      ],
      [
        'gcts_delete_branch',
        {
          ...connArgs(),
          action: 'gcts_delete_branch',
          rid: 'example-repo',
          name: 'feature-delete',
        },
        'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
        { ...WRITE_OPT_IN, allowDestructiveDelete: true },
      ],
    ] as const;

    for (const [action, args, granularDenial, admittedPolicy] of facadeCases) {
      const readOnlyDenied = await callOnce({}, 'sap_admin', args, 'facade');
      assert.equal(readOnlyDenied.result.isError, true, action);
      assert.equal(readOnlyDenied.clientFactoryCalls, 0, action);
      assert.equal(
        denialCode(readOnlyDenied.result),
        'WRITE_SAFETY_READ_ONLY_MODE',
        action,
      );

      const writeOnlyDenied = await callOnce(
        WRITE_OPT_IN,
        'sap_admin',
        args,
        'facade',
      );
      assert.equal(writeOnlyDenied.result.isError, true, action);
      assert.equal(writeOnlyDenied.clientFactoryCalls, 0, action);
      assert.equal(denialCode(writeOnlyDenied.result), granularDenial, action);

      const admitted = await callOnce(
        admittedPolicy,
        'sap_admin',
        args,
        'facade',
      );
      assert.notEqual(admitted.result.isError, true, payload(admitted.result));
      assert.equal(admitted.clientFactoryCalls, 1, action);
    }

    assert.deepEqual(
      mockAdt.requests
        .filter(
          (request) =>
            request.method !== 'HEAD' &&
            request.url.includes('/sap/bc/cts_abapvcs/'),
        )
        .map((request) => [request.method, request.url.split('?')[0]]),
      [
        ['GET', '/sap/bc/cts_abapvcs/repository/example-repo/push'],
        [
          'DELETE',
          '/sap/bc/cts_abapvcs/repository/example-repo/branches/feature-delete',
        ],
      ],
    );
    await mockAdt.reset();

    const fineCases = [
      [
        'gcts_push',
        { ...connArgs(), rid: 'example-repo' },
        'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
        { ...WRITE_OPT_IN, allowExternalSideEffects: true },
      ],
      [
        'gcts_delete_branch',
        { ...connArgs(), rid: 'example-repo', name: 'feature-delete' },
        'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
        { ...WRITE_OPT_IN, allowDestructiveDelete: true },
      ],
    ] as const;
    for (const [tool, args, granularDenial, admittedPolicy] of fineCases) {
      const readOnlyDenied = await callOnce({}, tool, args);
      assert.equal(readOnlyDenied.result.isError, true, tool);
      assert.equal(readOnlyDenied.clientFactoryCalls, 0, tool);
      assert.equal(
        denialCode(readOnlyDenied.result),
        'WRITE_SAFETY_READ_ONLY_MODE',
        tool,
      );

      const writeOnlyDenied = await callOnce(WRITE_OPT_IN, tool, args);
      assert.equal(writeOnlyDenied.result.isError, true, tool);
      assert.equal(writeOnlyDenied.clientFactoryCalls, 0, tool);
      assert.equal(denialCode(writeOnlyDenied.result), granularDenial, tool);

      const admitted = await callOnce(admittedPolicy, tool, args);
      assert.notEqual(admitted.result.isError, true, payload(admitted.result));
      assert.equal(admitted.clientFactoryCalls, 1, tool);
    }
    await mockAdt.reset();
  });

  it('proves wrong granular opt-ins do not admit fine or facade gCTS push/branch-delete', async () => {
    for (const [tool, args, expectedCode, policy] of [
      [
        'sap_admin',
        { ...connArgs(), action: 'gcts_push', rid: 'example-repo' },
        'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
        { ...WRITE_OPT_IN, allowDestructiveDelete: true },
      ],
      [
        'gcts_push',
        { ...connArgs(), rid: 'example-repo' },
        'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
        { ...WRITE_OPT_IN, allowDestructiveDelete: true },
      ],
      [
        'sap_admin',
        {
          ...connArgs(),
          action: 'gcts_delete_branch',
          rid: 'example-repo',
          name: 'feature-delete',
        },
        'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
        { ...WRITE_OPT_IN, allowExternalSideEffects: true },
      ],
      [
        'gcts_delete_branch',
        { ...connArgs(), rid: 'example-repo', name: 'feature-delete' },
        'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
        { ...WRITE_OPT_IN, allowExternalSideEffects: true },
      ],
    ] as const) {
      const denied = await callOnce(
        policy,
        tool,
        args,
        tool === 'sap_admin' ? 'facade' : undefined,
      );
      assert.equal(denied.result.isError, true, `${tool} wrong opt-in`);
      assert.equal(denied.clientFactoryCalls, 0, `${tool} wrong opt-in`);
      assert.equal(denialCode(denied.result), expectedCode);
    }
  });

  it('denies facade certificate mutations before client resolution by default and applies write/destructive gates', async () => {
    const pem =
      '-----BEGIN CERTIFICATE-----\nMIIBIjANmock==\n-----END CERTIFICATE-----\n';
    const uploadArgs = {
      ...connArgs(),
      action: 'certificates_upload',
      context: 'SSLC',
      applic: 'DFAULT',
      pem,
    };
    const deleteArgs = {
      ...connArgs(),
      action: 'certificates_delete',
      context: 'SSLC',
      applic: 'DFAULT',
      certId: '1',
    };

    for (const args of [uploadArgs, deleteArgs]) {
      const denied = await callOnce({}, 'sap_admin', args, 'facade');
      assert.equal(denied.result.isError, true);
      assert.equal(denied.clientFactoryCalls, 0);
      assert.equal(denialCode(denied.result), 'WRITE_SAFETY_READ_ONLY_MODE');
    }

    const writeOnlyDelete = await callOnce(
      WRITE_OPT_IN,
      'sap_admin',
      deleteArgs,
      'facade',
    );
    assert.equal(writeOnlyDelete.result.isError, true);
    assert.equal(writeOnlyDelete.clientFactoryCalls, 0);
    assert.equal(
      denialCode(writeOnlyDelete.result),
      'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
    );

    await mockAdt.reset();
    const admittedUpload = await callOnce(
      WRITE_OPT_IN,
      'sap_admin',
      uploadArgs,
      'facade',
    );
    assert.notEqual(
      admittedUpload.result.isError,
      true,
      payload(admittedUpload.result),
    );
    assert.equal(admittedUpload.clientFactoryCalls, 1);

    const admittedDelete = await callOnce(
      { ...WRITE_OPT_IN, allowDestructiveDelete: true },
      'sap_admin',
      deleteArgs,
      'facade',
    );
    assert.notEqual(
      admittedDelete.result.isError,
      true,
      payload(admittedDelete.result),
    );
    assert.equal(admittedDelete.clientFactoryCalls, 1);
    assert.deepEqual(payload(admittedDelete.result), {
      ok: true,
      context: 'SSLC',
      applic: 'DFAULT',
      certId: '1',
    });
    await mockAdt.reset();
  });

  it('carries exact sap_quality unit_tests action evidence in invocation construction', () => {
    const invocation = mcpWriteSafetyInvocation('sap_quality', {
      action: 'unit_tests',
      objectType: 'CLAS',
      objectName: 'ZCL_EXAMPLE',
      coverage: true,
      coverageFormat: 'sonar-generic',
    });
    assert.equal(invocation.operation, 'sap_quality');
    assert.equal(invocation.action, 'unit_tests');
    assert.equal(invocation.objectType, 'CLAS');
    assert.equal(invocation.objectName, 'ZCL_EXAMPLE');
  });

  it('carries exact facade ATC nested object, package, and transport evidence', () => {
    const objectInvocation = mcpWriteSafetyInvocation('sap_quality', {
      action: 'atc_run',
      objectType: 'PROG',
      objectName: 'ZWRONG_IRRELEVANT_UNION_FIELD',
      scope: {
        kind: 'objects',
        objects: [{ objectType: 'CLAS', objectName: 'ZCL_EXAMPLE' }],
      },
    });
    assert.equal(objectInvocation.operation, 'sap_quality');
    assert.equal(objectInvocation.action, 'atc_run');
    assert.equal(objectInvocation.objectType, 'CLAS');
    assert.equal(objectInvocation.objectName, 'ZCL_EXAMPLE');

    const packageInvocation = mcpWriteSafetyInvocation('sap_quality', {
      action: 'atc_run',
      scope: { kind: 'package', packageName: 'ZPACKAGE' },
    });
    assert.equal(packageInvocation.packageName, 'ZPACKAGE');
    assert.equal(packageInvocation.objectType, undefined);
    assert.equal(packageInvocation.objectName, undefined);

    const transportInvocation = mcpWriteSafetyInvocation('sap_quality', {
      action: 'atc_run',
      scope: { kind: 'transport_request', trkorr: 'DEVK900001' },
    });
    assert.equal(transportInvocation.transportRequest, 'DEVK900001');
    assert.equal(transportInvocation.objectType, undefined);
    assert.equal(transportInvocation.objectName, undefined);
  });

  it('omits misleading singular evidence for multi-object facade ATC scopes', () => {
    const invocation = mcpWriteSafetyInvocation('sap_quality', {
      action: 'atc_run',
      objectType: 'CLAS',
      objectName: 'ZCL_WRONG',
      packageName: 'ZWRONG_PACKAGE',
      transport: 'DEVK900999',
      scope: {
        kind: 'objects',
        objects: [
          { objectType: 'CLAS', objectName: 'ZCL_EXAMPLE' },
          { objectType: 'PROG', objectName: 'ZEXAMPLE' },
        ],
      },
    });
    assert.equal(invocation.action, 'atc_run');
    assert.equal(invocation.objectType, undefined);
    assert.equal(invocation.objectName, undefined);
    assert.equal(invocation.packageName, undefined);
    assert.equal(invocation.transportRequest, undefined);
  });

  it('expands multi-object ATC scopes into conjunctive exact target invocations', () => {
    const invocations = writeSafetyInvocationsForMcpTool('sap_quality', {
      action: 'atc_run',
      scope: {
        kind: 'objects',
        objects: [
          { objectType: 'CLAS/OO', objectName: 'ZCL_EXAMPLE' },
          { objectType: 'PROG', objectName: 'ZEXAMPLE' },
        ],
      },
    });
    assert.deepEqual(
      invocations.map((invocation) => [
        invocation.objectType,
        invocation.objectName,
      ]),
      [
        ['CLAS/OO', 'ZCL_EXAMPLE'],
        ['CLAS', 'ZCL_EXAMPLE'],
        ['PROG', 'ZEXAMPLE'],
      ],
    );
  });

  it('does not carry irrelevant inspect_current transport input as policy evidence', () => {
    runWithWriteSafetyRuntimeScope(createWriteSafetyRuntimeScope(), () => {
      const interception = writeSafetyInterceptionWithRuntimeContext(
        'sap_transport',
        { action: 'inspect_current', transport: 'DEVK900001' },
        { readOnly: true },
      );
      assert.equal(interception, undefined);
      const context = currentWriteSafetyRuntimeContext();
      assert.equal(context?.invocations[0]?.operation, 'sap_transport');
      assert.equal(context?.invocations[0]?.action, 'inspect_current');
      assert.equal(context?.invocations[0]?.transportRequest, undefined);
    });
  });

  it('preserves exact caller-supplied create_task transport as pre-dispatch evidence', () => {
    runWithWriteSafetyRuntimeScope(createWriteSafetyRuntimeScope(), () => {
      const interception = writeSafetyInterceptionWithRuntimeContext(
        'sap_transport',
        {
          action: 'create_task',
          transport: 'devk900001',
          owner: 'NEWOWNER',
        },
        {
          readOnly: false,
          allowWrites: true,
          allowTransportMutation: true,
        },
      );
      assert.equal(interception, undefined);
      const context = currentWriteSafetyRuntimeContext();
      assert.equal(context?.invocations[0]?.operation, 'sap_transport');
      assert.equal(context?.invocations[0]?.action, 'create_task');
      assert.equal(context?.invocations[0]?.transportRequest, 'devk900001');
      assert.equal(context?.invocations[0]?.objectType, undefined);
      assert.equal(context?.invocations[0]?.objectName, undefined);
      assert.equal(context?.invocations[0]?.packageName, undefined);
    });
  });

  it('admits facade reads through production registration without write opt-in', async () => {
    const admin = await callOnce(
      {},
      'sap_admin',
      { ...connArgs(), action: 'system_info', scope: 'system' },
      'facade',
    );
    assert.notEqual(admin.result.isError, true);
    assert.equal(admin.clientFactoryCalls, 1);
    assert.ok(payload(admin.result).system);

    const adminDiscovery = await callOnce(
      {},
      'sap_admin',
      { ...connArgs(), action: 'discovery' },
      'facade',
    );
    assert.notEqual(adminDiscovery.result.isError, true);
    assert.equal(adminDiscovery.clientFactoryCalls, 1);
    assert.ok(payload(adminDiscovery.result).workspaces);

    const { result, clientFactoryCalls } = await callOnce(
      {},
      'sap_read',
      { ...connArgs(), action: 'system_info', scope: 'system' },
      'facade',
    );
    assert.notEqual(result.isError, true);
    assert.equal(clientFactoryCalls, 1);
    assert.ok(payload(result).system);

    const navigate = await callOnce(
      {},
      'sap_navigate',
      {
        ...connArgs(),
        action: 'references',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
      },
      'facade',
    );
    assert.notEqual(navigate.result.isError, true);
    assert.equal(navigate.clientFactoryCalls, 1);
    assert.equal(payload(navigate.result).objectName, 'ZCL_EXAMPLE');

    const quality = await callOnce(
      {},
      'sap_quality',
      {
        ...connArgs(),
        action: 'syntax_check',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
      },
      'facade',
    );
    assert.notEqual(quality.result.isError, true);
    assert.equal(quality.clientFactoryCalls, 1);
    assert.equal(typeof payload(quality.result).hasErrors, 'boolean');

    const transport = await callOnce(
      {},
      'sap_transport',
      { ...connArgs(), action: 'list' },
      'facade',
    );
    assert.notEqual(transport.result.isError, true);
    assert.equal(transport.clientFactoryCalls, 1);
    assert.equal(typeof payload(transport.result).count, 'number');
  });

  it('denies create_task before client resolution by default and admits explicit write opt-in', async () => {
    const args = {
      ...connArgs(),
      action: 'create_task',
      transport: 'DEVK900001',
      owner: 'NEWOWNER',
    };
    const denied = await callOnce({}, 'sap_transport', args, 'facade');
    assert.equal(denied.result.isError, true);
    assert.equal(denied.clientFactoryCalls, 0);
    assert.equal(denialCode(denied.result), 'WRITE_SAFETY_READ_ONLY_MODE');

    const admitted = await callOnce(
      {
        readOnly: false,
        allowWrites: true,
        allowTransportMutation: true,
      },
      'sap_transport',
      args,
      'facade',
    );
    assert.notEqual(admitted.result.isError, true, payload(admitted.result));
    assert.equal(admitted.clientFactoryCalls, 1);
    assert.deepEqual(payload(admitted.result), {
      status: 'created',
      transport: 'DEVK900001',
      task: 'DEVK900004',
      owner: 'NEWOWNER',
    });
    await mockAdt.reset();
  });

  it('applies checkin input-dependent decisions through MCP dispatch', async () => {
    const missingSource = {
      ...connArgs(),
      sourceDir: '/definitely/not/a/checkin-source',
    };
    const dryRun = await callOnce({}, 'checkin', {
      ...missingSource,
      dryRun: true,
      activate: true,
    });
    assert.equal(dryRun.clientFactoryCalls, 1);
    assert.doesNotMatch(
      dryRun.result.content[0]?.text ?? '',
      /WRITE_SAFETY_/,
      'dry-run must reach the tool handler rather than write-safety denial',
    );

    const writeOnly = await callOnce(WRITE_OPT_IN, 'checkin', {
      ...missingSource,
      dryRun: false,
      activate: false,
    });
    assert.equal(writeOnly.clientFactoryCalls, 1);
    assert.doesNotMatch(
      writeOnly.result.content[0]?.text ?? '',
      /WRITE_SAFETY_/,
    );

    const activating = await callOnce(WRITE_OPT_IN, 'checkin', {
      ...missingSource,
      dryRun: false,
      activate: true,
    });
    assert.equal(activating.clientFactoryCalls, 0);
    assert.equal(
      denialCode(activating.result),
      'WRITE_SAFETY_ACTIVATION_NOT_ENABLED',
    );
  });

  it('preserves checkin dryRun and activate input-dependent semantics', () => {
    const dryRun = evaluateMcpWriteSafety(
      'checkin',
      { dryRun: true, activate: true },
      {},
    );
    assert.equal(dryRun?.decision, 'allow');
    assert.equal(dryRun?.mutationSuppressed, true);

    const writeOnly = evaluateMcpWriteSafety(
      'checkin',
      { dryRun: false, activate: false },
      WRITE_OPT_IN,
    );
    assert.equal(writeOnly?.decision, 'allow');
    assert.deepEqual(writeOnly?.effectiveRiskClasses, ['write']);

    const activating = evaluateMcpWriteSafety(
      'checkin',
      { dryRun: false, activate: true },
      WRITE_OPT_IN,
    );
    assert.equal(activating?.decision, 'deny');
    assert.equal(activating?.reasonCode, 'WRITE_SAFETY_ACTIVATION_NOT_ENABLED');
  });

  it('fails closed for recursive transport-task effects beyond the parent request', () => {
    const policy: WriteSafetyPolicy = {
      readOnly: false,
      allowWrites: true,
      allowTransportMutation: true,
      allowTransports: ['DEVK900001'],
    };

    const releaseAll = evaluateMcpWriteSafety(
      'cts_release_transport',
      { transport: 'DEVK900001', releaseAll: true },
      policy,
    );
    assert.equal(releaseAll?.reasonCode, 'WRITE_SAFETY_TRANSPORT_REQUIRED');

    const recursiveReassign = evaluateMcpWriteSafety(
      'cts_reassign_transport',
      { transportNumber: 'DEVK900001', recursive: true },
      policy,
    );
    assert.equal(
      recursiveReassign?.reasonCode,
      'WRITE_SAFETY_TRANSPORT_REQUIRED',
    );

    const nonRecursive = evaluateMcpWriteSafety(
      'cts_reassign_transport',
      { transportNumber: 'DEVK900001', recursive: false },
      policy,
    );
    assert.equal(nonRecursive?.decision, 'allow');
  });

  it('still denies writes when trusted destination access permits the write class', async () => {
    const handlers = new Map<
      string,
      (
        args: Record<string, unknown>,
        extra: { sessionId?: string },
      ) => Promise<unknown>
    >();
    const capturing = {
      tool(...args: unknown[]): void {
        handlers.set(
          args[0] as string,
          args.at(-1) as (
            args: Record<string, unknown>,
            extra: { sessionId?: string },
          ) => Promise<unknown>,
        );
      },
    };
    const scopedServer = destinationModeServer(
      capturing as unknown as McpServer,
      {
        requestAccess: () => ({
          classes: ['write'],
          destinationKeys: ['dev'],
        }),
      },
    );
    const guardedServer = writeSafetyServer(scopedServer, {});
    let handlerCalls = 0;
    guardedServer.tool('update_source', {}, async () => {
      handlerCalls++;
      return { content: [{ type: 'text' as const, text: 'unexpected' }] };
    });

    const handler = handlers.get('update_source');
    assert.ok(handler);
    const result = (await handler(
      { destination: 'dev', objectName: 'ZCL_ONE', objectType: 'CLAS' },
      { sessionId: 'session-1' },
    )) as { isError?: boolean; content: Array<{ type: string; text: string }> };
    assert.equal(result.isError, true);
    assert.equal(handlerCalls, 0);
    assert.equal(denialCode(result), 'WRITE_SAFETY_READ_ONLY_MODE');
  });

  it('carries exact write-safety runtime context through destination execution composition', async () => {
    const handlers = new Map<
      string,
      (
        args: Record<string, unknown>,
        extra: { sessionId?: string },
      ) => Promise<unknown>
    >();
    const capturing = {
      tool(...args: unknown[]): void {
        handlers.set(
          args[0] as string,
          args.at(-1) as (
            args: Record<string, unknown>,
            extra: { sessionId?: string },
          ) => Promise<unknown>,
        );
      },
    };
    const scopedServer = destinationModeServer(
      capturing as unknown as McpServer,
      {
        requestAccess: () => ({
          classes: ['write'],
          destinationKeys: ['dev'],
        }),
        beforeExecution: ({ name, toolArguments }) =>
          writeSafetyInterceptionWithRuntimeContext(
            name,
            toolArguments,
            WRITE_OPT_IN,
          ),
      },
    );
    const seen: unknown[] = [];
    scopedServer.tool('update_source', {}, async () => {
      seen.push(currentWriteSafetyRuntimeContext());
      return { content: [{ type: 'text' as const, text: '{}' }] };
    });

    const handler = handlers.get('update_source');
    assert.ok(handler);
    const result = (await handler(
      {
        destination: 'dev',
        objectName: 'ZCL_ONE',
        objectType: 'CLAS',
        transport: 'DEVK900002',
      },
      { sessionId: 'session-1' },
    )) as { isError?: boolean };
    assert.notEqual(result.isError, true);
    const context = seen[0] as {
      invocations: Array<{ operation: string; transportRequest?: string }>;
    };
    assert.equal(context.invocations[0]?.operation, 'update_source');
    assert.equal(context.invocations[0]?.transportRequest, 'DEVK900002');
    assert.equal(currentWriteSafetyRuntimeContext(), undefined);
  });

  it('denies static write-safety violations before consuming a safe-execute grant', async () => {
    const access: McpRequestAccess = {
      classes: ['server', 'safe_execute'],
      destinationKeys: ['tst-adt'],
      scoped: {
        tokenId: 'invocation-jti',
        principal: 'engineer@example.invalid',
        correlationId: 'scoped:execution:001',
        scopeId: '11111111-1111-4111-8111-111111111111',
        executionId: '22222222-2222-4222-8222-222222222222',
        systemSid: 'TST',
        resourceKeys: ['CLAS:ZCL_RELEASE_GATE'],
        toolNames: ['atc_run'],
        operationClass: 'safe_execute',
        maxToolCalls: 1,
        safeExecutePolicy: {
          operationId: 'atc_run',
          check: 'atc',
          maxDurationMs: 30_000,
          maxResultBytes: 1_024,
          maxFindings: 10,
          maxObjects: 2,
          maxPackages: 1,
          maxVariants: 1,
        },
        authorizationId: '33333333-3333-4333-8333-333333333333',
        authorizationToken: 'header.payload.signature',
      },
    };
    const destinations = createDestinationContextRegistry({
      leaseProvider: {
        async acquire({ destination }) {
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
          return { client: {} as never, close: async () => undefined };
        },
      },
      ttlMs: 0,
    });
    let consumes = 0;
    const server = createMcpServer({
      // Write-safety inventory tests exercise fine-grained tools
      // through the explicit advanced full surface.
      toolSurface: 'full',
      writeSafetyPolicy: { readOnly: true, allowWrites: false },
      destinationRegistry: destinations,
      requestAccess: () => access,
      consumeExecutionAuthorization: async () => {
        consumes++;
        return true;
      },
      executeWithDeadline: async ({ operation }) => await operation(),
      reportExecutionOutcome: async () => true,
    });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: 'write-safety-order', version: '0.0.1' });
    await client.connect(clientTransport);
    try {
      const result = (await client.callTool({
        name: 'atc_run',
        arguments: {
          destination: 'tst-adt',
          scope: {
            kind: 'objects',
            objects: [{ objectType: 'CLAS', objectName: 'ZCL_RELEASE_GATE' }],
          },
          variant: 'DEFAULT',
        },
      })) as {
        isError?: boolean;
        content: Array<{ type: string; text: string }>;
      };
      assert.equal(result.isError, true);
      assert.equal(denialCode(result), 'WRITE_SAFETY_READ_ONLY_MODE');
      assert.equal(consumes, 0);
    } finally {
      await client.close();
      await server.close();
      await destinations.shutdown();
    }
  });

  it('maps exact object, package, and transport arguments into scope evaluation', () => {
    const objectDenied = evaluateMcpWriteSafety(
      'update_source',
      { objectType: 'CLAS', objectName: 'ZCL_ONE', transport: 'DEVK900001' },
      { ...WRITE_OPT_IN, allowObjectTypes: ['INTF'] },
    );
    assert.equal(objectDenied?.decision, 'deny');
    assert.equal(
      objectDenied?.reasonCode,
      'WRITE_SAFETY_OBJECT_TYPE_NOT_ALLOWED',
    );

    const packageAllowed = evaluateMcpWriteSafety(
      'create_object',
      {
        objectType: 'CLAS',
        objectName: 'ZCL_ONE',
        packageName: 'ZAPP',
        transport: 'DEVK900001',
      },
      { ...WRITE_OPT_IN, allowPackagePatterns: ['Z*'] },
    );
    assert.equal(packageAllowed?.decision, 'allow');

    const transportAllowed = evaluateMcpWriteSafety(
      'cts_update_transport',
      { transportNumber: 'DEVK900001' },
      {
        ...WRITE_OPT_IN,
        allowTransportMutation: true,
        allowTransports: ['DEVK900001'],
      },
    );
    assert.equal(transportAllowed?.decision, 'allow');

    const nestedAtcObjectDenied = evaluateMcpWriteSafety(
      'atc_run',
      {
        scope: {
          kind: 'objects',
          objects: [{ objectType: 'CLAS', objectName: 'ZCL_ONE' }],
        },
      },
      {
        ...WRITE_OPT_IN,
        allowExternalSideEffects: true,
        allowObjectTypes: ['INTF'],
      },
    );
    assert.equal(nestedAtcObjectDenied?.decision, 'deny');
    assert.equal(
      nestedAtcObjectDenied?.reasonCode,
      'WRITE_SAFETY_OBJECT_TYPE_NOT_ALLOWED',
    );
  });

  it('applies object policy to every object in batch activation', () => {
    const policy: WriteSafetyPolicy = {
      ...WRITE_OPT_IN,
      allowActivation: true,
      allowObjectTypes: ['CLAS'],
    };
    const denied = evaluateMcpWriteSafety(
      'activate_object',
      {
        objects: [
          { objectType: 'CLAS', objectName: 'ZCL_ALLOWED' },
          { objectType: 'INTF', objectName: 'ZIF_DENIED' },
        ],
      },
      policy,
    );
    assert.equal(denied?.decision, 'deny');
    assert.equal(denied?.reasonCode, 'WRITE_SAFETY_OBJECT_TYPE_NOT_ALLOWED');

    const allowed = evaluateMcpWriteSafety(
      'activate_object',
      {
        objects: [
          { objectType: 'CLAS', objectName: 'ZCL_ALLOWED' },
          { objectType: 'CLAS', objectName: 'ZCL_ALSO_ALLOWED' },
        ],
      },
      policy,
    );
    assert.equal(allowed?.decision, 'allow');
  });

  it('uses exact activation inventory bindings for every sap_activate action', () => {
    for (const action of ['object', 'objects', 'package'] as const) {
      const decision = evaluateMcpWriteSafety('sap_activate', { action }, {});
      assert.equal(decision?.decision, 'deny', `sap_activate/${action}`);
      assert.equal(decision?.reasonCode, 'WRITE_SAFETY_READ_ONLY_MODE');
      assert.equal(decision?.unknownOperation, false);
      assert.equal(decision?.matchedEntry?.id, 'sap.activation.object');
      assert.equal(decision?.matchedBinding?.action, action);

      const writeOnly = evaluateMcpWriteSafety(
        'sap_activate',
        { action },
        WRITE_OPT_IN,
      );
      assert.equal(writeOnly?.decision, 'deny', `sap_activate/${action}`);
      assert.equal(
        writeOnly?.reasonCode,
        'WRITE_SAFETY_ACTIVATION_NOT_ENABLED',
      );
    }

    const unknown = evaluateMcpWriteSafety(
      'sap_activate',
      { action: 'transport' },
      { unknownOperations: 'deny' },
    );
    assert.equal(unknown?.decision, 'deny');
    assert.equal(unknown?.unknownOperation, true);
  });

  it('uses exact object source-write inventory bindings for every sap_write source action', () => {
    for (const action of ['update_source', 'edit_method'] as const) {
      const decision = evaluateMcpWriteSafety('sap_write', { action }, {});
      assert.equal(decision?.decision, 'deny', `sap_write/${action}`);
      assert.equal(decision?.reasonCode, 'WRITE_SAFETY_READ_ONLY_MODE');
      assert.equal(decision?.unknownOperation, false);
      assert.equal(decision?.matchedEntry?.id, 'sap.repository.object.write');
      assert.equal(decision?.matchedBinding?.action, action);

      const explicitWrite = evaluateMcpWriteSafety(
        'sap_write',
        {
          action,
          objectName: 'ZCL_EXAMPLE',
          objectType: 'CLAS',
          sourceCode: 'REPORT ztest.',
        },
        WRITE_OPT_IN,
      );
      assert.equal(explicitWrite?.decision, 'allow', `sap_write/${action}`);
    }

    const unknown = evaluateMcpWriteSafety(
      'sap_write',
      { action: 'rename_object' },
      { unknownOperations: 'deny' },
    );
    assert.equal(unknown?.decision, 'deny');
    assert.equal(unknown?.unknownOperation, true);
  });

  it('evaluates create_object_with_source conjunctively across both canonical identities', () => {
    const args = {
      action: 'create_object_with_source',
      objectName: 'ZCL_COMPOSITE',
      objectType: 'CLAS',
      description: 'composite',
      packageName: 'ZPKG',
      transport: 'DEVK900001',
      sourceCode: 'CLASS zcl_composite DEFINITION.\nENDCLASS.\n',
    };

    // Default read-only denies before any client resolution.
    const readOnly = evaluateMcpWriteSafety('sap_write', args, {});
    assert.equal(readOnly?.decision, 'deny');
    assert.equal(readOnly?.reasonCode, 'WRITE_SAFETY_READ_ONLY_MODE');
    assert.equal(readOnly?.unknownOperation, false);

    // Write opt-in permits when no additional scope denies apply.
    const allowed = evaluateMcpWriteSafety('sap_write', args, WRITE_OPT_IN);
    assert.equal(allowed?.decision, 'allow');
    assert.equal(allowed?.unknownOperation, false);
    assert.ok(
      allowed?.matchedEntry?.id === 'sap.repository.object.create' ||
        allowed?.matchedEntry?.id === 'sap.repository.object.write',
    );
    assert.equal(allowed?.matchedBinding?.action, 'create_object_with_source');

    // A deny in the object-type scope of either identity denies the composite.
    const typeDenied = evaluateMcpWriteSafety('sap_write', args, {
      ...WRITE_OPT_IN,
      allowObjectTypes: ['INTF'],
    });
    assert.equal(typeDenied?.decision, 'deny');
    assert.equal(
      typeDenied?.reasonCode,
      'WRITE_SAFETY_OBJECT_TYPE_NOT_ALLOWED',
    );

    // A package scope deny denies the composite even though creation and
    // write are separate canonical identities.
    const packageDenied = evaluateMcpWriteSafety('sap_write', args, {
      ...WRITE_OPT_IN,
      denyPackagePatterns: ['ZPKG'],
    });
    assert.equal(packageDenied?.decision, 'deny');
    assert.match(String(packageDenied?.reasonCode), /PACKAGE/u);

    // A transport scope deny denies the composite.
    const transportDenied = evaluateMcpWriteSafety('sap_write', args, {
      ...WRITE_OPT_IN,
      allowTransports: ['DEVK900002'],
    });
    assert.equal(transportDenied?.decision, 'deny');
    assert.equal(
      transportDenied?.reasonCode,
      'WRITE_SAFETY_TRANSPORT_NOT_ALLOWED',
    );
  });

  it('preserves exact object, package, and transport input evidence for create_object_with_source', () => {
    const invocation = mcpWriteSafetyInvocation('sap_write', {
      action: 'create_object_with_source',
      objectName: 'ZCL_COMPOSITE',
      objectType: 'CLAS',
      description: 'composite',
      packageName: 'ZPKG',
      transport: 'DEVK900001',
      sourceCode: 'x',
      activate: true,
      dryRun: true,
    });
    assert.equal(invocation.objectType, 'CLAS');
    assert.equal(invocation.objectName, 'ZCL_COMPOSITE');
    assert.equal(invocation.packageName, 'ZPKG');
    assert.equal(invocation.transportRequest, 'DEVK900001');
    assert.equal('activate' in invocation.input, false);
    assert.equal('dryRun' in invocation.input, false);
  });

  it('uses the shared checkin inventory binding for both facade checkin actions', () => {
    for (const [action, dryRun] of [
      ['checkin_dry_run', true],
      ['checkin_apply', false],
    ] as const) {
      const decision = evaluateMcpWriteSafety('sap_write', { action }, {});
      assert.equal(decision?.unknownOperation, false);
      assert.equal(decision?.matchedEntry?.id, 'sap.repository.checkin');
      assert.equal(decision?.matchedBinding?.action, action);
      assert.equal(
        mcpWriteSafetyInvocation('sap_write', { action }).input.dryRun,
        dryRun,
      );
      assert.equal(
        mcpWriteSafetyInvocation('sap_write', { action, activate: false }).input
          .activate,
        false,
      );
      const invocation = mcpWriteSafetyInvocation('sap_write', {
        action,
        objectType: 'CLAS',
        objectName: 'ZCL_IRRELEVANT',
        packageName: 'ZIRRELEVANT',
        rootPackage: 'ZROOT',
        transport: 'DEVK900001',
      });
      assert.equal(invocation.objectType, undefined);
      assert.equal(invocation.objectName, undefined);
      assert.equal(invocation.packageName, undefined);
      assert.equal(invocation.transportRequest, 'DEVK900001');
    }

    const dryRun = evaluateMcpWriteSafety(
      'sap_write',
      { action: 'checkin_dry_run', activate: true },
      {},
    );
    assert.equal(dryRun?.decision, 'allow');
    assert.equal(dryRun?.mutationSuppressed, true);
    assert.deepEqual(dryRun?.effectiveRiskClasses, ['read']);

    const readOnlyApply = evaluateMcpWriteSafety(
      'sap_write',
      { action: 'checkin_apply' },
      {},
    );
    assert.equal(readOnlyApply?.decision, 'deny');
    assert.equal(readOnlyApply?.reasonCode, 'WRITE_SAFETY_READ_ONLY_MODE');

    const activating = evaluateMcpWriteSafety(
      'sap_write',
      { action: 'checkin_apply' },
      WRITE_OPT_IN,
    );
    assert.equal(activating?.decision, 'deny');
    assert.equal(activating?.reasonCode, 'WRITE_SAFETY_ACTIVATION_NOT_ENABLED');

    const writeOnly = evaluateMcpWriteSafety(
      'sap_write',
      { action: 'checkin_apply', activate: false },
      WRITE_OPT_IN,
    );
    assert.equal(writeOnly?.decision, 'allow');
    assert.deepEqual(writeOnly?.effectiveRiskClasses, ['write']);
  });

  it('preserves positive and negative transport scope evidence for facade checkin actions', () => {
    for (const action of ['checkin_dry_run', 'checkin_apply'] as const) {
      const denied = evaluateMcpWriteSafety(
        'sap_write',
        {
          action,
          transport: 'DEVK900002',
          activate: false,
        },
        { ...WRITE_OPT_IN, allowTransports: ['DEVK900001'] },
      );
      if (action === 'checkin_dry_run') {
        // Mutation suppression happens before transport scope admission, exactly
        // as it does for fine-grained checkin dryRun=true.
        assert.equal(denied?.decision, 'allow', action);
        assert.equal(denied?.mutationSuppressed, true);
      } else {
        assert.equal(denied?.decision, 'deny', action);
        assert.equal(denied?.reasonCode, 'WRITE_SAFETY_TRANSPORT_NOT_ALLOWED');
      }

      const allowed = evaluateMcpWriteSafety(
        'sap_write',
        {
          action,
          transport: 'DEVK900001',
          activate: false,
        },
        { ...WRITE_OPT_IN, allowTransports: ['DEVK900001'] },
      );
      assert.equal(allowed?.decision, 'allow');
      if (action === 'checkin_dry_run') {
        assert.equal(allowed?.mutationSuppressed, true);
      } else {
        assert.deepEqual(allowed?.effectiveRiskClasses, ['write']);
      }
    }
  });

  it('evaluates facade delete_object against the canonical destructive-delete identity', () => {
    const args = {
      action: 'delete_object',
      objectName: 'ZCL_TARGET',
      objectType: 'CLAS',
      transport: 'DEVK900001',
    };

    // Default read-only denies before any client resolution.
    const readOnly = evaluateMcpWriteSafety('sap_write', args, {});
    assert.equal(readOnly?.decision, 'deny');
    assert.equal(readOnly?.reasonCode, 'WRITE_SAFETY_READ_ONLY_MODE');
    assert.equal(readOnly?.unknownOperation, false);
    assert.equal(readOnly?.matchedEntry?.id, 'sap.repository.object.delete');
    assert.equal(readOnly?.matchedBinding?.action, 'delete_object');

    // General write opt-in alone is insufficient for destructive deletion.
    const writeOnly = evaluateMcpWriteSafety('sap_write', args, WRITE_OPT_IN);
    assert.equal(writeOnly?.decision, 'deny');
    assert.equal(
      writeOnly?.reasonCode,
      'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
    );

    // Explicit destructive-delete enablement permits absent other denies.
    const destructiveEnabled = evaluateMcpWriteSafety('sap_write', args, {
      ...WRITE_OPT_IN,
      allowDestructiveDelete: true,
    });
    assert.equal(destructiveEnabled?.decision, 'allow');
    assert.equal(destructiveEnabled?.unknownOperation, false);
    assert.deepEqual(destructiveEnabled?.effectiveRiskClasses, [
      'destructive_delete',
    ]);

    // Object type scope evidence remains exact.
    const typeDenied = evaluateMcpWriteSafety('sap_write', args, {
      ...WRITE_OPT_IN,
      allowDestructiveDelete: true,
      denyObjectTypes: ['CLAS'],
    });
    assert.equal(typeDenied?.decision, 'deny');
    assert.equal(typeDenied?.reasonCode, 'WRITE_SAFETY_OBJECT_TYPE_DENIED');

    // Transport scope evidence remains exact.
    const transportDenied = evaluateMcpWriteSafety('sap_write', args, {
      ...WRITE_OPT_IN,
      allowDestructiveDelete: true,
      allowTransports: ['DEVK900002'],
    });
    assert.equal(transportDenied?.decision, 'deny');
    assert.equal(
      transportDenied?.reasonCode,
      'WRITE_SAFETY_TRANSPORT_NOT_ALLOWED',
    );

    // Fine-grained delete_object and the facade action share one canonical
    // identity; no duplicated inventory identity exists.
    const fineGrained = evaluateMcpWriteSafety(
      'delete_object',
      {
        objectName: 'ZCL_TARGET',
        objectType: 'CLAS',
        transport: 'DEVK900001',
      },
      {
        ...WRITE_OPT_IN,
        allowDestructiveDelete: true,
      },
    );
    assert.equal(fineGrained?.decision, 'allow');
    assert.equal(fineGrained?.matchedEntry?.id, 'sap.repository.object.delete');
  });

  it('keeps exact object/type/transport evidence and omits action-rejected control flags for facade delete_object', () => {
    const invocation = mcpWriteSafetyInvocation('sap_write', {
      action: 'delete_object',
      objectName: 'ZCL_TARGET',
      objectType: 'clas',
      transport: 'DEVK900001',
      activate: true,
      dryRun: true,
      releaseAll: true,
      recursive: true,
    });
    assert.equal(invocation.objectType, 'CLAS');
    assert.equal(invocation.objectName, 'ZCL_TARGET');
    assert.equal(invocation.transportRequest, 'DEVK900001');
    assert.equal('activate' in invocation.input, false);
    assert.equal('dryRun' in invocation.input, false);
    assert.equal('releaseAll' in invocation.input, false);
    assert.equal('recursive' in invocation.input, false);
  });

  it('evaluates facade clone_object against the canonical clone identity and exact evidence', () => {
    const args = {
      action: 'clone_object',
      sourceObjectName: 'ZCL_SOURCE',
      sourceObjectType: 'CLAS',
      targetObjectName: 'ZCL_TARGET',
      targetPackage: 'ZPKG',
      transport: 'DEVK900001',
    };

    const readOnly = evaluateMcpWriteSafety('sap_write', args, {});
    assert.equal(readOnly?.decision, 'deny');
    assert.equal(readOnly?.reasonCode, 'WRITE_SAFETY_READ_ONLY_MODE');
    assert.equal(readOnly?.unknownOperation, false);
    assert.equal(readOnly?.matchedEntry?.id, 'sap.repository.object.clone');
    assert.equal(readOnly?.matchedBinding?.action, 'clone_object');

    const explicitWrite = evaluateMcpWriteSafety(
      'sap_write',
      args,
      WRITE_OPT_IN,
    );
    assert.equal(explicitWrite?.decision, 'allow');
    assert.equal(explicitWrite?.unknownOperation, false);
    assert.deepEqual(explicitWrite?.effectiveRiskClasses, ['write']);

    const typeDenied = evaluateMcpWriteSafety('sap_write', args, {
      ...WRITE_OPT_IN,
      denyObjectTypes: ['CLAS'],
    });
    assert.equal(typeDenied?.decision, 'deny');
    assert.equal(typeDenied?.reasonCode, 'WRITE_SAFETY_OBJECT_TYPE_DENIED');

    const packageDenied = evaluateMcpWriteSafety('sap_write', args, {
      ...WRITE_OPT_IN,
      denyPackagePatterns: ['ZPKG'],
    });
    assert.equal(packageDenied?.decision, 'deny');
    assert.match(String(packageDenied?.reasonCode), /PACKAGE/u);

    const transportDenied = evaluateMcpWriteSafety('sap_write', args, {
      ...WRITE_OPT_IN,
      allowTransports: ['DEVK900002'],
    });
    assert.equal(transportDenied?.decision, 'deny');
    assert.equal(
      transportDenied?.reasonCode,
      'WRITE_SAFETY_TRANSPORT_NOT_ALLOWED',
    );

    const fineGrained = evaluateMcpWriteSafety(
      'clone_object',
      {
        sourceObjectName: 'ZCL_SOURCE',
        sourceObjectType: 'CLAS',
        targetObjectName: 'ZCL_TARGET',
        targetPackage: 'ZPKG',
        transport: 'DEVK900001',
      },
      WRITE_OPT_IN,
    );
    assert.equal(fineGrained?.decision, 'allow');
    assert.equal(fineGrained?.matchedEntry?.id, 'sap.repository.object.clone');
  });

  it('preserves normalized and exact qualified clone type evidence fail-closed', () => {
    const qualifiedArgs = {
      action: 'clone_object',
      sourceObjectName: 'ZCL_SOURCE',
      sourceObjectType: 'CLAS/OC',
      targetObjectName: 'ZCL_TARGET',
    };

    for (const deniedType of ['CLAS', 'CLAS/OC']) {
      const decision = evaluateMcpWriteSafety('sap_write', qualifiedArgs, {
        ...WRITE_OPT_IN,
        denyObjectTypes: [deniedType],
      });
      assert.equal(decision?.decision, 'deny', deniedType);
      assert.equal(decision?.reasonCode, 'WRITE_SAFETY_OBJECT_TYPE_DENIED');
    }

    const lowercaseInvocation = mcpWriteSafetyInvocation('sap_write', {
      action: 'clone_object',
      sourceObjectName: 'ZCL_SOURCE',
      sourceObjectType: 'clas/oc',
      targetObjectName: 'ZCL_TARGET',
    });
    assert.equal(lowercaseInvocation.objectType, 'CLAS');
  });

  it('keeps exact clone object/package/transport evidence and omits action-rejected control flags', () => {
    const invocation = mcpWriteSafetyInvocation('sap_write', {
      action: 'clone_object',
      sourceObjectName: 'ZCL_SOURCE',
      sourceObjectType: 'CLAS/OC',
      targetObjectName: 'ZCL_TARGET',
      targetPackage: 'ZPKG',
      transport: 'DEVK900001',
      activate: true,
      dryRun: true,
      releaseAll: true,
      recursive: true,
    });
    assert.equal(invocation.objectType, 'CLAS');
    assert.equal(invocation.objectName, 'ZCL_TARGET');
    assert.equal(invocation.packageName, 'ZPKG');
    assert.equal(invocation.transportRequest, 'DEVK900001');
    assert.equal('activate' in invocation.input, false);
    assert.equal('dryRun' in invocation.input, false);
    assert.equal('releaseAll' in invocation.input, false);
    assert.equal('recursive' in invocation.input, false);
  });

  it('applies object policy evidence to facade source writes', () => {
    const decision = evaluateMcpWriteSafety(
      'sap_write',
      {
        action: 'update_source',
        objectType: 'INTF/OO',
        objectName: 'ZIF_TARGET',
        sourceCode: 'INTERFACE zif_target.\nENDINTERFACE.\n',
      },
      { ...WRITE_OPT_IN, denyObjectTypes: ['INTF'] },
    );
    assert.equal(decision?.decision, 'deny');
    assert.equal(decision?.reasonCode, 'WRITE_SAFETY_OBJECT_TYPE_DENIED');
  });

  it('applies effective transport enforcement and lock cleanup to facade source writes', async () => {
    const inputTask = 'DEVK900002';
    const parentRequest = 'DEVK900001';
    const args = {
      ...connArgs(),
      action: 'update_source',
      objectName: 'ZCL_EXAMPLE',
      objectType: 'CLAS',
      sourceCode: 'CLASS zcl_example DEFINITION.\nENDCLASS.\n',
      transport: inputTask,
    };

    const denied = await callOnce(
      { ...WRITE_OPT_IN, denyTransports: [parentRequest] },
      'sap_write',
      args,
      'facade',
    );
    assert.equal(denied.result.isError, true);
    assert.equal(denialCode(denied.result), 'WRITE_SAFETY_TRANSPORT_DENIED');

    const allowed = await callOnce(
      { ...WRITE_OPT_IN, allowTransports: [inputTask, parentRequest] },
      'sap_write',
      args,
      'facade',
    );
    assert.notEqual(allowed.result.isError, true);
    assert.equal(
      (payload(allowed.result) as { status?: string }).status,
      'updated',
      'follow-up write must succeed because the denied write released its lock',
    );
  });

  it('allows explicitly enabled facade activation and expands batch object policy evidence', () => {
    const activationPolicy: WriteSafetyPolicy = {
      ...WRITE_OPT_IN,
      allowActivation: true,
    };
    const single = evaluateMcpWriteSafety(
      'sap_activate',
      {
        action: 'object',
        objectType: 'CLAS',
        objectName: 'ZCL_EXAMPLE',
      },
      activationPolicy,
    );
    assert.equal(single?.decision, 'allow');

    const packageActivation = evaluateMcpWriteSafety(
      'sap_activate',
      { action: 'package', packageName: 'ZPACKAGE' },
      activationPolicy,
    );
    assert.equal(packageActivation?.decision, 'allow');

    const deniedBatch = evaluateMcpWriteSafety(
      'sap_activate',
      {
        action: 'objects',
        objects: [
          { objectType: 'CLAS', objectName: 'ZCL_ALLOWED' },
          { objectType: 'INTF', objectName: 'ZIF_DENIED' },
        ],
      },
      { ...activationPolicy, allowObjectTypes: ['CLAS'] },
    );
    assert.equal(deniedBatch?.decision, 'deny');
    assert.equal(
      deniedBatch?.reasonCode,
      'WRITE_SAFETY_OBJECT_TYPE_NOT_ALLOWED',
    );

    const allowedBatch = evaluateMcpWriteSafety(
      'sap_activate',
      {
        action: 'objects',
        objects: [
          { objectType: 'CLAS', objectName: 'ZCL_ALLOWED' },
          { objectType: 'CLAS', objectName: 'ZCL_ALSO_ALLOWED' },
        ],
      },
      { ...activationPolicy, allowObjectTypes: ['CLAS'] },
    );
    assert.equal(allowedBatch?.decision, 'allow');
  });

  it('does not trust facade selectors that the selected activation action ignores', () => {
    const activationPolicy: WriteSafetyPolicy = {
      ...WRITE_OPT_IN,
      allowActivation: true,
    };

    const spoofedPackageObjectType = evaluateMcpWriteSafety(
      'sap_activate',
      {
        action: 'package',
        packageName: 'ZROOT',
        objectType: 'CLAS',
      },
      { ...activationPolicy, allowObjectTypes: ['CLAS'] },
    );
    assert.equal(spoofedPackageObjectType?.decision, 'deny');
    assert.equal(
      spoofedPackageObjectType?.reasonCode,
      'WRITE_SAFETY_OBJECT_TYPE_REQUIRED',
    );

    const spoofedObjectPackage = evaluateMcpWriteSafety(
      'sap_activate',
      {
        action: 'object',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS',
        packageName: 'ZALLOWED',
      },
      { ...activationPolicy, allowPackagePatterns: ['Z*'] },
    );
    assert.equal(spoofedObjectPackage?.decision, 'deny');
    assert.equal(
      spoofedObjectPackage?.reasonCode,
      'WRITE_SAFETY_PACKAGE_REQUIRED',
    );
  });

  it('evaluates qualified facade activation types using their runtime base type', () => {
    const policy: WriteSafetyPolicy = {
      ...WRITE_OPT_IN,
      allowActivation: true,
      denyObjectTypes: ['CLAS'],
    };

    const single = evaluateMcpWriteSafety(
      'sap_activate',
      {
        action: 'object',
        objectName: 'ZCL_EXAMPLE',
        objectType: 'CLAS/OO',
      },
      policy,
    );
    assert.equal(single?.decision, 'deny');
    assert.equal(single?.reasonCode, 'WRITE_SAFETY_OBJECT_TYPE_DENIED');

    const batch = evaluateMcpWriteSafety(
      'sap_activate',
      {
        action: 'objects',
        objects: [{ objectName: 'ZCL_EXAMPLE', objectType: 'CLAS/OO' }],
      },
      policy,
    );
    assert.equal(batch?.decision, 'deny');
    assert.equal(batch?.reasonCode, 'WRITE_SAFETY_OBJECT_TYPE_DENIED');
  });

  it('keeps facade package activation fail-closed for unknowable object-type restrictions', () => {
    const decision = evaluateMcpWriteSafety(
      'sap_activate',
      { action: 'package', packageName: 'ZROOT' },
      {
        ...WRITE_OPT_IN,
        allowActivation: true,
        denyObjectTypes: ['CLAS'],
      },
    );
    assert.equal(decision?.decision, 'deny');
    assert.equal(decision?.reasonCode, 'WRITE_SAFETY_OBJECT_TYPE_REQUIRED');
  });

  it('evaluates clone source types using the runtime-normalized base type', () => {
    const decision = evaluateMcpWriteSafety(
      'clone_object',
      {
        sourceObjectType: 'INTF/OO',
        sourceObjectName: 'ZIF_SOURCE',
        targetObjectName: 'ZIF_COPY',
      },
      { ...WRITE_OPT_IN, denyObjectTypes: ['INTF'] },
    );
    assert.equal(decision?.decision, 'deny');
    assert.equal(decision?.reasonCode, 'WRITE_SAFETY_OBJECT_TYPE_DENIED');
  });

  it('keeps the external execution gate separate for ABAP execution', () => {
    const decision = evaluateMcpWriteSafety(
      'run_abap',
      { source: 'out->write( 1 ).', keepClass: true },
      { ...WRITE_OPT_IN, allowActivation: true, allowDestructiveDelete: true },
    );
    assert.equal(decision?.decision, 'deny');
    assert.equal(
      decision?.reasonCode,
      'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
    );
  });

  it('also honors explicit denies for qualified clone type aliases', () => {
    const decision = evaluateMcpWriteSafety(
      'clone_object',
      {
        sourceObjectType: 'INTF/OO',
        sourceObjectName: 'ZIF_SOURCE',
        targetObjectName: 'ZIF_COPY',
      },
      { ...WRITE_OPT_IN, denyObjectTypes: ['INTF/OO'] },
    );
    assert.equal(decision?.decision, 'deny');
    assert.equal(decision?.reasonCode, 'WRITE_SAFETY_OBJECT_TYPE_DENIED');
  });

  it('evaluates every transport in flow transport arrays', () => {
    const policy: WriteSafetyPolicy = {
      ...WRITE_OPT_IN,
      allowTransports: ['DEVK900001'],
    };
    const denied = evaluateMcpWriteSafety(
      'flow_index_tr',
      { transports: ['DEVK900001', 'DEVK900002'] },
      policy,
    );
    assert.equal(denied?.decision, 'deny');
    assert.equal(denied?.reasonCode, 'WRITE_SAFETY_TRANSPORT_NOT_ALLOWED');

    const allowed = evaluateMcpWriteSafety(
      'flow_index_tr',
      { transports: ['DEVK900001'] },
      policy,
    );
    assert.equal(allowed?.decision, 'allow');
  });

  it('gates the activation and cleanup capabilities of ABAP execution', () => {
    const externalOnly = evaluateMcpWriteSafety(
      'run_abap',
      { source: 'out->write( 1 ).' },
      { ...WRITE_OPT_IN, allowExternalSideEffects: true },
    );
    assert.equal(externalOnly?.decision, 'deny');
    assert.equal(
      externalOnly?.reasonCode,
      'WRITE_SAFETY_ACTIVATION_NOT_ENABLED',
    );

    const withoutDeleteOptIn = evaluateMcpWriteSafety(
      'run_abap',
      { source: 'out->write( 1 ).' },
      {
        ...WRITE_OPT_IN,
        allowActivation: true,
        allowExternalSideEffects: true,
      },
    );
    assert.equal(withoutDeleteOptIn?.decision, 'deny');
    assert.equal(
      withoutDeleteOptIn?.reasonCode,
      'WRITE_SAFETY_DESTRUCTIVE_DELETE_NOT_ENABLED',
    );

    const keptClass = evaluateMcpWriteSafety(
      'run_abap',
      { source: 'out->write( 1 ).', keepClass: true },
      {
        ...WRITE_OPT_IN,
        allowActivation: true,
        allowExternalSideEffects: true,
      },
    );
    assert.equal(keptClass?.decision, 'allow');
  });

  it('fails closed when affected package or object context is unknowable before dispatch', () => {
    const packageActivation = evaluateMcpWriteSafety(
      'activate_package',
      { packageName: 'ZROOT' },
      {
        ...WRITE_OPT_IN,
        allowActivation: true,
        denyObjectTypes: ['CLAS'],
      },
    );
    assert.equal(packageActivation?.decision, 'deny');
    assert.equal(
      packageActivation?.reasonCode,
      'WRITE_SAFETY_OBJECT_TYPE_REQUIRED',
    );

    const checkin = evaluateMcpWriteSafety(
      'checkin',
      { rootPackage: 'ZSAFE' },
      {
        ...WRITE_OPT_IN,
        allowActivation: true,
        denyPackagePatterns: ['ZSAFE'],
      },
    );
    assert.equal(checkin?.decision, 'deny');
    assert.equal(checkin?.reasonCode, 'WRITE_SAFETY_PACKAGE_REQUIRED');

    const transportCommit = evaluateMcpWriteSafety(
      'gcts_commit',
      { rid: 'ZREPO', corrnr: 'DEVK900001', devc: 'ZSAFE' },
      {
        ...WRITE_OPT_IN,
        allowExternalSideEffects: true,
        denyPackagePatterns: ['ZSAFE'],
      },
    );
    assert.equal(transportCommit?.decision, 'deny');
    assert.equal(transportCommit?.reasonCode, 'WRITE_SAFETY_PACKAGE_REQUIRED');

    const recursiveImport = evaluateMcpWriteSafety(
      'import_package',
      { packageName: 'ZROOT' },
      { ...WRITE_OPT_IN, denyPackagePatterns: ['ZROOT_PRIVATE'] },
    );
    assert.equal(recursiveImport?.decision, 'deny');
    assert.equal(recursiveImport?.reasonCode, 'WRITE_SAFETY_PACKAGE_REQUIRED');
  });

  it('evaluates every comma-separated import transport', () => {
    const policy: WriteSafetyPolicy = {
      ...WRITE_OPT_IN,
      allowTransports: ['DEVK900001'],
    };
    const denied = evaluateMcpWriteSafety(
      'import_transport',
      { transportNumber: 'DEVK900001,DEVK900002' },
      policy,
    );
    assert.equal(denied?.decision, 'deny');
    assert.equal(denied?.reasonCode, 'WRITE_SAFETY_TRANSPORT_NOT_ALLOWED');

    const allowed = evaluateMcpWriteSafety(
      'import_transport',
      { transportNumber: 'DEVK900001' },
      policy,
    );
    assert.equal(allowed?.decision, 'allow');
  });

  it('discards empty comma-separated import transport members', () => {
    const decision = evaluateMcpWriteSafety(
      'import_transport',
      { transportNumber: 'DEVK900001,' },
      { ...WRITE_OPT_IN, denyTransports: ['DEVK900002'] },
    );
    assert.equal(decision?.decision, 'allow');
  });

  it('continues past empty members to evaluate a denied non-empty transport', () => {
    const decision = evaluateMcpWriteSafety(
      'import_transport',
      { transportNumber: ',DEVK900002' },
      { ...WRITE_OPT_IN, denyTransports: ['DEVK900002'] },
    );
    assert.equal(decision?.decision, 'deny');
    assert.equal(decision?.reasonCode, 'WRITE_SAFETY_TRANSPORT_DENIED');
  });

  it('does not treat malformed-only comma input as a valid empty transport scope', () => {
    const decision = evaluateMcpWriteSafety(
      'import_transport',
      { transportNumber: ',' },
      { ...WRITE_OPT_IN, allowTransports: ['DEVK900001'] },
    );
    assert.equal(decision?.decision, 'deny');
    assert.equal(decision?.reasonCode, 'WRITE_SAFETY_TRANSPORT_NOT_ALLOWED');
  });

  it('evaluates qualified ATC nested object types using their runtime base type', () => {
    const policy: WriteSafetyPolicy = {
      ...WRITE_OPT_IN,
      allowExternalSideEffects: true,
      denyObjectTypes: ['CLAS'],
    };

    for (const [operation, args] of [
      [
        'atc_run',
        {
          scope: {
            kind: 'objects',
            objects: [{ objectType: 'CLAS/OO', objectName: 'ZCL_TARGET' }],
          },
        },
      ],
      [
        'sap_quality',
        {
          action: 'atc_run',
          scope: {
            kind: 'objects',
            objects: [{ objectType: 'CLAS/OO', objectName: 'ZCL_TARGET' }],
          },
        },
      ],
    ] as const) {
      const decision = evaluateMcpWriteSafety(operation, args, policy);
      assert.equal(decision?.decision, 'deny', operation);
      assert.equal(decision?.reasonCode, 'WRITE_SAFETY_OBJECT_TYPE_DENIED');
    }
  });

  it('evaluates qualified AUnit types using their runtime base type', () => {
    const policy: WriteSafetyPolicy = {
      ...WRITE_OPT_IN,
      allowExternalSideEffects: true,
      denyObjectTypes: ['CLAS'],
    };

    for (const [operation, args] of [
      ['run_unit_tests', { objectType: 'CLAS/OO', objectName: 'ZCL_TARGET' }],
      [
        'sap_quality',
        {
          action: 'unit_tests',
          objectType: 'CLAS/OO',
          objectName: 'ZCL_TARGET',
        },
      ],
    ] as const) {
      const decision = evaluateMcpWriteSafety(operation, args, policy);
      assert.equal(decision?.decision, 'deny', operation);
      assert.equal(decision?.reasonCode, 'WRITE_SAFETY_OBJECT_TYPE_DENIED');
    }
  });

  it('normalizes qualified object types for runtime-resolved write operations', () => {
    const policy: WriteSafetyPolicy = {
      ...WRITE_OPT_IN,
      allowDestructiveDelete: true,
      denyObjectTypes: ['INTF'],
    };
    for (const operation of [
      'update_source',
      'sap_write',
      'delete_object',
      'import_object',
    ] as const) {
      const decision = evaluateMcpWriteSafety(
        operation,
        {
          ...(operation === 'sap_write' ? { action: 'update_source' } : {}),
          objectType: 'INTF/OO',
          objectName: 'ZIF_TARGET',
        },
        policy,
      );
      assert.equal(decision?.decision, 'deny', operation);
      assert.equal(decision?.reasonCode, 'WRITE_SAFETY_OBJECT_TYPE_DENIED');
    }
  });

  it('lets strict unknown mode deny uninventoryed catalogued reads', () => {
    const defaultMode = evaluateMcpWriteSafety('cts_transport_objects', {}, {});
    assert.equal(defaultMode?.decision, 'allow');
    assert.equal(defaultMode?.unknownOperation, true);
    const strict = evaluateMcpWriteSafety(
      'cts_transport_objects',
      {},
      { unknownOperations: 'deny' },
    );
    assert.equal(strict?.decision, 'deny');
    assert.equal(strict?.reasonCode, 'WRITE_SAFETY_UNKNOWN_OPERATION_DENIED');
  });

  it('fails closed for unknown and dynamic-shaped operations', () => {
    const unknown = evaluateMcpWriteSafety('execute_custom_plugin', {}, {});
    assert.equal(unknown?.decision, 'deny');
    assert.equal(unknown?.reasonCode, 'WRITE_SAFETY_UNKNOWN_OPERATION_DENIED');
    assert.equal(unknown?.unknownOperation, true);

    const dynamic = evaluateMcpWriteSafety('call_rfc', {}, WRITE_OPT_IN);
    assert.equal(dynamic?.decision, 'deny');
    assert.equal(
      dynamic?.reasonCode,
      'WRITE_SAFETY_EXTERNAL_SIDE_EFFECTS_NOT_ENABLED',
    );
    assert.equal(dynamic?.unknownOperation, false);
  });
});

describe('MCP write-safety environment configuration', () => {
  it('defaults to read-only with writes disabled', () => {
    const policy = writeSafetyPolicyFromEnv({});
    assert.equal(policy.readOnly, true);
    assert.equal(policy.allowWrites, false);
  });

  it('treats allowWrites as the explicit opt-in that clears default read-only posture', () => {
    const policy = writeSafetyPolicyFromEnv({
      [MCP_WRITE_SAFETY_ENV.allowWrites]: '1',
      [MCP_WRITE_SAFETY_ENV.allowActivation]: 'true',
      [MCP_WRITE_SAFETY_ENV.allowObjectTypes]: 'CLAS, INTF',
    });
    assert.equal(policy.readOnly, false);
    assert.equal(policy.allowWrites, true);
    assert.equal(policy.allowActivation, true);
    assert.deepEqual(policy.allowObjectTypes, ['CLAS', 'INTF']);
  });

  it('fails loudly for invalid booleans, modes, conflicts, and malformed scopes', () => {
    assert.throws(
      () =>
        writeSafetyPolicyFromEnv({
          [MCP_WRITE_SAFETY_ENV.allowWrites]: 'sometimes',
        }),
      /must be a boolean/,
    );
    assert.throws(
      () =>
        writeSafetyPolicyFromEnv({
          [MCP_WRITE_SAFETY_ENV.unknownOperations]: 'allow',
        }),
      /must be "deny-unless-read-shaped" or "deny"/,
    );
    assert.throws(
      () =>
        writeSafetyPolicyFromEnv({
          [MCP_WRITE_SAFETY_ENV.allowWrites]: 'true',
          [MCP_WRITE_SAFETY_ENV.readOnly]: 'true',
        }),
      /conflicts/,
    );
    assert.throws(
      () =>
        writeSafetyPolicyFromEnv({
          [MCP_WRITE_SAFETY_ENV.allowPackagePatterns]: 'Z**',
        }),
      /wildcard/i,
    );
    assert.throws(
      () =>
        writeSafetyPolicyFromEnv({
          [MCP_WRITE_SAFETY_ENV.allowObjectTypes]: 'CLAS,,INTF',
        }),
      /without empty entries/,
    );
    assert.throws(
      () =>
        createMcpServer({
          // Write-safety inventory tests exercise fine-grained tools
          // through the explicit advanced full surface.
          toolSurface: 'full',
          writeSafetyPolicy: { allowPackagePatterns: ['Z**'] },
        }),
      /wildcard/i,
    );
  });

  it('parses exact deny-action rules from the MCP environment', () => {
    const policy = writeSafetyPolicyFromEnv({
      [MCP_WRITE_SAFETY_ENV.denyActions]:
        'sap_write.delete_object, sap_admin.gcts_*',
    });
    assert.deepEqual(policy.denyActions, [
      'sap_write.delete_object',
      'sap_admin.gcts_*',
    ]);
  });

  it('rejects empty and malformed MCP deny-action env entries', () => {
    assert.throws(
      () =>
        writeSafetyPolicyFromEnv({
          [MCP_WRITE_SAFETY_ENV.denyActions]:
            'sap_write.delete_object,,sap_read.source',
        }),
      /without empty entries/,
    );
    assert.throws(
      () =>
        writeSafetyPolicyFromEnv({
          [MCP_WRITE_SAFETY_ENV.denyActions]: 'sap_*write.delete_object',
        }),
      /operation segment/,
    );
    assert.throws(
      () =>
        writeSafetyPolicyFromEnv({
          [MCP_WRITE_SAFETY_ENV.denyActions]: 'sap_write.delete*_object',
        }),
      /final action character/,
    );
  });

  it('fails fast for MCP deny-action catalogue typos and invalid static action qualifiers', () => {
    assert.throws(
      () =>
        writeSafetyPolicyFromEnv({
          [MCP_WRITE_SAFETY_ENV.denyActions]: 'sap_write.delete_objct',
        }),
      /does not match any declared action/,
    );
    assert.throws(
      () =>
        writeSafetyPolicyFromEnv({
          [MCP_WRITE_SAFETY_ENV.denyActions]: 'sap_admin.gcts_missing_*',
        }),
      /does not match any declared action/,
    );
    assert.throws(
      () =>
        writeSafetyPolicyFromEnv({
          [MCP_WRITE_SAFETY_ENV.denyActions]: 'update_source.some_action',
        }),
      /no dynamic action catalogue/,
    );
    assert.throws(
      () =>
        writeSafetyPolicyFromEnv({
          [MCP_WRITE_SAFETY_ENV.denyActions]: 'missing_tool.delete_object',
        }),
      /not present in MCP_TOOL_SCOPE_CATALOGUE/,
    );
    assert.throws(
      () =>
        createMcpServer({
          toolSurface: 'facade',
          writeSafetyPolicy: { denyActions: ['sap_write.delete_objct'] },
        }),
      /does not match any declared action/,
    );
  });
});
