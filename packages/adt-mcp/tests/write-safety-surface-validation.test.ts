import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createHttpMcpHandler } from '../src/lib/http/server';
import { createMcpServer } from '../src/lib/server';
import {
  isMcpOperationServedBySurface,
  MCP_CANONICAL_FACADE_TOOL_NAMES,
  mcpSurfacesServingOperation,
  type McpToolSurface,
} from '../src/lib/tool-surface';
import { registerTools } from '../src/lib/tools/index';
import {
  MCP_WRITE_SAFETY_ENV,
  McpWriteSafetyConfigError,
  resolveMcpWriteSafetyPolicy,
} from '../src/lib/write-safety-config';
import { validateMcpWriteSafetyPolicyForSurface } from '../src/lib/write-safety-surface-validation';
import type { ToolContext } from '../src/lib/types';

function offlineContext(): ToolContext {
  return {
    getClient: () => {
      throw new Error(
        'offline surface-validation test must not create a client',
      );
    },
  };
}

function createRawServer(): McpServer {
  return new McpServer(
    { name: 'surface-validation-test', version: '1' },
    { capabilities: { tools: {} } },
  );
}

function assertActiveSurfaceError(
  error: unknown,
  rule: string,
  operation: string,
  surface: McpToolSurface,
): boolean {
  assert.ok(error instanceof McpWriteSafetyConfigError);
  assert.ok(error.message.includes(`denyActions rule ${JSON.stringify(rule)}`));
  assert.ok(error.message.includes(`operation ${JSON.stringify(operation)}`));
  assert.ok(
    error.message.includes(
      `active MCP tool surface ${JSON.stringify(surface)}`,
    ),
  );
  assert.match(error.message, /Remove the rule or select a surface/u);
  return true;
}

function assertThrowsActiveSurfaceError(
  execute: () => unknown,
  rule: string,
  operation: string,
  surface: McpToolSurface,
): void {
  assert.throws(execute, (error: unknown) =>
    assertActiveSurfaceError(error, rule, operation, surface),
  );
}

function emptyMultiSystem() {
  return { systems: {}, resolve: () => undefined };
}

type SdkRegisteredToolInventory = {
  readonly _registeredTools?: Record<string, unknown>;
};

