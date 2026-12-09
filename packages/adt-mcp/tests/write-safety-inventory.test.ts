import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  WRITE_SAFETY_MUTATION_INVENTORY,
  findWriteSafetyBinding,
  findWriteSafetyOperations,
} from '@abapify/adt-services';
import { registerTools } from '../src/lib/tools/index.js';
import { MCP_TOOL_SCOPE_CATALOGUE } from '../src/lib/tools/scope-catalogue.js';
import type { ToolContext } from '../src/lib/types.js';

class CapturingServer {
  readonly names: string[] = [];

  tool(...args: unknown[]): void {
    const name = args[0];
    assert.strictEqual(typeof name, 'string');
    this.names.push(name);
  }

  registerTool(name: string): void {
    assert.strictEqual(typeof name, 'string');
    this.names.push(name);
  }
}

function captureRegisteredToolNames(): readonly string[] {
  const server = new CapturingServer();
  const context: ToolContext = {
    getClient() {
      throw new Error('registration capture must not construct SAP clients');
    },
  };
  registerTools(server as unknown as McpServer, context, undefined, 'both');
  return server.names;
}

test('every registered MCP tool is represented in the operation-class catalogue', () => {
  for (const name of captureRegisteredToolNames()) {
    assert.ok(
      name in MCP_TOOL_SCOPE_CATALOGUE,
      `${name} is registered but missing from MCP_TOOL_SCOPE_CATALOGUE`,
    );
  }
});

test('every write/safe_execute MCP scope-catalogue operation has mutation inventory coverage', () => {
  const registered = new Set(captureRegisteredToolNames());

  for (const [name, scope] of Object.entries(MCP_TOOL_SCOPE_CATALOGUE)) {
    assert.ok(registered.has(name), `${name} is catalogued but not registered`);

    if ('actionClasses' in scope) {
      for (const [action, operationClass] of Object.entries(
        scope.actionClasses,
      )) {
        if (operationClass === 'write' || operationClass === 'safe_execute') {
          const entry = findWriteSafetyBinding('mcp', name, action);
          assert.ok(
            entry,
            `${name} action ${action} is ${operationClass} but has no write-safety entry`,
          );
          assert.notStrictEqual(entry.riskClass, 'read');
        }
      }
      continue;
    }

    if (
      scope.operationClass === 'write' ||
      scope.operationClass === 'safe_execute'
    ) {
      const matches = findWriteSafetyOperations('mcp', name);
      assert.ok(
        matches.length > 0,
        `${name} is ${scope.operationClass} but has no write-safety entry`,
      );
      for (const entry of matches) {
        assert.notStrictEqual(entry.riskClass, 'read');
      }
    }
  }
});

test('every MCP surface binding in the inventory names an actually registered tool', () => {
  const registered = new Set(captureRegisteredToolNames());
  const inventoryMcpNames = new Set(
    WRITE_SAFETY_MUTATION_INVENTORY.entries.flatMap((entry) =>
      entry.surfaceBindings
        .filter((binding) => binding.surface === 'mcp')
        .map((binding) => binding.operation),
    ),
  );

  for (const name of inventoryMcpNames) {
    assert.ok(
      registered.has(name),
      `${name} is inventoried but not registered`,
    );
  }
});

test('session lifecycle mutations remain visible even when the coarse catalogue treats them as read', () => {
  for (const name of ['sap_connect', 'sap_disconnect'] as const) {
    const [entry] = findWriteSafetyOperations('mcp', name);
    assert.ok(entry, `${name} must be in the mutation inventory`);
    assert.strictEqual(entry.riskClass, 'write');
    assert.strictEqual(entry.mutationKind, 'local_state');
  }

  const connect = findWriteSafetyBinding('mcp', 'sap_admin', 'connect');
  assert.ok(connect, 'sap_admin/connect must use the session inventory');
  assert.strictEqual(connect.id, 'sap.session.connect');
  assert.strictEqual(connect.riskClass, 'write');
  assert.strictEqual(connect.mutationKind, 'local_state');

  const disconnect = findWriteSafetyBinding('mcp', 'sap_admin', 'disconnect');
  assert.ok(disconnect, 'sap_admin/disconnect must use the session inventory');
  assert.strictEqual(disconnect.id, 'sap.session.disconnect');
  assert.strictEqual(disconnect.riskClass, 'write');
  assert.strictEqual(disconnect.mutationKind, 'local_state');
});

