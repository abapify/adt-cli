import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  ControlPlaneBundleRuntime,
  ControlPlaneAuditProducer,
  ControlPlaneQuotaAccountant,
  InMemoryControlPlaneQuotaStore,
  type ControlPlaneTrustedPrincipalEvidence,
  type CentralizedAuditEnvelope,
} from '@abapify/adt-services';
import {
  CONTROL_PLANE_FIXTURE_NOW,
  createControlPlaneTestFixture,
} from '@abapify/adt-services/testing';
import { createMcpServer } from '../src/lib/server';
import { createDestinationContextRegistry } from '../src/lib/session/destination-registry';
import { createMcpControlPlaneIntegration } from '../src/lib/tools/control-plane';
import type { McpToolCallAdmissionHook } from '../src/lib/tools/tool-admission';
import { createMockAdtServer } from '@abapify/adt-fixtures';
import { createAdtClient } from '@abapify/adt-client';
import type { ConnectionParams } from '../src/lib/types';

type ListedTool = Awaited<ReturnType<Client['listTools']>>['tools'][number];
type Fixture = ReturnType<typeof createControlPlaneTestFixture>;

function actionEnum(
  tools: readonly ListedTool[],
  name: string,
): readonly string[] {
  const tool = tools.find((candidate) => candidate.name === name);
  const action = tool?.inputSchema.properties?.action as
    { enum?: readonly string[] } | undefined;
  return action?.enum ?? [];
}

function errorCode(result: { content: unknown }): string {
  const content = result.content as Array<{ type: string; text: string }>;
  const body = JSON.parse(content[0]?.text ?? '{}') as {
    error?: { code?: string };
  };
  assert.equal(typeof body.error?.code, 'string');
  return body.error.code;
}

async function withCleanup(
  check: () => Promise<void>,
  cleanup: () => Promise<void>,
): Promise<void> {
  try {
    await check();
  } catch (error) {
    await cleanup();
    throw error;
  }
  await cleanup();
}

async function withClient(
  server: McpServer,
  check: (client: Client) => Promise<void>,
): Promise<void> {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: 'control-plane-mcp-test', version: '1' });
  await client.connect(clientTransport);
  await withCleanup(
    () => check(client),
    async () => {
      await client.close();
      await server.close();
    },
  );
}

function facadeScopedBundle(
  fixture: Fixture,
  options: {
    readonly includeDestinationScope?: boolean;
    readonly includeTransportScope?: boolean;
    readonly operation?:
      'update_source' | 'atc_run' | 'checkin_dry_run' | 'run_abap';
    readonly riskClasses?: readonly string[];
    readonly denyObjectTypes?: readonly string[];
    readonly quotaInvocationDispatchLimit?: number;
  } = {},
): Record<string, unknown> {
  const unsigned = structuredClone(fixture.unsignedBundle);
  const payloads = unsigned.payloads as Record<string, unknown>;
  const identityRoles = payloads.identityRoleScopes as {
    assignments: { scope: Record<string, unknown> }[];
  };
  const exactOperation = (() => {
    if (options.operation === 'atc_run') {
      return {
        surface: 'mcp',
        operation: 'sap_quality',
        action: 'atc_run',
      };
    }
    if (options.operation === 'run_abap') {
      return {
        surface: 'mcp',
        operation: 'run_abap',
      };
    }
    return {
      surface: 'mcp',
      operation: 'sap_write',
      action:
        options.operation === undefined ? 'update_source' : options.operation,
    };
  })();
  identityRoles.assignments[0].scope = {
    allowOperations: [exactOperation],
    riskClasses: options.riskClasses ?? [
      options.operation === 'atc_run' ? 'external_side_effects' : 'write',
    ],
    ...(options.denyObjectTypes
      ? { denyObjectTypes: options.denyObjectTypes }
      : {}),
    ...(options.includeDestinationScope
      ? { destinationRefs: ['fixture-destination'] }
      : {}),
    ...(options.includeTransportScope
      ? { allowTransports: ['DEVK900002'] }
      : {}),
    deploymentClasses: ['mcp_http'],
    environmentClasses: ['test'],
    quotaProfileRefs: ['quota-default'],
    serverCeilingProfileRefs: ['ceiling-default'],
  };
  if (options.quotaInvocationDispatchLimit !== undefined) {
    const quota = payloads.quotaPolicy as {
      profiles: {
        dimensions: Record<string, unknown>[];
      }[];
    };
    quota.profiles[0].dimensions = quota.profiles[0].dimensions.map(
      (dimension) =>
        dimension.dimension === 'invocation_dispatch'
          ? {
              ...dimension,
              limit: options.quotaInvocationDispatchLimit,
            }
          : dimension,
    );
  }
  const pruning = payloads.pruningPolicy as {
    rules: { operations: unknown[] }[];
  };
  pruning.rules[0].operations = [exactOperation];
  return fixture.signBundle(unsigned);
}