describe('MCP write-safety active-surface validation', () => {
  it('centralizes exact facade/full/both/hyperfocused membership boundaries', () => {
    assert.deepEqual([...MCP_CANONICAL_FACADE_TOOL_NAMES].sort(), [
      'sap_activate',
      'sap_admin',
      'sap_navigate',
      'sap_quality',
      'sap_read',
      'sap_search',
      'sap_transport',
      'sap_write',
    ]);

    assert.equal(
      isMcpOperationServedBySurface('delete_object', 'facade'),
      false,
    );
    assert.equal(isMcpOperationServedBySurface('delete_object', 'full'), true);
    assert.equal(isMcpOperationServedBySurface('delete_object', 'both'), true);
    assert.equal(isMcpOperationServedBySurface('sap_write', 'facade'), true);
    assert.equal(isMcpOperationServedBySurface('sap_write', 'full'), false);
    assert.equal(isMcpOperationServedBySurface('sap_write', 'both'), true);
    assert.equal(isMcpOperationServedBySurface('gcts_config', 'facade'), false);
    assert.equal(isMcpOperationServedBySurface('gcts_config', 'full'), true);
    assert.equal(isMcpOperationServedBySurface('missing_tool', 'both'), false);

    assert.deepEqual(mcpSurfacesServingOperation('delete_object'), [
      'full',
      'both',
    ]);
    assert.deepEqual(mcpSurfacesServingOperation('sap_write'), [
      'facade',
      'both',
      'hyperfocused',
    ]);
  });

  it('reports the offending rule, operation, active surface, and correction', () => {
    const policy = resolveMcpWriteSafetyPolicy({
      denyActions: ['delete_object'],
    });

    assertThrowsActiveSurfaceError(
      () => validateMcpWriteSafetyPolicyForSurface(policy, 'facade'),
      'delete_object',
      'delete_object',
      'facade',
    );
  });

  it('rejects the exact boundary examples in canonical createMcpServer and accepts them in both mode', () => {
    const clientFactory = offlineContext().getClient;

    assertThrowsActiveSurfaceError(
      () =>
        createMcpServer({
          clientFactory,
          toolSurface: 'facade',
          writeSafetyPolicy: { denyActions: ['delete_object'] },
        }),
      'delete_object',
      'delete_object',
      'facade',
    );
    assertThrowsActiveSurfaceError(
      () =>
        createMcpServer({
          clientFactory,
          toolSurface: 'full',
          writeSafetyPolicy: { denyActions: ['sap_write.delete_object'] },
        }),
      'sap_write.delete_object',
      'sap_write',
      'full',
    );

    assert.doesNotThrow(() =>
      createMcpServer({
        clientFactory,
        toolSurface: 'full',
        writeSafetyPolicy: { denyActions: ['delete_object'] },
      }),
    );
    assert.doesNotThrow(() =>
      createMcpServer({
        clientFactory,
        toolSurface: 'both',
        writeSafetyPolicy: {
          denyActions: ['delete_object', 'sap_write.delete_object'],
        },
      }),
    );
  });

  it('rejects fine-grained dynamic-action rules in the facade-only surface', () => {
    assertThrowsActiveSurfaceError(
      () =>
        createMcpServer({
          clientFactory: offlineContext().getClient,
          toolSurface: 'facade',
          writeSafetyPolicy: { denyActions: ['gcts_config.set'] },
        }),
      'gcts_config.set',
      'gcts_config',
      'facade',
    );
  });

  it('keeps a valid facade control startup working in canonical createMcpServer', () => {
    assert.doesNotThrow(() =>
      createMcpServer({
        clientFactory: offlineContext().getClient,
        toolSurface: 'facade',
        writeSafetyPolicy: { denyActions: ['sap_write.delete_object'] },
      }),
    );
  });

  it('rejects direct registerTools before mutating the target server', () => {
    const server = createRawServer();

    assertThrowsActiveSurfaceError(
      () =>
        registerTools(
          server,
          offlineContext(),
          { denyActions: ['delete_object'] },
          'facade',
        ),
      'delete_object',
      'delete_object',
      'facade',
    );
    assert.deepEqual(
      Object.keys(
        (server as unknown as SdkRegisteredToolInventory)._registeredTools ??
          {},
      ),
      [],
    );
  });

  it('applies the same exact boundaries to direct registerTools acceptance and rejection', () => {
    assertThrowsActiveSurfaceError(
      () =>
        registerTools(
          createRawServer(),
          offlineContext(),
          { denyActions: ['sap_write.delete_object'] },
          'full',
        ),
      'sap_write.delete_object',
      'sap_write',
      'full',
    );
    assert.doesNotThrow(() =>
      registerTools(
        createRawServer(),
        offlineContext(),
        { denyActions: ['delete_object', 'sap_write.delete_object'] },
        'both',
      ),
    );
  });

  it('rejects explicit-policy HTTP listener startup before serving and accepts a valid control', async () => {
    assertThrowsActiveSurfaceError(
      () =>
        createHttpMcpHandler({
          writeSafetyPolicy: { denyActions: ['delete_object'] },
          toolSurface: 'facade',
          multiSystem: emptyMultiSystem(),
          log: () => undefined,
        }),
      'delete_object',
      'delete_object',
      'facade',
    );

    const handler = createHttpMcpHandler({
      writeSafetyPolicy: { denyActions: ['sap_write.delete_object'] },
      toolSurface: 'facade',
      multiSystem: emptyMultiSystem(),
      log: () => undefined,
    });
    await handler.close();
  });

  it('rejects environment-loaded HTTP startup configuration with the same contract', () => {
    const previousSurface = process.env.MCP_TOOL_SURFACE;
    const previousDeny = process.env[MCP_WRITE_SAFETY_ENV.denyActions];
    process.env.MCP_TOOL_SURFACE = 'facade';
    process.env[MCP_WRITE_SAFETY_ENV.denyActions] = 'delete_object';
    try {
      assertThrowsActiveSurfaceError(
        () =>
          createHttpMcpHandler({
            multiSystem: emptyMultiSystem(),
            log: () => undefined,
          }),
        'delete_object',
        'delete_object',
        'facade',
      );
    } finally {
      if (previousSurface === undefined) delete process.env.MCP_TOOL_SURFACE;
      else process.env.MCP_TOOL_SURFACE = previousSurface;
      if (previousDeny === undefined) {
        delete process.env[MCP_WRITE_SAFETY_ENV.denyActions];
      } else {
        process.env[MCP_WRITE_SAFETY_ENV.denyActions] = previousDeny;
      }
    }
  });

  it('keeps action-qualified catalogue validation unchanged before surface membership', () => {
    assert.throws(
      () =>
        createMcpServer({
          clientFactory: offlineContext().getClient,
          toolSurface: 'facade',
          writeSafetyPolicy: { denyActions: ['sap_write.delete_objct'] },
        }),
      /does not match any declared action/u,
    );
    assert.throws(
      () =>
        validateMcpWriteSafetyPolicyForSurface(
          { denyActions: ['missing_tool.delete_object'] },
          'both',
        ),
      /not present in MCP_TOOL_SCOPE_CATALOGUE/u,
    );
    assert.doesNotThrow(() =>
      validateMcpWriteSafetyPolicyForSurface(
        resolveMcpWriteSafetyPolicy({
          denyActions: ['sap_write.delete_object'],
        }),
        'facade',
      ),
    );
  });
});