test('sap_admin FLP, certificate, and non-config gCTS actions use exact read inventory with shared implementation evidence', () => {
  const cases = [
    ['flp_list_catalogs', 'packages/adt-mcp/src/lib/tools/flp-operations.ts'],
    ['flp_list_groups', 'packages/adt-mcp/src/lib/tools/flp-operations.ts'],
    ['flp_list_tiles', 'packages/adt-mcp/src/lib/tools/flp-operations.ts'],
    ['flp_get_tile', 'packages/adt-mcp/src/lib/tools/flp-operations.ts'],
    [
      'certificates_list_pses',
      'packages/adt-mcp/src/lib/tools/certificate-operations.ts',
    ],
    [
      'certificates_list',
      'packages/adt-mcp/src/lib/tools/certificate-operations.ts',
    ],
    ['gcts_list_repos', 'packages/adt-mcp/src/lib/tools/gcts-operations.ts'],
    ['gcts_get_repo', 'packages/adt-mcp/src/lib/tools/gcts-operations.ts'],
    ['gcts_list_branches', 'packages/adt-mcp/src/lib/tools/gcts-operations.ts'],
    ['gcts_log', 'packages/adt-mcp/src/lib/tools/gcts-operations.ts'],
  ] as const;
  for (const [action, implementationFile] of cases) {
    const entry = findWriteSafetyBinding('mcp', 'sap_admin', action);
    assert.ok(entry, `sap_admin/${action} must have exact inventory evidence`);
    assert.strictEqual(entry.id, 'control.read.mcp_admin_facade');
    assert.strictEqual(entry.riskClass, 'read');
    assert.strictEqual(entry.mutationKind, 'none');
    assert.ok(
      entry.evidence.some(
        (evidence) =>
          evidence.file === implementationFile &&
          evidence.symbol.startsWith('execute'),
      ),
      `sap_admin/${action} inventory must evidence the shared operation implementation`,
    );
  }
});

test('sap_admin gCTS config reads use the existing mixed-action read inventory with exact facade bindings', () => {
  const entry = findWriteSafetyBinding('mcp', 'sap_admin', 'gcts_config_get');
  assert.ok(
    entry,
    'sap_admin/gcts_config_get must have exact inventory evidence',
  );
  assert.strictEqual(entry.id, 'control.read.gcts_config');
  assert.strictEqual(entry.riskClass, 'read');
  assert.strictEqual(entry.mutationKind, 'none');

  for (const action of ['gcts_config_get', 'gcts_config_list'] as const) {
    const exact = findWriteSafetyBinding('mcp', 'sap_admin', action);
    assert.ok(exact, `sap_admin/${action} must have exact inventory evidence`);
    assert.strictEqual(exact.id, 'control.read.gcts_config');
    assert.ok(
      exact.surfaceBindings.some(
        (binding) =>
          binding.surface === 'mcp' &&
          binding.operation === 'sap_admin' &&
          binding.action === action,
      ),
      `sap_admin/${action} must be an exact facade binding`,
    );
  }

  for (const action of ['get', 'list'] as const) {
    const fine = findWriteSafetyBinding('mcp', 'gcts_config', action);
    assert.strictEqual(
      fine?.id,
      'control.read.gcts_config',
      `fine-grained gcts_config/${action} must remain on the same read identity`,
    );
  }

  assert.ok(
    entry.evidence.some(
      (evidence) =>
        evidence.file === 'packages/adt-mcp/src/lib/tools/gcts-operations.ts' &&
        evidence.symbol === 'executeGctsConfig',
    ),
    'control.read.gcts_config inventory must evidence the shared mixed-action implementation',
  );
  assert.ok(
    entry.evidence.some(
      (evidence) =>
        evidence.file === 'packages/adt-mcp/src/lib/tools/sap-admin.ts' &&
        evidence.symbol === 'executeAdminGctsConfigGet',
    ),
    'control.read.gcts_config inventory must evidence the facade get adapter',
  );
  assert.ok(
    entry.evidence.some(
      (evidence) =>
        evidence.file === 'packages/adt-mcp/src/lib/tools/sap-admin.ts' &&
        evidence.symbol === 'executeAdminGctsConfigList',
    ),
    'control.read.gcts_config inventory must evidence the facade list adapter',
  );
});

