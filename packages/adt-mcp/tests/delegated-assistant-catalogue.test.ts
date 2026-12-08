import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  isMcpToolAllowed,
  isMcpToolListed,
  MCP_TOOL_SCOPE_CATALOGUE,
  type McpRequestAccess,
} from '../src/lib/tools/scope-catalogue.js';

const access: McpRequestAccess = {
  classes: ['server', 'read'],
  destinationKeys: ['dev'],
};

test('delegated read envelope projects the complete server-owned read catalogue', () => {
  const listed = Object.keys(MCP_TOOL_SCOPE_CATALOGUE)
    .filter((name) => isMcpToolListed(access, name))
    .sort();

  assert.ok(listed.length > 10);
  for (const readTool of [
    'system_info',
    'get_object',
    'find_references',
    'cts_get_transport',
    'sap_read',
    'sap_search',
    'sap_quality',
    'sap_transport',
  ]) {
    assert.ok(listed.includes(readTool), `missing read tool ${readTool}`);
  }
  // atc_run and run_unit_tests require safe_execute, not ordinary read.
  assert.ok(!listed.includes('atc_run'));
  assert.ok(!listed.includes('run_unit_tests'));
  assert.ok(!listed.includes('lock_object'));
});

test('delegated read envelope permits review checks but denies mutation', () => {
  assert.strictEqual(
    isMcpToolAllowed(access, 'get_object', {
      destination: 'dev',
      objectName: 'ZCL_SCOPE_TEST',
    }),
    true,
  );
  assert.strictEqual(
    isMcpToolAllowed(access, 'lock_object', {
      destination: 'dev',
      objectName: 'ZCL_SCOPE_TEST',
    }),
    false,
  );
  // atc_run and run_unit_tests require safe_execute class, not read.
  assert.strictEqual(
    isMcpToolAllowed(access, 'atc_run', {
      destination: 'dev',
      scope: { kind: 'transport_request', trkorr: 'DEVK900001' },
    }),
    false,
  );
  assert.strictEqual(
    isMcpToolAllowed(access, 'run_unit_tests', {
      destination: 'dev',
      objectType: 'CLAS',
      objectName: 'ZCL_SCOPE_TEST',
      withCoverage: true,
      coverageFormat: 'sonar-generic',
    }),
    false,
  );
  assert.strictEqual(
    isMcpToolAllowed(access, 'sap_read', {
      destination: 'dev',
      action: 'object_structure',
      objectType: 'CLAS',
      objectName: 'ZCL_SCOPE_TEST',
    }),
    true,
  );
  assert.strictEqual(
    isMcpToolAllowed(access, 'sap_read', {
      destination: 'dev',
      action: 'unknown_action',
    }),
    false,
  );
  assert.strictEqual(
    isMcpToolAllowed(access, 'sap_quality', {
      destination: 'dev',
      action: 'syntax_check',
      objectName: 'ZCL_SCOPE_TEST',
    }),
    true,
  );
  for (const action of ['lint_and_fix', 'list_rules'] as const) {
    assert.strictEqual(
      isMcpToolAllowed(access, 'sap_quality', {
        destination: 'dev',
        action,
      }),
      true,
      `sap_quality/${action} must remain read-classified`,
    );
  }
  assert.strictEqual(
    isMcpToolAllowed(access, 'sap_quality', {
      destination: 'dev',
      action: 'atc_run',
    }),
    false,
  );
  assert.strictEqual(
    isMcpToolAllowed(access, 'sap_quality', {
      destination: 'dev',
      action: 'unit_tests',
      objectType: 'CLAS',
      objectName: 'ZCL_SCOPE_TEST',
    }),
    false,
  );
  assert.strictEqual(
    isMcpToolAllowed(access, 'sap_transport', {
      destination: 'dev',
      action: 'inspect',
      transport: 'DEVK900001',
    }),
    true,
  );
  assert.strictEqual(
    isMcpToolAllowed(access, 'sap_transport', {
      destination: 'dev',
      action: 'create_task',
      transport: 'DEVK900001',
      owner: 'NEWOWNER',
    }),
    false,
  );
  assert.strictEqual(
    isMcpToolAllowed(access, 'sap_transport', {
      destination: 'dev',
      action: 'release',
      transport: 'DEVK900001',
    }),
    false,
  );
  assert.strictEqual(isMcpToolAllowed(access, 'unknown_tool'), false);
});