function destinationRegistry() {
  return createDestinationContextRegistry({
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
}

function activatedRuntime(
  options: {
    readonly includeDestinationScope?: boolean;
    readonly includeTransportScope?: boolean;
    readonly operation?:
      'update_source' | 'atc_run' | 'checkin_dry_run' | 'run_abap';
    readonly riskClasses?: readonly string[];
    readonly denyObjectTypes?: readonly string[];
    readonly quotaInvocationDispatchLimit?: number;
    readonly clock?: () => string;
  } = {},
) {
  const fixture = createControlPlaneTestFixture();
  let now = CONTROL_PLANE_FIXTURE_NOW;
  const runtime = new ControlPlaneBundleRuntime({
    deployment: fixture.validationInput.deployment,
    trustAnchors: fixture.validationInput.trustAnchors,
    implementationCeilingMaxima:
      fixture.validationInput.implementationCeilingMaxima,
    clock: options.clock ?? (() => now),
  });
  const activation = runtime.activateBundle(
    facadeScopedBundle(fixture, options),
    {
      lastSuccessfulSyncAt: '2026-12-14T11:45:00Z',
    },
  );
  assert.equal(activation.activated, true);
  return {
    fixture,
    runtime,
    setNow(value: string) {
      now = value;
    },
  };
}

function fixturePrincipalEvidence(): ControlPlaneTrustedPrincipalEvidence {
  return {
    evidenceType: 'trusted-proxy',
    principal: {
      kind: 'person',
      issuer: 'https://issuer.example.test',
      subject: 'subject-1',
      tenant: 'tenant-fixture',
    },
    authenticatedAt: '2026-12-14T11:50:00Z',
  };
}

function createControlPlaneServer(options: {
  runtime: ControlPlaneBundleRuntime;
  trustedEvidence: boolean;
  allowWrites?: boolean;
  toolSurface?: 'facade' | 'hyperfocused' | 'full';
  allowDestructiveDelete?: boolean;
  clientFactory?: (
    params: ConnectionParams,
  ) => ReturnType<typeof createAdtClient>;
  quotaAccountant?: ControlPlaneQuotaAccountant;
  toolCallAdmission?: McpToolCallAdmissionHook;
}) {
  return createMcpServer({
    toolSurface: options.toolSurface ?? 'facade',
    writeSafetyAuditLogPath: null,
    writeSafetyPolicy: {
      readOnly: false,
      allowWrites: options.allowWrites ?? true,
      allowActivation: true,
      allowTransportMutation: true,
      allowDestructiveDelete: options.allowDestructiveDelete ?? true,
      allowExternalSideEffects: true,
      denyActions: [],
    },
    ...(options.toolCallAdmission
      ? { toolCallAdmission: options.toolCallAdmission }
      : {}),
    controlPlane: {
      runtime: options.runtime,
      runtimeSurface: 'mcp_http',
      requestPrincipalEvidence: () =>
        options.trustedEvidence ? fixturePrincipalEvidence() : undefined,
      ...(options.quotaAccountant
        ? { quotaAccountant: options.quotaAccountant }
        : {}),
    },
    clientFactory:
      options.clientFactory ??
      (() => {
        throw new Error('offline control-plane test must not create a client');
      }),
  });
}

describe('control-plane MCP integration', () => {
  it('reduces facade discovery without broadening static order and denies a hidden direct call without trusted evidence', async () => {
    const { runtime } = activatedRuntime();
    const controlPlaneServer = createControlPlaneServer({
      runtime,
      trustedEvidence: false,
    });
    const baselineServer = createMcpServer({
      toolSurface: 'facade',
      writeSafetyAuditLogPath: null,
      writeSafetyPolicy: { denyActions: [] },
      clientFactory: () => {
        throw new Error('offline baseline test must not create a client');
      },
    });

    await withClient(controlPlaneServer, async (controlPlaneClient) => {
      await withClient(baselineServer, async (baselineClient) => {
        const projected = (await controlPlaneClient.listTools()).tools;
        const baseline = (await baselineClient.listTools()).tools;
        assert.deepEqual(
          projected.map((tool) => tool.name),
          baseline.map((tool) => tool.name),
          'dynamic pruning narrows actions without removing/reordering statically visible facade tools',
        );
        const baselineWriteActions = actionEnum(baseline, 'sap_write');
        assert.ok(baselineWriteActions.includes('update_source'));
        assert.deepEqual(actionEnum(projected, 'sap_write'), [
          ...baselineWriteActions.filter(
            (action) => action !== 'update_source',
          ),
        ]);
        for (const unchanged of baseline.filter(
          (tool) => tool.name !== 'sap_write',
        )) {
          assert.deepEqual(
            projected.find((tool) => tool.name === unchanged.name),
            unchanged,
          );
        }

        const hiddenDirectCall = await controlPlaneClient.callTool({
          name: 'sap_write',
          arguments: {
            action: 'update_source',
            objectType: 'CLAS',
            objectName: 'ZCL_OFFLINE',
            sourceCode: 'CLASS zcl_offline DEFINITION.\nENDCLASS.\n',
          },
        });
        assert.equal(hiddenDirectCall.isError, true);
        assert.equal(
          errorCode(hiddenDirectCall),
          'CONTROL_PLANE_AUTHORITY_DENIED',
        );
      });
    });
  });

  it('admits dispatch before downstream write-safety denial and consumes the ordinary retry separately', async () => {
    const { fixture, runtime } = activatedRuntime({
      quotaInvocationDispatchLimit: 1,
    });
    const quotaAccountant = new ControlPlaneQuotaAccountant({
      store: new InMemoryControlPlaneQuotaStore(),
      deployment: fixture.validationInput.deployment,
      clock: () => CONTROL_PLANE_FIXTURE_NOW,
      runtimeInstanceId: 'mcp-quota-test-instance',
      wiredSurfaces: ['mcp_http'],
      strictAccountingMaxStalenessSeconds: 0,
    });
    const server = createControlPlaneServer({
      runtime,
      trustedEvidence: true,
      allowWrites: false,
      quotaAccountant,
    });

    await withClient(server, async (client) => {
      const invocation = {
        name: 'sap_write',
        arguments: {
          action: 'update_source',
          objectType: 'CLAS',
          objectName: 'ZCL_OFFLINE',
          sourceCode: 'CLASS zcl_offline DEFINITION.\nENDCLASS.\n',
        },
      };
      const first = await client.callTool(invocation);
      assert.equal(first.isError, true);
      assert.match(errorCode(first), /^WRITE_SAFETY_/);

      const ordinaryRetry = await client.callTool(invocation);
      assert.equal(ordinaryRetry.isError, true);
      assert.equal(errorCode(ordinaryRetry), 'CONTROL_PLANE_QUOTA_DENIED');
      const body = JSON.parse(
        (ordinaryRetry.content as Array<{ text: string }>)[0]?.text ?? '{}',
      ) as { controlPlane?: { reasonCode?: string } };
      assert.equal(
        body.controlPlane?.reasonCode,
        'CONTROL_PLANE_QUOTA_EXHAUSTED',
      );
      assert.equal(
        JSON.stringify(body).includes('applicability') ||
          JSON.stringify(body).includes('quota-default'),
        false,
        'caller-facing quota denial must not leak central policy applicability evidence',
      );
    });
  });

  it('runs trusted outer admission before quota so edge denial cannot burn dispatch allowance', async () => {
    const { fixture, runtime } = activatedRuntime({
      quotaInvocationDispatchLimit: 1,
    });
    const quotaAccountant = new ControlPlaneQuotaAccountant({
      store: new InMemoryControlPlaneQuotaStore(),
      deployment: fixture.validationInput.deployment,
      clock: () => CONTROL_PLANE_FIXTURE_NOW,
      runtimeInstanceId: 'mcp-quota-test-instance',
      wiredSurfaces: ['mcp_http'],
      strictAccountingMaxStalenessSeconds: 0,
    });
    let edgeDenials = 1;
    const server = createControlPlaneServer({
      runtime,
      trustedEvidence: true,
      allowWrites: false,
      quotaAccountant,
      toolCallAdmission: () => {
        if (edgeDenials-- <= 0) return undefined;
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({ error: { code: 'EDGE_DENIED' } }),
            },
          ],
        };
      },
    });

    await withClient(server, async (client) => {
      const invocation = {
        name: 'sap_write',
        arguments: {
          action: 'update_source',
          objectType: 'CLAS',
          objectName: 'ZCL_OFFLINE',
          sourceCode: 'CLASS zcl_offline DEFINITION.\nENDCLASS.\n',
        },
      };
      const edgeDenied = await client.callTool(invocation);
      assert.equal(errorCode(edgeDenied), 'EDGE_DENIED');

      // If the edge-denied first call had consumed the limit-one dispatch
      // quota, this first trusted admitted call would already be quota-denied.
      const admitted = await client.callTool(invocation);
      assert.match(errorCode(admitted), /^WRITE_SAFETY_/);
      const retry = await client.callTool(invocation);
      assert.equal(errorCode(retry), 'CONTROL_PLANE_QUOTA_DENIED');
    });
  });

  it('fails loudly instead of pretending destination-scoped quota wiring exists', async () => {
    const { fixture, runtime } = activatedRuntime();
    const destinations = destinationRegistry();
    await withCleanup(
      async () => {
        assert.throws(
          () =>
            createMcpServer({
              toolSurface: 'facade',
              destinationRegistry: destinations,
              writeSafetyAuditLogPath: null,
              controlPlane: {
                runtime,
                runtimeSurface: 'mcp_http',
                requestPrincipalEvidence: () => fixturePrincipalEvidence(),
                quotaAccountant: new ControlPlaneQuotaAccountant({
                  store: new InMemoryControlPlaneQuotaStore(),
                  deployment: fixture.validationInput.deployment,
                  clock: () => CONTROL_PLANE_FIXTURE_NOW,
                  runtimeInstanceId: 'destination-quota-test-instance',
                  wiredSurfaces: ['mcp_http'],
                }),
              },
            }),
          /not supported for destination-scoped MCP registration/,
        );
      },
      () => destinations.shutdown(),
    );
  });

  it('uses transport-owned evidence for role-dependent visibility and never reads principal identity from tool arguments', async () => {
    const { runtime } = activatedRuntime();
    const server = createControlPlaneServer({ runtime, trustedEvidence: true });

    await withClient(server, async (client) => {
      const tools = (await client.listTools()).tools;
      assert.ok(
        actionEnum(tools, 'sap_write').includes('update_source'),
        'trusted evidence matching the canonical assignment restores exact positive discovery visibility',
      );
    });

    const untrustedServer = createControlPlaneServer({
      runtime,
      trustedEvidence: false,
    });
    await withClient(untrustedServer, async (client) => {
      const selfAssertedIdentityCall = await client.callTool({
        name: 'sap_write',
        arguments: {
          action: 'update_source',
          objectType: 'CLAS',
          objectName: 'ZCL_OFFLINE',
          sourceCode: 'CLASS zcl_offline DEFINITION.\nENDCLASS.\n',
          principal: {
            kind: 'person',
            issuer: 'https://issuer.example.test',
            subject: 'subject-1',
            tenant: 'tenant-fixture',
          },
        },
      });
      assert.equal(selfAssertedIdentityCall.isError, true);
      assert.equal(
        errorCode(selfAssertedIdentityCall),
        'CONTROL_PLANE_AUTHORITY_DENIED',
        'caller-controlled principal fields are ignored rather than becoming trusted identity',
      );
    });
  });

  it('does not treat caller-controlled destination input as trusted positive evidence outside destination mode', async () => {
    const { runtime } = activatedRuntime({ includeDestinationScope: true });
    const server = createControlPlaneServer({ runtime, trustedEvidence: true });

    await withClient(server, async (client) => {
      const result = await client.callTool({
        name: 'sap_write',
        arguments: {
          destination: 'fixture-destination',
          action: 'update_source',
          objectType: 'CLAS',
          objectName: 'ZCL_OFFLINE',
          sourceCode: 'CLASS zcl_offline DEFINITION.\nENDCLASS.\n',
        },
      });
      assert.equal(result.isError, true);
      assert.equal(errorCode(result), 'CONTROL_PLANE_AUTHORITY_DENIED');
    });
  });

  it('denies a multi-object ATC direct call when any exact target type is role-denied', async () => {
    const { runtime } = activatedRuntime({
      operation: 'atc_run',
      denyObjectTypes: ['PROG'],
    });
    const server = createControlPlaneServer({ runtime, trustedEvidence: true });

    await withClient(server, async (client) => {
      const result = await client.callTool({
        name: 'sap_quality',
        arguments: {
          action: 'atc_run',
          scope: {
            kind: 'objects',
            objects: [
              { objectType: 'CLAS', objectName: 'ZCL_EXAMPLE' },
              { objectType: 'PROG', objectName: 'ZEXAMPLE' },
            ],
          },
        },
      });
      assert.equal(result.isError, true);
      assert.equal(errorCode(result), 'CONTROL_PLANE_AUTHORITY_DENIED');
      const body = JSON.parse(
        (result.content as Array<{ text: string }>)[0]?.text ?? '{}',
      ) as { controlPlane?: { reasonCode?: string } };
      assert.equal(
        body.controlPlane?.reasonCode,
        'CONTROL_PLANE_ROLE_EXPLICITLY_DENIED',
      );
    });
  });

  it('re-evaluates signed transport scope with the SAP-effective correlation before mutation dispatch', async () => {
    const { runtime } = activatedRuntime({ includeTransportScope: true });
    const mockAdt = createMockAdtServer();
    const { port } = await mockAdt.start();
    await withCleanup(
      async () => {
        const password = randomBytes(16).toString('hex');
        const server = createControlPlaneServer({
          runtime,
          trustedEvidence: true,
          clientFactory: (params) =>
            createAdtClient({
              baseUrl: params.baseUrl,
              username: params.username ?? '',
              password: params.password ?? '',
              client: params.client,
            }),
        });
        await withClient(server, async (client) => {
          const result = await client.callTool({
            name: 'sap_write',
            arguments: {
              action: 'update_source',
              baseUrl: `http://localhost:${port}`,
              username: 'DEVELOPER',
              password,
              client: '100',
              objectType: 'CLAS',
              objectName: 'ZCL_EXAMPLE',
              sourceCode: 'CLASS zcl_example DEFINITION.\nENDCLASS.\n',
              transport: 'DEVK900002',
            },
          });
          assert.equal(result.isError, true);
          assert.equal(errorCode(result), 'CONTROL_PLANE_AUTHORITY_DENIED');
          const body = JSON.parse(
            (result.content as Array<{ text: string }>)[0]?.text ?? '{}',
          ) as { controlPlane?: { reasonCode?: string } };
          assert.equal(
            body.controlPlane?.reasonCode,
            'CONTROL_PLANE_POSITIVE_ROLE_REQUIRED',
          );
          assert.equal(
            mockAdt.requests.some(
              (request) =>
                request.method === 'PUT' &&
                request.url.includes('/source/main'),
            ),
            false,
            'the source mutation must not dispatch after SAP resolves the parent transport',
          );
        });
      },
      () => mockAdt.stop(),
    );
  });

  it('composes destination access projection before dynamic pruning and denies hidden direct invocation', async () => {
    const { runtime } = activatedRuntime();
    const destinations = destinationRegistry();
    const server = createMcpServer({
      toolSurface: 'facade',
      destinationRegistry: destinations,
      requestAccess: () => ({
        classes: ['write'],
        destinationKeys: ['fixture-destination'],
      }),
      writeSafetyAuditLogPath: null,
      writeSafetyPolicy: {
        readOnly: false,
        allowWrites: true,
        allowDestructiveDelete: true,
        denyActions: [],
      },
      controlPlane: {
        runtime,
        runtimeSurface: 'mcp_http',
        requestPrincipalEvidence: () => undefined,
      },
      clientFactory: () => {
        throw new Error(
          'offline destination control-plane test must not create a client',
        );
      },
    });

    await withCleanup(
      async () => {
        await withClient(server, async (client) => {
          const tools = (await client.listTools()).tools;
          assert.ok(tools.some((tool) => tool.name === 'sap_write'));
          assert.equal(
            actionEnum(tools, 'sap_write').includes('update_source'),
            false,
          );

          const hiddenDirectCall = await client.callTool({
            name: 'sap_write',
            arguments: {
              destination: 'fixture-destination',
              action: 'update_source',
              objectType: 'CLAS',
              objectName: 'ZCL_OFFLINE',
              sourceCode: 'CLASS zcl_offline DEFINITION.\nENDCLASS.\n',
            },
          });
          assert.equal(hiddenDirectCall.isError, true);
          assert.equal(
            errorCode(hiddenDirectCall),
            'CONTROL_PLANE_AUTHORITY_DENIED',
          );
        });
      },
      () => destinations.shutdown(),
    );
  });

  it('applies exact fully qualified pruning on the hyperfocused surface', async () => {
    const { runtime } = activatedRuntime();
    const server = createControlPlaneServer({
      runtime,
      trustedEvidence: false,
      toolSurface: 'hyperfocused',
    });

    await withClient(server, async (client) => {
      const tools = (await client.listTools()).tools;
      assert.deepEqual(
        tools.map((tool) => tool.name),
        ['sap'],
      );
      const actions = actionEnum(tools, 'sap');
      assert.ok(actions.includes('sap_write.create_object_with_source'));
      assert.equal(actions.includes('sap_write.update_source'), false);

      const hiddenDirectCall = await client.callTool({
        name: 'sap',
        arguments: {
          action: 'sap_write.update_source',
          objectType: 'CLAS',
          objectName: 'ZCL_OFFLINE',
          sourceCode: 'CLASS zcl_offline DEFINITION.\nENDCLASS.\n',
        },
      });
      assert.equal(hiddenDirectCall.isError, true);
      assert.equal(
        errorCode(hiddenDirectCall),
        'CONTROL_PLANE_AUTHORITY_DENIED',
      );
    });
  });

  it('uses exact MCP admission semantics for control-plane discovery visibility', async () => {
    const { runtime } = activatedRuntime();
    const server = createMcpServer({
      toolSurface: 'both',
      writeSafetyAuditLogPath: null,
      writeSafetyPolicy: { denyActions: [] },
      controlPlane: {
        runtime,
        runtimeSurface: 'mcp_http',
        requestPrincipalEvidence: () => undefined,
      },
      clientFactory: () => {
        throw new Error('offline control-plane test must not create a client');
      },
    });

    await withClient(server, async (client) => {
      const tools = (await client.listTools()).tools;
      const names = tools.map((tool) => tool.name);
      assert.ok(names.includes('sap_connect'));
      assert.ok(names.includes('sap_disconnect'));
      assert.ok(names.includes('pretty_print'));
      assert.ok(actionEnum(tools, 'sap_admin').includes('connect'));
      assert.ok(actionEnum(tools, 'sap_admin').includes('disconnect'));
    });
  });

  it('keeps fixed dry-run behavior visible in dynamic discovery', async () => {
    const { runtime } = activatedRuntime({ operation: 'checkin_dry_run' });
    const server = createControlPlaneServer({
      runtime,
      trustedEvidence: false,
    });

    await withClient(server, async (client) => {
      const tools = (await client.listTools()).tools;
      assert.ok(
        actionEnum(tools, 'sap_write').includes('checkin_dry_run'),
        'a fixed dry-run-only action is read-shaped and must not be hidden merely because invocation input is absent from tools/list',
      );
    });
  });

  it('keeps actions visible when local object scope is invocation-only', async () => {
    const { runtime } = activatedRuntime();
    const server = createMcpServer({
      toolSurface: 'facade',
      writeSafetyAuditLogPath: null,
      writeSafetyPolicy: {
        readOnly: false,
        allowWrites: true,
        allowActivation: true,
        allowTransportMutation: true,
        allowDestructiveDelete: true,
        allowExternalSideEffects: true,
        allowObjectTypes: ['CLAS'],
        denyActions: [],
      },
      controlPlane: {
        runtime,
        runtimeSurface: 'mcp_http',
        requestPrincipalEvidence: () => fixturePrincipalEvidence(),
      },
      clientFactory: () => {
        throw new Error('offline control-plane test must not create a client');
      },
    });

    await withClient(server, async (client) => {
      const tools = (await client.listTools()).tools;
      assert.ok(
        actionEnum(tools, 'sap_write').includes('update_source'),
        'missing objectType at list time is inconclusive rather than a static local denial',
      );
    });
  });

  it('does not treat caller-overridable input defaults as fixed discovery input', async () => {
    const { runtime } = activatedRuntime({
      operation: 'run_abap',
      riskClasses: ['external_side_effects', 'activation'],
    });
    const server = createControlPlaneServer({
      runtime,
      trustedEvidence: true,
      toolSurface: 'full',
      allowDestructiveDelete: false,
    });

    await withClient(server, async (client) => {
      const tools = (await client.listTools()).tools;
      assert.ok(
        tools.some((tool) => tool.name === 'run_abap'),
        'run_abap remains discoverable for a role covering its fixed risks even though cleanup is only a caller-overridable default',
      );
    });
  });

  it('preserves argument-independent local write denials in discovery', async () => {
    const { runtime } = activatedRuntime();
    const server = createMcpServer({
      toolSurface: 'facade',
      writeSafetyAuditLogPath: null,
      writeSafetyPolicy: {
        readOnly: false,
        allowWrites: true,
        allowActivation: false,
        allowTransportMutation: true,
        allowDestructiveDelete: true,
        allowExternalSideEffects: true,
        denyObjectTypes: ['PROG'],
        denyActions: [],
      },
      controlPlane: {
        runtime,
        runtimeSurface: 'mcp_http',
        requestPrincipalEvidence: () => fixturePrincipalEvidence(),
      },
      clientFactory: () => {
        throw new Error('offline control-plane test must not create a client');
      },
    });

    await withClient(server, async (client) => {
      const tools = (await client.listTools()).tools;
      assert.equal(
        actionEnum(tools, 'sap_activate').includes('object'),
        false,
        'missing objectType defers object-scope evaluation but does not erase the argument-independent activation gate',
      );
    });
  });

  it('re-evaluates bundle expiry when direct authority is checked', async () => {
    let clockCalls = 0;
    let validClockCalls = Number.POSITIVE_INFINITY;
    const { runtime } = activatedRuntime({
      clock: () => {
        clockCalls += 1;
        return clockCalls <= validClockCalls
          ? CONTROL_PLANE_FIXTURE_NOW
          : '2026-12-14T13:30:00Z';
      },
    });
    validClockCalls = clockCalls + 1;
    const server = createControlPlaneServer({
      runtime,
      trustedEvidence: true,
    });

    await withClient(server, async (client) => {
      const result = await client.callTool({
        name: 'sap_write',
        arguments: {
          action: 'update_source',
          objectType: 'CLAS',
          objectName: 'ZCL_OFFLINE',
          sourceCode: 'CLASS zcl_offline DEFINITION.\nENDCLASS.\n',
        },
      });
      assert.equal(result.isError, true);
      assert.equal(errorCode(result), 'CONTROL_PLANE_AUTHORITY_DENIED');
      const body = JSON.parse(
        (result.content as Array<{ text: string }>)[0]?.text ?? '{}',
      ) as { controlPlane?: { reasonCode?: string } };
      assert.equal(
        body.controlPlane?.reasonCode,
        'CONTROL_PLANE_SAFE_BASELINE_DENIED',
      );
    });
  });

  it('binds post-admission and effective checks to one authorization snapshot per invocation', async () => {
    const { runtime } = activatedRuntime();
    const createSnapshot = runtime.createAuthorizationSnapshot.bind(runtime);
    let snapshotCalls = 0;
    runtime.createAuthorizationSnapshot = (input) => {
      snapshotCalls += 1;
      return createSnapshot(input);
    };
    const server = createControlPlaneServer({
      runtime,
      trustedEvidence: false,
    });

    await withClient(server, async (client) => {
      const result = await client.callTool({
        name: 'sap_write',
        arguments: {
          action: 'update_source',
          objectType: 'CLAS',
          objectName: 'ZCL_OFFLINE',
          sourceCode: 'CLASS zcl_offline DEFINITION.\nENDCLASS.\n',
        },
      });
      assert.equal(result.isError, true);
      assert.equal(errorCode(result), 'CONTROL_PLANE_AUTHORITY_DENIED');
    });
    assert.equal(snapshotCalls, 1);
  });

  it('passes an optional audit capture seam into discovery projection without changing visibility', () => {
    const { runtime } = activatedRuntime();
    const envelopes: CentralizedAuditEnvelope[] = [];
    const auditCapture = new ControlPlaneAuditProducer({
      producer: {
        deploymentId: 'deployment-fixture',
        instanceId: 'instance-mcp-test',
        streamId: 'stream-mcp-test',
      },
      clock: () => CONTROL_PLANE_FIXTURE_NOW,
      sink: {
        append(envelope) {
          envelopes.push(envelope);
        },
      },
    });
    const integration = createMcpControlPlaneIntegration({
      runtime,
      runtimeSurface: 'mcp_http',
      staticPolicyDigest: '0'.repeat(64),
      auditCapture,
      requestPrincipalEvidence: () => fixturePrincipalEvidence(),
    });

    const projected = integration.projectToolListEntries([], {});

    assert.ok(
      envelopes.some(
        (envelope) =>
          envelope.payloadFamily === 'dynamic-pruning' &&
          (envelope.payload as { action?: string }).action ===
            'projection_generated',
      ),
    );
    assert.equal(projected.length, 0);
    assert.equal(integration.auditCaptureEvidence().length, 1);
    assert.equal(integration.auditCaptureEvidence()[0]?.status, 'captured');
  });

  it('fails discovery projection loudly for invalid runtime inputs', () => {
    const { runtime } = activatedRuntime();
    const integration = createMcpControlPlaneIntegration({
      runtime,
      runtimeSurface: 'mcp_http',
      staticPolicyDigest: 'not-a-digest',
    });

    assert.throws(
      () => integration.projectToolListEntries([], {}),
      (error: unknown) =>
        error instanceof Error &&
        'code' in error &&
        error.code === 'CP_CONTRACT_INVALID_DIGEST',
    );
  });
});