test('sap_admin gCTS config mutations use the existing exact write inventory with shared operation and facade evidence', () => {
  const entry = findWriteSafetyBinding('mcp', 'sap_admin', 'gcts_config_set');
  assert.ok(
    entry,
    'sap_admin/gcts_config_set must have exact inventory evidence',
  );
  assert.strictEqual(entry.id, 'sap.gcts.config.write');
  assert.strictEqual(entry.riskClass, 'write');
  assert.strictEqual(entry.mutationKind, 'configure');

  for (const action of ['gcts_config_set', 'gcts_config_unset'] as const) {
    const exact = findWriteSafetyBinding('mcp', 'sap_admin', action);
    assert.ok(exact, `sap_admin/${action} must have exact inventory evidence`);
    assert.strictEqual(exact.id, 'sap.gcts.config.write');
    assert.ok(
      exact.surfaceBindings.some(
        (binding) =>
          binding.surface === 'mcp' &&
          binding.operation === 'sap_admin' &&
          binding.action === action,
      ),
      `sap_admin/${action} must be an exact facade binding`,
    );
  }

  for (const action of ['set', 'unset'] as const) {
    const fine = findWriteSafetyBinding('mcp', 'gcts_config', action);
    assert.strictEqual(
      fine?.id,
      'sap.gcts.config.write',
      `fine-grained gcts_config/${action} must remain on the same write identity`,
    );
  }

  for (const cliAction of ['set', 'unset', 'delete'] as const) {
    const cli = findWriteSafetyBinding('cli', 'gcts config', cliAction);
    assert.strictEqual(
      cli?.id,
      'sap.gcts.config.write',
      `CLI gcts config/${cliAction} must remain on the same write identity`,
    );
  }

  assert.ok(
    entry.evidence.some(
      (evidence) =>
        evidence.file === 'packages/adt-mcp/src/lib/tools/gcts-operations.ts' &&
        evidence.symbol === 'executeGctsConfig',
    ),
    'sap.gcts.config.write inventory must evidence the shared mixed-action implementation',
  );
  for (const symbol of [
    'executeAdminGctsConfigSet',
    'executeAdminGctsConfigUnset',
  ] as const) {
    assert.ok(
      entry.evidence.some(
        (evidence) =>
          evidence.file === 'packages/adt-mcp/src/lib/tools/sap-admin.ts' &&
          evidence.symbol === symbol,
      ),
      `sap.gcts.config.write inventory must evidence facade adapter ${symbol}`,
    );
  }
});

test('sap_admin gCTS branch mutations use the existing exact transport-mutation inventory with shared operation and facade evidence', () => {
  const actions = [
    'gcts_create_branch',
    'gcts_checkout_branch',
    'gcts_switch_branch',
  ] as const;
  const entry = findWriteSafetyBinding('mcp', 'sap_admin', actions[0]);
  assert.ok(entry, 'sap_admin/gcts_create_branch must have inventory evidence');
  assert.strictEqual(entry.id, 'sap.gcts.branch.write');
  assert.strictEqual(entry.riskClass, 'transport_mutation');
  assert.strictEqual(entry.mutationKind, 'branch_mutation');

  for (const action of actions) {
    const exact = findWriteSafetyBinding('mcp', 'sap_admin', action);
    assert.ok(exact, `sap_admin/${action} must have exact inventory evidence`);
    assert.strictEqual(exact.id, 'sap.gcts.branch.write');
    assert.strictEqual(exact.riskClass, 'transport_mutation');
    assert.ok(
      exact.surfaceBindings.some(
        (binding) =>
          binding.surface === 'mcp' &&
          binding.operation === 'sap_admin' &&
          binding.action === action,
      ),
      `sap_admin/${action} must be an exact facade binding`,
    );
  }

  for (const fineTool of actions) {
    const fine = findWriteSafetyBinding('mcp', fineTool);
    assert.strictEqual(
      fine?.id,
      'sap.gcts.branch.write',
      `fine-grained ${fineTool} must remain on the same transport-mutation identity`,
    );
  }
  for (const cliCommand of [
    'gcts branch create',
    'gcts branch switch',
    'gcts repo checkout',
  ] as const) {
    const cli = findWriteSafetyBinding('cli', cliCommand);
    assert.strictEqual(
      cli?.id,
      'sap.gcts.branch.write',
      `CLI ${cliCommand} must remain on the same transport-mutation identity`,
    );
  }

  for (const symbol of [
    'executeGctsCreateBranch',
    'executeGctsCheckoutBranch',
    'executeGctsSwitchBranch',
  ] as const) {
    assert.ok(
      entry.evidence.some(
        (evidence) =>
          evidence.file ===
            'packages/adt-mcp/src/lib/tools/gcts-operations.ts' &&
          evidence.symbol === symbol,
      ),
      `sap.gcts.branch.write inventory must evidence shared operation ${symbol}`,
    );
  }
  for (const symbol of [
    'executeAdminGctsCreateBranch',
    'executeAdminGctsCheckoutBranch',
    'executeAdminGctsSwitchBranch',
  ] as const) {
    assert.ok(
      entry.evidence.some(
        (evidence) =>
          evidence.file === 'packages/adt-mcp/src/lib/tools/sap-admin.ts' &&
          evidence.symbol === symbol,
      ),
      `sap.gcts.branch.write inventory must evidence facade adapter ${symbol}`,
    );
  }
  assert.match(
    entry.notes ?? '',
    /ancillary-service invocation input/u,
    'inventory notes must truthfully document the ancillary-input evidence boundary',
  );
});

