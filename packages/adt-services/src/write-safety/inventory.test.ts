import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  WRITE_SAFETY_INVENTORY_SCHEMA_VERSION,
  WRITE_SAFETY_MUTATION_INVENTORY,
  WRITE_SAFETY_RISK_CLASSES,
  findWriteSafetyBinding,
  findWriteSafetyOperations,
  renderWriteSafetyInventoryReport,
} from './index';

const repoRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../..',
);

describe('write-safety mutation inventory', () => {
  it('exposes a versioned machine-readable contract', () => {
    expect(WRITE_SAFETY_MUTATION_INVENTORY.schemaVersion).toBe(
      WRITE_SAFETY_INVENTORY_SCHEMA_VERSION,
    );
    expect(WRITE_SAFETY_MUTATION_INVENTORY.derivation.method).toBe(
      'checked-source-backed-manifest',
    );
    expect(WRITE_SAFETY_MUTATION_INVENTORY.entries.length).toBeGreaterThan(20);
    expect(WRITE_SAFETY_MUTATION_INVENTORY.riskClasses).toEqual(
      WRITE_SAFETY_RISK_CLASSES,
    );
  });

  it('uses only the closed risk-class vocabulary', () => {
    for (const entry of WRITE_SAFETY_MUTATION_INVENTORY.entries) {
      expect(WRITE_SAFETY_RISK_CLASSES).toContain(entry.riskClass);
    }
  });

  it('has unique stable entry IDs and unambiguous surface bindings', () => {
    const ids = WRITE_SAFETY_MUTATION_INVENTORY.entries.map(
      (entry) => entry.id,
    );
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9_]*)+$/u);
    }

    const bindingKeys = new Set<string>();
    for (const entry of WRITE_SAFETY_MUTATION_INVENTORY.entries) {
      expect(entry.surfaceBindings.length).toBeGreaterThan(0);
      expect(entry.evidence.length).toBeGreaterThan(0);
      for (const binding of entry.surfaceBindings) {
        const key = JSON.stringify([
          binding.surface,
          binding.operation,
          binding.action ?? null,
        ]);
        const isIntentionalCompositeDualBinding =
          (binding.surface === 'mcp' &&
            binding.operation === 'sap_transport' &&
            binding.action === 'create_request_with_task') ||
          (binding.surface === 'mcp' &&
            binding.operation === 'sap_write' &&
            binding.action === 'create_object_with_source') ||
          (binding.surface === 'cli' &&
            binding.operation === 'cts tr create') ||
          (binding.surface === 'sdk' &&
            binding.operation ===
              'CtsTransportCreateRequestService.createRequestWithTask');
        expect(
          bindingKeys.has(key) && !isIntentionalCompositeDualBinding,
          `duplicate surface binding ${key}`,
        ).toBe(false);
        bindingKeys.add(key);
      }
    }
  });

  it('binds only the canonical composite surfaces to both transport mutation identities', () => {
    for (const [surface, operation, action] of [
      ['mcp', 'sap_transport', 'create_request_with_task'],
      ['cli', 'cts tr create', undefined],
    ] as const) {
      const entries = findWriteSafetyOperations(surface, operation, action);
      expect(entries.map((entry) => entry.id).sort()).toEqual([
        'sap.transport.request.create',
        'sap.transport.task.create',
      ]);
    }

    const fineGrainedCreate = findWriteSafetyOperations(
      'mcp',
      'cts_create_transport',
    );
    expect(fineGrainedCreate.map((entry) => entry.id)).toEqual([
      'sap.transport.request.create',
    ]);
    expect(
      fineGrainedCreate.some(
        (entry) => entry.id === 'sap.transport.task.create',
      ),
    ).toBe(false);
  });

  it('binds the create-object-with-source facade composite to both canonical object identities', () => {
    const entries = findWriteSafetyOperations(
      'mcp',
      'sap_write',
      'create_object_with_source',
    );
    expect(entries.map((entry) => entry.id).sort()).toEqual([
      'sap.repository.object.create',
      'sap.repository.object.write',
    ]);

    // The fine-grained creation surface stays bound only to the create
    // identity, and the fine-grained source-write surface only to write.
    expect(
      findWriteSafetyOperations('mcp', 'create_object').map((e) => e.id),
    ).toEqual(['sap.repository.object.create']);
    expect(
      findWriteSafetyOperations('mcp', 'update_source').map((e) => e.id),
    ).toEqual(['sap.repository.object.write']);

    // Other facade write actions are not bound to the create identity.
    for (const action of [
      'update_source',
      'edit_method',
      'checkin_dry_run',
      'checkin_apply',
    ] as const) {
      const matches = findWriteSafetyOperations('mcp', 'sap_write', action);
      expect(
        matches.some((entry) => entry.id === 'sap.repository.object.create'),
        `${action} must not bind the object-create identity`,
      ).toBe(false);
    }
  });

  it('binds verified public SDK object create, delete, and clone service members', () => {
    expect(findWriteSafetyBinding('sdk', 'createAdtObject')?.id).toBe(
      'sap.repository.object.create',
    );
    expect(findWriteSafetyBinding('sdk', 'cloneAdtObject')?.id).toBe(
      'sap.repository.object.clone',
    );
    for (const operation of [
      'deleteAdtObjectTyped',
      'deleteAdtObjectByUri',
    ] as const) {
      expect(findWriteSafetyBinding('sdk', operation)?.id).toBe(
        'sap.repository.object.delete',
      );
    }

    const deleteEntry = findWriteSafetyBinding('sdk', 'deleteAdtObjectByUri');
    expect(
      deleteEntry?.evidence.some(
        (evidence) =>
          evidence.file ===
            'packages/adt-services/src/services/object-deletion/service.ts' &&
          evidence.symbol === 'deleteAdtObjectByUri',
      ),
    ).toBe(true);
  });

  it('keeps evidence references connected to source files and symbols', () => {
    for (const entry of WRITE_SAFETY_MUTATION_INVENTORY.entries) {
      for (const evidence of entry.evidence) {
        const file = resolve(repoRoot, evidence.file);
        expect(existsSync(file), `${entry.id}: missing ${evidence.file}`).toBe(
          true,
        );
        const source = readFileSync(file, 'utf8');
        expect(
          source.includes(evidence.symbol),
          `${entry.id}: ${evidence.file} lacks symbol ${evidence.symbol}`,
        ).toBe(true);
      }
    }
  });

  it('classifies source write and object activation examples', () => {
    const sourceWrite = findWriteSafetyOperations('mcp', 'update_source');
    expect(sourceWrite).toHaveLength(1);
    expect(sourceWrite[0]).toMatchObject({
      id: 'sap.repository.object.write',
      riskClass: 'write',
      mutationKind: 'update',
      objectRelevance: 'direct-input',
      transportRelevance: 'optional-input',
    });

    const cliWrite = findWriteSafetyOperations('cli', 'source put');
    expect(cliWrite[0]?.id).toBe('sap.repository.object.write');

    const activation = findWriteSafetyOperations('mcp', 'activate_object');
    expect(activation[0]).toMatchObject({
      id: 'sap.activation.object',
      riskClass: 'activation',
      mutationKind: 'activate',
    });
    expect(findWriteSafetyOperations('cli', 'class activate')[0]?.id).toBe(
      'sap.activation.object',
    );
    for (const action of ['object', 'objects', 'package'] as const) {
      expect(findWriteSafetyBinding('mcp', 'sap_activate', action)?.id).toBe(
        'sap.activation.object',
      );
    }
  });

  it('classifies transport lifecycle examples and separates destructive delete', () => {
    for (const [operation, id] of [
      ['cts_create_transport', 'sap.transport.request.create'],
      ['cts_update_transport', 'sap.transport.request.update'],
      ['cts_release_transport', 'sap.transport.request.release'],
      ['cts_reassign_transport', 'sap.transport.request.reassign'],
      ['cts_create_task', 'sap.transport.task.create'],
    ] as const) {
      const [entry] = findWriteSafetyOperations('mcp', operation);
      expect(entry?.id).toBe(id);
      expect(entry?.riskClass).toBe('transport_mutation');
    }

    const [deleteEntry] = findWriteSafetyOperations(
      'mcp',
      'cts_delete_transport',
    );
    expect(deleteEntry).toMatchObject({
      id: 'sap.transport.request.delete',
      riskClass: 'destructive_delete',
      mutationKind: 'transport_delete',
      transportRelevance: 'required-input',
    });
  });

  it('classifies destructive object, gCTS, and certificate deletion examples', () => {
    expect(findWriteSafetyOperations('mcp', 'delete_object')[0]).toMatchObject({
      riskClass: 'destructive_delete',
      mutationKind: 'delete',
    });
    expect(
      findWriteSafetyOperations('cli', 'package delete')[0]?.riskClass,
    ).toBe('destructive_delete');
    expect(findWriteSafetyOperations('mcp', 'delete_cert')[0]?.riskClass).toBe(
      'destructive_delete',
    );
    expect(
      findWriteSafetyOperations('mcp', 'gcts_delete_repo')[0]?.riskClass,
    ).toBe('destructive_delete');
  });

  it('classifies external execution and analysis side effects', () => {
    for (const operation of [
      'atc_run',
      'run_unit_tests',
      'run_abap',
      'call_rfc',
    ] as const) {
      const [entry] = findWriteSafetyOperations('mcp', operation);
      expect(entry?.riskClass).toBe('external_side_effects');
      expect(
        entry?.mutationKind === 'execute' ||
          entry?.mutationKind === 'external_call',
      ).toBe(true);
    }
  });

  it('binds facade unit_tests to the same external AUnit execution operation', () => {
    const entry = findWriteSafetyBinding('mcp', 'sap_quality', 'unit_tests');
    expect(entry?.id).toBe('sap.execution.unit_tests');
    expect(entry?.riskClass).toBe('external_side_effects');
    expect(entry?.surfaceBindings).toContainEqual({
      surface: 'mcp',
      operation: 'sap_quality',
      action: 'unit_tests',
    });
    expect(entry?.surfaceBindings).toContainEqual({
      surface: 'mcp',
      operation: 'run_unit_tests',
    });
  });

  it('binds facade atc_run to the same external ATC execution operation', () => {
    const entry = findWriteSafetyBinding('mcp', 'sap_quality', 'atc_run');
    expect(entry?.id).toBe('sap.execution.atc_run');
    expect(entry?.riskClass).toBe('external_side_effects');
    expect(entry?.surfaceBindings).toContainEqual({
      surface: 'mcp',
      operation: 'sap_quality',
      action: 'atc_run',
    });
    expect(entry?.surfaceBindings).toContainEqual({
      surface: 'mcp',
      operation: 'atc_run',
    });
    expect(entry?.surfaceBindings).toContainEqual({
      surface: 'cli',
      operation: 'atc',
      availability: 'dynamic-plugin',
    });
  });

  it('binds facade lint helpers only to exact local read inventory', () => {
    for (const action of ['lint_and_fix', 'list_rules'] as const) {
      const entry = findWriteSafetyBinding('mcp', 'sap_quality', action);
      expect(entry?.id).toBe('control.read.mcp_quality_facade');
      expect(entry?.riskClass).toBe('read');
      expect(entry?.mutationKind).toBe('none');
      expect(entry?.sideEffects).toEqual([]);
      expect(entry?.surfaceBindings).toContainEqual({
        surface: 'mcp',
        operation: 'sap_quality',
        action,
      });
    }

    const externalEntries = WRITE_SAFETY_MUTATION_INVENTORY.entries.filter(
      (entry) =>
        entry.riskClass !== 'read' &&
        entry.surfaceBindings.some(
          (binding) =>
            binding.surface === 'mcp' &&
            binding.operation === 'sap_quality' &&
            (binding.action === 'lint_and_fix' ||
              binding.action === 'list_rules'),
        ),
    );
    expect(externalEntries).toEqual([]);
  });

  it('binds every implemented transport facade read action to exact read inventory', () => {
    for (const action of [
      'inspect_current',
      'list',
      'inspect',
      'objects',
      'metadata',
    ] as const) {
      const entry = findWriteSafetyBinding('mcp', 'sap_transport', action);
      expect(entry?.id).toBe('control.read.mcp_transport_facade');
      expect(entry?.riskClass).toBe('read');
      expect(entry?.mutationKind).toBe('none');
      expect(entry?.sideEffects).toEqual([]);
      expect(entry?.surfaceBindings).toContainEqual({
        surface: 'mcp',
        operation: 'sap_transport',
        action,
      });
    }
    expect(findWriteSafetyBinding('cli', 'cts tr inspect-current')?.id).toBe(
      'control.read.mcp_transport_facade',
    );
  });

  it('binds facade create_task and fine-grained surfaces to one task mutation identity', () => {
    const facade = findWriteSafetyBinding(
      'mcp',
      'sap_transport',
      'create_task',
    );
    expect(facade?.id).toBe('sap.transport.task.create');
    expect(facade?.riskClass).toBe('transport_mutation');
    expect(facade?.mutationKind).toBe('transport_task_create');
    expect(facade?.transportRelevance).toBe('required-input');
    expect(facade?.surfaceBindings).toContainEqual({
      surface: 'mcp',
      operation: 'sap_transport',
      action: 'create_task',
    });

    const fineGrained = findWriteSafetyBinding('mcp', 'cts_create_task');
    const cli = findWriteSafetyBinding('cli', 'cts tr task create');
    expect(fineGrained?.id).toBe(facade?.id);
    expect(cli?.id).toBe(facade?.id);

    const taskEntries = WRITE_SAFETY_MUTATION_INVENTORY.entries.filter(
      (entry) => entry.mutationKind === 'transport_task_create',
    );
    expect(taskEntries.map((entry) => entry.id)).toEqual([
      'sap.transport.task.create',
    ]);
  });

  it('binds facade reassign and fine-grained surfaces to one reassign mutation identity', () => {
    const facade = findWriteSafetyBinding('mcp', 'sap_transport', 'reassign');
    expect(facade?.id).toBe('sap.transport.request.reassign');
    expect(facade?.riskClass).toBe('transport_mutation');
    expect(facade?.mutationKind).toBe('transport_reassign');
    expect(facade?.transportRelevance).toBe('required-input');
    expect(facade?.surfaceBindings).toContainEqual({
      surface: 'mcp',
      operation: 'sap_transport',
      action: 'reassign',
    });

    const fineGrained = findWriteSafetyBinding('mcp', 'cts_reassign_transport');
    const cli = findWriteSafetyBinding('cli', 'cts tr reassign');
    const sdk = findWriteSafetyBinding(
      'sdk',
      'CtsTransportLifecycleService.reassign',
    );
    expect(fineGrained?.id).toBe(facade?.id);
    expect(cli?.id).toBe(facade?.id);
    expect(sdk?.id).toBe(facade?.id);

    const reassignEntries = WRITE_SAFETY_MUTATION_INVENTORY.entries.filter(
      (entry) => entry.mutationKind === 'transport_reassign',
    );
    expect(reassignEntries.map((entry) => entry.id)).toEqual([
      'sap.transport.request.reassign',
    ]);
  });

  it('binds facade delete and existing delete surfaces to one destructive mutation identity', () => {
    const facade = findWriteSafetyBinding('mcp', 'sap_transport', 'delete');
    expect(facade?.id).toBe('sap.transport.request.delete');
    expect(facade?.riskClass).toBe('destructive_delete');
    expect(facade?.mutationKind).toBe('transport_delete');
    expect(facade?.transportRelevance).toBe('required-input');
    expect(facade?.surfaceBindings).toContainEqual({
      surface: 'mcp',
      operation: 'sap_transport',
      action: 'delete',
    });

    const fineGrained = findWriteSafetyBinding('mcp', 'cts_delete_transport');
    const cli = findWriteSafetyBinding('cli', 'cts tr delete');
    const sdk = findWriteSafetyBinding(
      'sdk',
      'CtsTransportLifecycleService.delete',
    );
    expect(fineGrained?.id).toBe(facade?.id);
    expect(cli?.id).toBe(facade?.id);
    expect(sdk?.id).toBe(facade?.id);
    expect(
      facade?.evidence.some(
        (evidence) =>
          evidence.file ===
            'packages/adt-mcp/src/lib/tools/transport-operations.ts' &&
          evidence.symbol === 'executeTransportDelete',
      ),
    ).toBe(true);
    expect(
      facade?.evidence.some(
        (evidence) =>
          evidence.file ===
            'packages/adt-services/src/services/cts/transport-lifecycle.ts' &&
          evidence.symbol === 'delete',
      ),
    ).toBe(true);

    const deleteEntries = WRITE_SAFETY_MUTATION_INVENTORY.entries.filter(
      (entry) => entry.id === 'sap.transport.request.delete',
    );
    expect(deleteEntries).toHaveLength(1);
  });

  it('does not treat actionless bindings as matching a requested action', () => {
    expect(findWriteSafetyOperations('mcp', 'update_source')).not.toHaveLength(
      0,
    );
    expect(
      findWriteSafetyOperations('mcp', 'update_source', 'unexpected-action'),
    ).toEqual([]);
  });

  it('exposes conditional activation risk for source writes', () => {
    const [entry] = findWriteSafetyOperations('mcp', 'update_source');
    expect(entry.conditionalRiskClasses).toContain('activation');
    expect(entry.sideEffects).toContain('local_filesystem');
  });

  it('separates mixed-action configuration reads from writes', () => {
    expect(findWriteSafetyBinding('mcp', 'gcts_config', 'get')?.riskClass).toBe(
      'read',
    );
    expect(findWriteSafetyBinding('mcp', 'gcts_config', 'set')?.riskClass).toBe(
      'write',
    );
    expect(
      findWriteSafetyBinding('mcp', 'gcts_config', 'unset')?.mutationKind,
    ).toBe('configure');
    expect(
      findWriteSafetyBinding('cli', 'gcts config', 'delete')?.mutationKind,
    ).toBe('configure');
    expect(findWriteSafetyBinding('cli', 'cts tree config')?.riskClass).toBe(
      'read',
    );
    expect(
      findWriteSafetyBinding('cli', 'cts tree config', 'edit')?.riskClass,
    ).toBe('write');
  });

  it('records dynamic REST and local operational side effects honestly', () => {
    for (const [operation, id] of [
      ['fetch', 'sap.rest.dynamic_fetch'],
      ['repl', 'sap.rest.interactive_navigator'],
      ['proxy', 'local.proxy.server'],
    ] as const) {
      const [entry] = findWriteSafetyOperations('cli', operation);
      expect(entry?.id).toBe(id);
      expect(entry?.confidence).toBe('partially-inferred');
      expect(entry?.inputDependent ?? entry?.notes).toBeTruthy();
    }
  });

  it('renders a concise human-readable report with derivation boundaries', () => {
    const report = renderWriteSafetyInventoryReport();
    expect(report).toContain('# Write-safety mutation inventory');
    expect(report).toContain('`sap.repository.object.write`');
    expect(report).toContain('## Derivation boundary');
    expect(report).toContain('dynamic plugins');
  });
});
