import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { projectWriteSafetyDeniedToolListEntries } from '../src/lib/tools/write-safety-projection';

type TestToolEntry = {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
};

function entry(name: string, actions?: readonly string[]): TestToolEntry {
  return {
    name,
    description: `${name} test entry`,
    inputSchema: {
      type: 'object',
      properties: {
        ...(actions
          ? {
              action: {
                type: 'string',
                enum: [...actions],
              },
            }
          : {}),
      },
    },
  };
}

const SAP_WRITE_ACTIONS = [
  'create_object_with_source',
  'update_source',
  'edit_method',
  'delete_object',
  'clone_object',
  'checkin_dry_run',
  'checkin_apply',
] as const;

const SAP_ADMIN_ACTIONS = [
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
] as const;

function projected(
  entries: readonly TestToolEntry[],
  denyActions: readonly string[],
): TestToolEntry[] {
  return projectWriteSafetyDeniedToolListEntries(entries, denyActions);
}

function actionEnum(
  entries: readonly TestToolEntry[],
  name: string,
): readonly string[] | undefined {
  const tool = entries.find((candidate) => candidate.name === name);
  const properties = tool?.inputSchema.properties as
    Record<string, unknown> | undefined;
  const action = properties?.action as Record<string, unknown> | undefined;
  return action?.enum as readonly string[] | undefined;
}

describe('write-safety tools/list projection helper', () => {
  it('hides a fine-grained operation denied by an operation-only rule', () => {
    const result = projected(
      [entry('update_source'), entry('delete_object')],
      ['update_source'],
    );

    assert.deepEqual(
      result.map((tool) => tool.name),
      ['delete_object'],
    );
  });

  it('omits a whole dynamic tool for an operation-only rule', () => {
    const result = projected(
      [entry('sap_write', SAP_WRITE_ACTIONS), entry('delete_object')],
      ['sap_write'],
    );

    assert.deepEqual(
      result.map((tool) => tool.name),
      ['delete_object'],
    );
  });

  it('prunes an exact facade action and preserves surviving enum order', () => {
    const result = projected(
      [entry('sap_write', SAP_WRITE_ACTIONS), entry('delete_object')],
      ['sap_write.delete_object'],
    );

    assert.deepEqual(actionEnum(result, 'sap_write'), [
      'create_object_with_source',
      'update_source',
      'edit_method',
      'clone_object',
      'checkin_dry_run',
      'checkin_apply',
    ]);
    assert.ok(
      result.some((tool) => tool.name === 'delete_object'),
      'the facade-qualified rule must not hide the distinct fine-grained identity',
    );
  });

  it('prunes every action matched by an action-prefix rule only', () => {
    const result = projected(
      [entry('sap_admin', SAP_ADMIN_ACTIONS)],
      ['sap_admin.gcts_*'],
    );

    assert.deepEqual(actionEnum(result, 'sap_admin'), [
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
    ]);
  });

  it('omits a dynamic tool when action rules deny every advertised action', () => {
    const result = projected(
      [entry('gcts_config', ['get', 'set', 'unset', 'list'])],
      ['gcts_config.*'],
    );

    assert.deepEqual(result, []);
  });

  it('projects gcts_config through the same generic dynamic-action mechanism', () => {
    const result = projected(
      [entry('gcts_config', ['get', 'set', 'unset', 'list'])],
      ['gcts_config.set'],
    );

    assert.deepEqual(actionEnum(result, 'gcts_config'), [
      'get',
      'unset',
      'list',
    ]);
  });

  it('returns an equal structure for an empty deny policy', () => {
    const original = [
      entry('update_source'),
      entry('sap_write', SAP_WRITE_ACTIONS),
    ];
    const result = projected(original, []);

    assert.deepEqual(result, original);
    assert.equal(result[0]?.inputSchema, original[0]?.inputSchema);
  });

  it('treats unknown or unregistered operations as deterministic no-ops', () => {
    const original = [entry('update_source')];
    const result = projected(original, [
      'missing_tool',
      'missing_tool.delete_object',
    ]);

    assert.deepEqual(result, original);
  });

  it('does not apply action-qualified rules to static tools', () => {
    const original = [entry('update_source')];
    const result = projected(original, ['update_source.update']);

    assert.deepEqual(result, original);
  });

  it('does not crash or mutate discovery when an embedded dynamic schema is malformed', () => {
    const malformed = {
      name: 'sap_write',
      inputSchema: { type: 'object', properties: {} },
    };
    const result = projected([malformed], ['sap_write.delete_object']);

    assert.deepEqual(result, [malformed]);
  });

  it('does not treat an already-empty action enum as evidence of a matching deny', () => {
    const empty = entry('sap_write', []);
    const result = projected([empty], ['sap_write.delete_object']);

    assert.deepEqual(result, [empty]);
  });
});