test('sap_admin gCTS repository mutations use existing exact transport-mutation inventory identities with shared operation and facade evidence', () => {
  const cases = [
    [
      'gcts_create_repo',
      'sap.gcts.repository.create',
      'create',
      'executeGctsCreateRepo',
      'executeAdminGctsCreateRepo',
      'gcts_create_repo',
      'gcts repo create',
    ],
    [
      'gcts_clone_repo',
      'sap.gcts.repository.clone',
      'repository_sync',
      'executeGctsCloneRepo',
      'executeAdminGctsCloneRepo',
      'gcts_clone_repo',
      'gcts repo clone',
    ],
    [
      'gcts_pull',
      'sap.gcts.repository.pull',
      'repository_sync',
      'executeGctsPull',
      'executeAdminGctsPull',
      'gcts_pull',
      'gcts repo pull',
    ],
  ] as const;

  for (const [
    action,
    id,
    mutationKind,
    operationSymbol,
    facadeSymbol,
    fineTool,
    cliCommand,
  ] of cases) {
    const entry = findWriteSafetyBinding('mcp', 'sap_admin', action);
    assert.ok(entry, `sap_admin/${action} must have exact inventory evidence`);
    assert.strictEqual(entry.id, id);
    assert.strictEqual(entry.riskClass, 'transport_mutation');
    assert.strictEqual(entry.mutationKind, mutationKind);
    assert.ok(
      entry.surfaceBindings.some(
        (binding) =>
          binding.surface === 'mcp' &&
          binding.operation === 'sap_admin' &&
          binding.action === action,
      ),
      `sap_admin/${action} must be an exact facade binding`,
    );
    assert.strictEqual(
      findWriteSafetyBinding('mcp', fineTool)?.id,
      id,
      `fine-grained ${fineTool} must remain on the same transport-mutation identity`,
    );
    assert.strictEqual(
      findWriteSafetyBinding('cli', cliCommand)?.id,
      id,
      `CLI ${cliCommand} must remain on the same transport-mutation identity`,
    );
    assert.ok(
      entry.evidence.some(
        (evidence) =>
          evidence.file ===
            'packages/adt-mcp/src/lib/tools/gcts-operations.ts' &&
          evidence.symbol === operationSymbol,
      ),
      `${id} inventory must evidence shared operation ${operationSymbol}`,
    );
    assert.ok(
      entry.evidence.some(
        (evidence) =>
          evidence.file === 'packages/adt-mcp/src/lib/tools/sap-admin.ts' &&
          evidence.symbol === facadeSymbol,
      ),
      `${id} inventory must evidence facade adapter ${facadeSymbol}`,
    );
    assert.match(
      entry.notes ?? '',
      /ancillary-service invocation input/u,
      `${id} inventory notes must truthfully document the ancillary-input evidence boundary`,
    );
  }

  const create = findWriteSafetyBinding('mcp', 'sap_admin', 'gcts_create_repo');
  assert.match(
    create?.notes ?? '',
    /vcsToken is secret-sensitive and is excluded from write-safety and audit input evidence/u,
    'repository-create inventory notes must truthfully document the secret evidence boundary',
  );
});

test('sap_admin gCTS delete and commit use existing exact granular inventory identities with shared operation and facade evidence', () => {
  const cases = [
    [
      'gcts_delete_repo',
      'sap.gcts.repository.delete',
      'destructive_delete',
      'delete',
      'executeGctsDeleteRepo',
      'executeAdminGctsDeleteRepo',
      'gcts_delete_repo',
      'gcts repo delete',
    ],
    [
      'gcts_commit',
      'sap.gcts.commit',
      'external_side_effects',
      'repository_sync',
      'executeGctsCommit',
      'executeAdminGctsCommit',
      'gcts_commit',
      'gcts commit',
    ],
  ] as const;

  for (const [
    action,
    id,
    riskClass,
    mutationKind,
    operationSymbol,
    facadeSymbol,
    fineTool,
    cliCommand,
  ] of cases) {
    const entry = findWriteSafetyBinding('mcp', 'sap_admin', action);
    assert.ok(entry, `sap_admin/${action} must have exact inventory evidence`);
    assert.strictEqual(entry.id, id);
    assert.strictEqual(entry.riskClass, riskClass);
    assert.strictEqual(entry.mutationKind, mutationKind);
    assert.ok(
      entry.surfaceBindings.some(
        (binding) =>
          binding.surface === 'mcp' &&
          binding.operation === 'sap_admin' &&
          binding.action === action,
      ),
      `sap_admin/${action} must be an exact facade binding`,
    );
    assert.strictEqual(
      findWriteSafetyBinding('mcp', fineTool)?.id,
      id,
      `fine-grained ${fineTool} must remain on the same inventory identity`,
    );
    assert.strictEqual(
      findWriteSafetyBinding('cli', cliCommand)?.id,
      id,
      `CLI ${cliCommand} must remain on the same inventory identity`,
    );
    assert.ok(
      entry.evidence.some(
        (evidence) =>
          evidence.file ===
            'packages/adt-mcp/src/lib/tools/gcts-operations.ts' &&
          evidence.symbol === operationSymbol,
      ),
      `${id} inventory must evidence shared operation ${operationSymbol}`,
    );
    assert.ok(
      entry.evidence.some(
        (evidence) =>
          evidence.file === 'packages/adt-mcp/src/lib/tools/sap-admin.ts' &&
          evidence.symbol === facadeSymbol,
      ),
      `${id} inventory must evidence facade adapter ${facadeSymbol}`,
    );
    assert.match(
      entry.notes ?? '',
      /exact typed alias/u,
      `${id} inventory notes must truthfully document exact facade aliasing`,
    );
  }

  const deleteEntry = findWriteSafetyBinding(
    'mcp',
    'sap_admin',
    'gcts_delete_repo',
  );
  assert.match(
    deleteEntry?.notes ?? '',
    /rid is ancillary-service invocation input/u,
    'delete inventory notes must document that rid is not object/package/transport evidence',
  );
  const commitEntry = findWriteSafetyBinding('mcp', 'sap_admin', 'gcts_commit');
  assert.match(
    commitEntry?.notes ?? '',
    /corrnr is exact transport evidence/u,
    'commit inventory notes must document exact transport evidence',
  );
  assert.match(
    commitEntry?.notes ?? '',
    /devc \?\? rid/u,
    'commit inventory notes must document exact no-corrnr package evidence',
  );
  assert.match(
    commitEntry?.notes ?? '',
    /message and description are commit metadata/u,
    'commit inventory notes must document metadata exclusion from evidence',
  );
});

test('fine and facade gCTS push/branch-delete use existing exact granular inventory identities with shared operation and facade evidence', () => {
  const cases = [
    [
      'gcts_push',
      'sap.gcts.repository.push',
      'external_side_effects',
      'repository_sync',
      'executeGctsPush',
      'executeAdminGctsPush',
      'gcts_push',
      'gcts repo push',
    ],
    [
      'gcts_delete_branch',
      'sap.gcts.branch.delete',
      'destructive_delete',
      'delete',
      'executeGctsDeleteBranch',
      'executeAdminGctsDeleteBranch',
      'gcts_delete_branch',
      'gcts branch delete',
    ],
  ] as const;

  for (const [
    action,
    id,
    riskClass,
    mutationKind,
    operationSymbol,
    facadeSymbol,
    fineTool,
    cliCommand,
  ] of cases) {
    const entry = findWriteSafetyBinding('mcp', 'sap_admin', action);
    assert.ok(entry, `sap_admin/${action} must have exact inventory evidence`);
    assert.strictEqual(entry.id, id);
    assert.strictEqual(entry.riskClass, riskClass);
    assert.strictEqual(entry.mutationKind, mutationKind);
    assert.ok(
      entry.surfaceBindings.some(
        (binding) =>
          binding.surface === 'mcp' &&
          binding.operation === 'sap_admin' &&
          binding.action === action,
      ),
      `sap_admin/${action} must be an exact facade binding`,
    );
    assert.strictEqual(
      findWriteSafetyBinding('mcp', fineTool)?.id,
      id,
      `fine-grained ${fineTool} must remain on the same inventory identity`,
    );
    assert.strictEqual(
      findWriteSafetyBinding('cli', cliCommand)?.id,
      id,
      `CLI ${cliCommand} must remain on the same inventory identity`,
    );
    for (const [file, symbol] of [
      ['packages/adt-mcp/src/lib/tools/gcts-operations.ts', operationSymbol],
      ['packages/adt-mcp/src/lib/tools/sap-admin.ts', facadeSymbol],
    ] as const) {
      assert.ok(
        entry.evidence.some(
          (evidence) => evidence.file === file && evidence.symbol === symbol,
        ),
        `${id} inventory must evidence ${symbol}`,
      );
    }
    assert.match(
      entry.notes ?? '',
      /exact typed alias/u,
      `${id} inventory notes must truthfully document exact facade aliasing`,
    );
    assert.match(
      entry.notes ?? '',
      /ancillary-service invocation input/u,
      `${id} inventory notes must document the ancillary-input evidence boundary`,
    );
    assert.doesNotMatch(
      entry.notes ?? '',
      /CLI-only/u,
      `${id} inventory notes must not claim CLI-only after MCP bindings exist`,
    );
  }
});

test('sap_admin rfc uses the existing exact external invocation inventory with shared implementation evidence', () => {
  const entry = findWriteSafetyBinding('mcp', 'sap_admin', 'rfc');
  assert.ok(entry, 'sap_admin/rfc must have exact inventory evidence');
  assert.strictEqual(entry.id, 'sap.execution.rfc_call');
  assert.strictEqual(entry.riskClass, 'external_side_effects');
  assert.strictEqual(entry.mutationKind, 'external_call');
  assert.ok(
    entry.surfaceBindings.some(
      (binding) =>
        binding.surface === 'mcp' &&
        binding.operation === 'sap_admin' &&
        binding.action === 'rfc',
    ),
    'sap_admin/rfc must be an exact facade binding',
  );
  assert.ok(
    entry.surfaceBindings.some(
      (binding) =>
        binding.surface === 'mcp' && binding.operation === 'call_rfc',
    ),
    'fine-grained call_rfc binding must remain on the same inventory identity',
  );
  assert.ok(
    entry.evidence.some(
      (evidence) =>
        evidence.file === 'packages/adt-mcp/src/lib/tools/rfc-operations.ts' &&
        evidence.symbol === 'executeRfcCall',
    ),
    'sap.execution.rfc_call inventory must evidence the shared RFC operation implementation',
  );
});

test('sap_admin certificate mutations use existing exact inventory identities with shared implementation evidence', () => {
  const cases = [
    [
      'certificates_upload',
      'sap.strust.certificate.write',
      'write',
      'upsert',
      'executeUploadCertificateMutation',
    ],
    [
      'certificates_delete',
      'sap.strust.certificate.delete',
      'destructive_delete',
      'delete',
      'executeDeleteCertificateMutation',
    ],
  ] as const;

  for (const [action, id, riskClass, mutationKind, symbol] of cases) {
    const entry = findWriteSafetyBinding('mcp', 'sap_admin', action);
    assert.ok(entry, `sap_admin/${action} must have exact inventory evidence`);
    assert.strictEqual(entry.id, id);
    assert.strictEqual(entry.riskClass, riskClass);
    assert.strictEqual(entry.mutationKind, mutationKind);
    assert.ok(
      entry.surfaceBindings.some(
        (binding) =>
          binding.surface === 'mcp' &&
          binding.operation === 'sap_admin' &&
          binding.action === action,
      ),
      `sap_admin/${action} must be an exact facade binding`,
    );
    assert.ok(
      entry.evidence.some(
        (evidence) =>
          evidence.file ===
            'packages/adt-mcp/src/lib/tools/certificate-operations.ts' &&
          evidence.symbol === symbol,
      ),
      `${id} inventory must evidence the shared mutation implementation`,
    );
  }
});
