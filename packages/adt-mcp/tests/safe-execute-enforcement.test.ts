import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { destinationModeServer } from '../src/lib/tools/destination-mode.js';
import { registerAtcRunTool } from '../src/lib/tools/atc-run.js';
import { registerRunUnitTestsTool } from '../src/lib/tools/run-unit-tests.js';
import {
  isMcpToolAllowed,
  isMcpToolListed,
  isMcpToolResourceAllowed,
  normalizeUnitTestOptions,
  type McpRequestAccess,
} from '../src/lib/tools/scope-catalogue.js';
import { isKnownAdtHttpFailure } from '../src/lib/tools/utils.js';

type ToolResult = {
  isError?: boolean;
  content: Array<{ type: 'text'; text: string }>;
};
type ToolHandler = (
  args: Record<string, unknown>,
  extra: { sessionId?: string },
) => Promise<ToolResult>;

class CapturingServer {
  readonly handlers = new Map<string, ToolHandler>();

  tool(...args: unknown[]): void {
    const name = args[0];
    const handler = args.at(-1);
    assert.strictEqual(typeof name, 'string');
    assert.strictEqual(typeof handler, 'function');
    this.handlers.set(name, handler as ToolHandler);
  }
}

const atcPolicy = {
  operationId: 'atc_run',
  check: 'atc',
  maxDurationMs: 30_000,
  maxResultBytes: 1_024,
  maxFindings: 10,
  maxObjects: 2,
  maxPackages: 1,
  maxVariants: 1,
} as const;

function safeAccess(): McpRequestAccess {
  return {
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
      safeExecutePolicy: atcPolicy,
      authorizationId: '33333333-3333-4333-8333-333333333333',
      authorizationToken: 'header.payload.signature',
    },
  };
}

function safeAunitAccess(): McpRequestAccess {
  const access = safeAccess();
  return {
    ...access,
    scoped: {
      ...access.scoped!,
      resourceKeys: ['CLAS:ZCL_RELEASE_GATE'],
      toolNames: ['run_unit_tests'],
      safeExecutePolicy: {
        operationId: 'run_unit_tests',
        check: 'aunit',
        effectiveWithCoverage: false,
        effectiveCoverageFormat: null,
        maxDurationMs: 30_000,
        maxResultBytes: 1_024,
        maxFindings: 10,
        maxObjects: 1,
        maxTestClasses: 10,
        maxTestMethods: 100,
      },
    },
  };
}

function safeFacadeAunitAccess(): McpRequestAccess {
  const access = safeAunitAccess();
  access.scoped = { ...access.scoped!, toolNames: ['sap_quality'] };
  return access;
}

function safeFacadeAtcAccess(): McpRequestAccess {
  const access = safeAccess();
  access.scoped = { ...access.scoped!, toolNames: ['sap_quality'] };
  return access;
}

const exactFacadeAunitArgs = {
  destination: 'tst-adt',
  action: 'unit_tests',
  objectType: 'CLAS',
  objectName: 'ZCL_RELEASE_GATE',
  withCoverage: false,
};

const exactAtcArgs = {
  destination: 'tst-adt',
  scope: {
    kind: 'objects',
    objects: [{ objectType: 'CLAS', objectName: 'ZCL_RELEASE_GATE' }],
  },
  variant: 'DEFAULT',
};

const exactFacadeAtcArgs = {
  ...exactAtcArgs,
  action: 'atc_run',
};

describe('Scoped safe-execute catalogue and dispatch', () => {
  it('classifies only completed SAP HTTP error responses as deterministic failures', () => {
    const sapResponse = Object.assign(new Error('HTTP 400: Bad Request'), {
      name: 'AdtError',
      status: 400,
    });
    const transportFailure = new TypeError('fetch failed');
    const abortFailure = Object.assign(new Error('deadline exceeded'), {
      name: 'AbortError',
    });

    assert.strictEqual(isKnownAdtHttpFailure(sapResponse), true);
    assert.strictEqual(isKnownAdtHttpFailure(transportFailure), false);
    assert.strictEqual(isKnownAdtHttpFailure(abortFailure), false);
  });

  it('normalises known ATC HTTP failures but rethrows uncertain transport failures', async () => {
    const target = new CapturingServer();
    let failure: Error = Object.assign(new Error('HTTP 400: Bad Request'), {
      name: 'AdtError',
      status: 400,
    });
    registerAtcRunTool(target as unknown as McpServer, {
      getClient: () =>
        ({
          adt: {
            atc: {
              worklists: {
                create: async () => {
                  throw failure;
                },
              },
            },
          },
        }) as never,
      requestAccess: safeAccess,
    });
    const handler = target.handlers.get('atc_run')!;
    const args = {
      baseUrl: 'https://sap.example.test',
      scope: exactAtcArgs.scope,
      variant: 'DEFAULT',
    };

    await assert.doesNotReject(async () => {
      const result = await handler(args, {});
      assert.strictEqual(result.isError, true);
    });

    failure = new TypeError('fetch failed');
    await assert.rejects(handler(args, {}), /fetch failed/u);
  });

  it('normalises known AUnit HTTP failures but rethrows uncertain transport failures', async () => {
    const target = new CapturingServer();
    let failure: Error = Object.assign(
      new Error('HTTP 500: Internal Server Error'),
      {
        name: 'AdtError',
        status: 500,
      },
    );
    registerRunUnitTestsTool(target as unknown as McpServer, {
      getClient: () =>
        ({
          adt: {
            aunit: {
              testruns: {
                post: async () => {
                  throw failure;
                },
              },
            },
          },
        }) as never,
      requestAccess: safeAunitAccess,
    });
    const handler = target.handlers.get('run_unit_tests')!;
    const args = {
      baseUrl: 'https://sap.example.test',
      objectName: 'ZCL_RELEASE_GATE',
      objectType: 'CLAS',
      withCoverage: false,
    };

    await assert.doesNotReject(async () => {
      const result = await handler(args, {});
      assert.strictEqual(result.isError, true);
    });

    failure = new TypeError('fetch failed');
    await assert.rejects(handler(args, {}), /fetch failed/u);
  });

  it('normalises coverage flags and rejects disagreement', () => {
    assert.deepStrictEqual(normalizeUnitTestOptions({}), {
      effectiveWithCoverage: false,
      effectiveCoverageFormat: null,
    });
    assert.deepStrictEqual(
      normalizeUnitTestOptions({
        coverage: true,
        withCoverage: true,
        coverageFormat: 'sonar-generic',
      }),
      {
        effectiveWithCoverage: true,
        effectiveCoverageFormat: 'sonar-generic',
      },
    );
    assert.strictEqual(
      normalizeUnitTestOptions({
        coverage: true,
        withCoverage: false,
      }),
      undefined,
    );
  });

  it('hides both checks from read and exposes exactly the signed safe tool', () => {
    const read: McpRequestAccess = {
      classes: ['server', 'read'],
      destinationKeys: ['tst-adt'],
      scoped: {
        tokenId: 'read-jti',
        principal: 'engineer@example.invalid',
        correlationId: 'scoped:execution:read',
        scopeId: '11111111-1111-4111-8111-111111111111',
        executionId: '22222222-2222-4222-8222-222222222222',
        systemSid: 'TST',
        resourceKeys: ['CLAS:ZCL_RELEASE_GATE'],
        toolNames: ['get_object'],
        operationClass: 'read',
        maxToolCalls: 3,
      },
    };

    assert.strictEqual(isMcpToolListed(read, 'atc_run'), false);
    assert.strictEqual(isMcpToolListed(read, 'run_unit_tests'), false);
    assert.strictEqual(isMcpToolListed(safeAccess(), 'atc_run'), true);
    assert.strictEqual(isMcpToolListed(safeAccess(), 'run_unit_tests'), false);
    assert.strictEqual(
      isMcpToolListed(safeFacadeAunitAccess(), 'sap_quality'),
      true,
    );
    assert.strictEqual(
      isMcpToolListed(safeFacadeAunitAccess(), 'run_unit_tests'),
      false,
    );
  });

  it('denies policy/resource mismatch before grant consumption and handler I/O', async () => {
    const target = new CapturingServer();
    let consumes = 0;
    let handlerCalls = 0;
    const server = destinationModeServer(target as unknown as McpServer, {
      requestAccess: safeAccess,
      consumeExecutionAuthorization: async () => {
        consumes++;
        return true;
      },
      executeWithDeadline: async ({ operation }) => await operation(),
      reportExecutionOutcome: async () => true,
    });
    server.tool('atc_run', {}, async () => {
      handlerCalls++;
      return { content: [{ type: 'text' as const, text: 'unexpected' }] };
    });

    const result = await target.handlers.get('atc_run')!(
      {
        ...exactAtcArgs,
        scope: {
          kind: 'objects',
          objects: [{ objectType: 'CLAS', objectName: 'ZCL_OTHER' }],
        },
      },
      { sessionId: 'session-1' },
    );

    assert.strictEqual(result.isError, true);
    assert.strictEqual(result.content[0]?.text, 'mcp_scope_denied');
    assert.strictEqual(consumes, 0);
    assert.strictEqual(handlerCalls, 0);
  });

  it('denies an unmaterialised package expansion before grant consumption', async () => {
    const target = new CapturingServer();
    let consumes = 0;
    const server = destinationModeServer(target as unknown as McpServer, {
      requestAccess: safeAccess,
      consumeExecutionAuthorization: async () => {
        consumes++;
        return true;
      },
      executeWithDeadline: async ({ operation }) => await operation(),
      reportExecutionOutcome: async () => true,
    });
    server.tool('atc_run', {}, async () => ({
      content: [{ type: 'text' as const, text: 'unexpected' }],
    }));

    const result = await target.handlers.get('atc_run')!(
      {
        destination: 'tst-adt',
        scope: { kind: 'package', packageName: 'ZRELEASE' },
        variant: 'DEFAULT',
      },
      { sessionId: 'session-1' },
    );

    assert.strictEqual(result.isError, true);
    assert.strictEqual(consumes, 0);
  });

  it('consumes the opaque grant before I/O and denies replay', async () => {
    const target = new CapturingServer();
    const events: string[] = [];
    let unconsumed = true;
    const access = safeAccess();
    access.scoped = { ...access.scoped!, maxToolCalls: 2 };
    const server = destinationModeServer(target as unknown as McpServer, {
      requestAccess: () => access,
      consumeExecutionAuthorization: async (input) => {
        events.push('consume');
        assert.strictEqual(
          input.authorizationId,
          safeAccess().scoped?.authorizationId,
        );
        assert.strictEqual(
          input.authorizationToken,
          'header.payload.signature',
        );
        if (!unconsumed) return false;
        unconsumed = false;
        return true;
      },
      executeWithDeadline: async ({ operation }) => await operation(),
      reportExecutionOutcome: async ({ outcome }) => {
        events.push(`outcome:${outcome}`);
        return true;
      },
    });
    server.tool('atc_run', {}, async () => {
      events.push('handler');
      return { content: [{ type: 'text' as const, text: 'permitted' }] };
    });

    const first = await target.handlers.get('atc_run')!(exactAtcArgs, {
      sessionId: 'session-1',
    });
    const replay = await target.handlers.get('atc_run')!(exactAtcArgs, {
      sessionId: 'session-1',
    });

    assert.strictEqual(first.isError, undefined);
    assert.deepStrictEqual(events, [
      'consume',
      'handler',
      'outcome:succeeded',
      'consume',
    ]);
    assert.strictEqual(replay.isError, true);
    assert.strictEqual(replay.content[0]?.text, 'mcp_scope_denied');
  });

  it('enforces maxToolCalls across the exact read catalogue', async () => {
    const target = new CapturingServer();
    let handlerCalls = 0;
    const access: McpRequestAccess = {
      classes: ['server', 'read'],
      destinationKeys: ['tst-adt'],
      scoped: {
        tokenId: 'read-jti',
        principal: 'engineer@example.invalid',
        correlationId: 'scoped:execution:read',
        scopeId: '11111111-1111-4111-8111-111111111111',
        executionId: '22222222-2222-4222-8222-222222222222',
        systemSid: 'TST',
        resourceKeys: ['CLAS:ZCL_RELEASE_GATE'],
        toolNames: ['get_object'],
        operationClass: 'read',
        maxToolCalls: 1,
      },
    };
    const server = destinationModeServer(target as unknown as McpServer, {
      requestAccess: () => access,
    });
    server.tool('get_object', {}, async () => {
      handlerCalls++;
      return { content: [{ type: 'text' as const, text: 'permitted' }] };
    });
    const args = {
      destination: 'tst-adt',
      objectType: 'CLAS',
      objectName: 'ZCL_RELEASE_GATE',
    };

    const first = await target.handlers.get('get_object')!(args, {
      sessionId: 'session-1',
    });
    const second = await target.handlers.get('get_object')!(args, {
      sessionId: 'session-1',
    });

    assert.strictEqual(first.isError, undefined);
    assert.strictEqual(second.isError, true);
    assert.strictEqual(handlerCalls, 1);
  });

  it('stays fail-closed before consume when the runtime or outcome recorder is absent', async () => {
    const target = new CapturingServer();
    let consumes = 0;
    const server = destinationModeServer(target as unknown as McpServer, {
      requestAccess: safeAccess,
      consumeExecutionAuthorization: async () => {
        consumes++;
        return true;
      },
      executeWithDeadline: async ({ operation }) => await operation(),
    });
    server.tool('atc_run', {}, async () => ({
      content: [{ type: 'text' as const, text: 'unexpected' }],
    }));

    const result = await target.handlers.get('atc_run')!(exactAtcArgs, {
      sessionId: 'session-1',
    });

    assert.strictEqual(result.isError, true);
    assert.strictEqual(consumes, 0);
  });

  it('enforces the signed result byte limit after a consumed execution', async () => {
    const target = new CapturingServer();
    const access = safeAccess();
    access.scoped = {
      ...access.scoped!,
      safeExecutePolicy: { ...atcPolicy, maxResultBytes: 8 },
    };
    const server = destinationModeServer(target as unknown as McpServer, {
      requestAccess: () => access,
      consumeExecutionAuthorization: async () => true,
      executeWithDeadline: async ({ operation }) => await operation(),
      reportExecutionOutcome: async ({ outcome }) => {
        assert.strictEqual(outcome, 'failed');
        return true;
      },
    });
    server.tool('atc_run', {}, async () => ({
      content: [{ type: 'text' as const, text: 'larger-than-eight-bytes' }],
    }));

    const result = await target.handlers.get('atc_run')!(exactAtcArgs, {
      sessionId: 'session-1',
    });

    assert.strictEqual(result.isError, true);
    assert.strictEqual(result.content[0]?.text, 'safe_execute_limit_exceeded');
  });

  it('records deterministic tool failures only after the operation settles', async () => {
    const target = new CapturingServer();
    const events: string[] = [];
    const server = destinationModeServer(target as unknown as McpServer, {
      requestAccess: safeAccess,
      consumeExecutionAuthorization: async () => {
        events.push('consume');
        return true;
      },
      executeWithDeadline: async ({ operation }) => await operation(),
      reportExecutionOutcome: async (input) => {
        events.push(`outcome:${input.outcome}`);
        assert.strictEqual(
          input.authorizationId,
          '33333333-3333-4333-8333-333333333333',
        );
        assert.strictEqual(
          input.authorizationToken,
          'header.payload.signature',
        );
        return true;
      },
    });
    server.tool('atc_run', {}, async () => {
      events.push('handler-settled');
      return {
        isError: true,
        content: [{ type: 'text' as const, text: 'deterministic failure' }],
      };
    });

    const result = await target.handlers.get('atc_run')!(exactAtcArgs, {
      sessionId: 'session-1',
    });

    assert.strictEqual(result.isError, true);
    assert.deepStrictEqual(events, [
      'consume',
      'handler-settled',
      'outcome:failed',
    ]);
  });

  it('records outcome_unknown once after an uncertain operation settles without retrying SAP', async () => {
    const target = new CapturingServer();
    const events: string[] = [];
    let handlerCalls = 0;
    const server = destinationModeServer(target as unknown as McpServer, {
      requestAccess: safeAccess,
      consumeExecutionAuthorization: async () => true,
      executeWithDeadline: async ({ operation }) => {
        await operation();
        throw new Error('transport outcome is uncertain');
      },
      reportExecutionOutcome: async ({ outcome }) => {
        events.push(outcome);
        return true;
      },
    });
    server.tool('atc_run', {}, async () => {
      handlerCalls++;
      events.push('handler-settled');
      return { content: [{ type: 'text' as const, text: 'late result' }] };
    });

    const result = await target.handlers.get('atc_run')!(exactAtcArgs, {
      sessionId: 'session-1',
    });

    assert.strictEqual(result.isError, true);
    assert.strictEqual(result.content[0]?.text, 'outcome_unknown');
    assert.strictEqual(handlerCalls, 1);
    assert.deepStrictEqual(events, ['handler-settled', 'outcome_unknown']);
  });

  it('returns outcome_unknown when the single terminal report fails without rerunning SAP', async () => {
    const target = new CapturingServer();
    let handlerCalls = 0;
    let reports = 0;
    const server = destinationModeServer(target as unknown as McpServer, {
      requestAccess: safeAccess,
      consumeExecutionAuthorization: async () => true,
      executeWithDeadline: async ({ operation }) => await operation(),
      reportExecutionOutcome: async () => {
        reports++;
        return false;
      },
    });
    server.tool('atc_run', {}, async () => {
      handlerCalls++;
      return { content: [{ type: 'text' as const, text: 'SAP completed' }] };
    });

    const result = await target.handlers.get('atc_run')!(exactAtcArgs, {
      sessionId: 'session-1',
    });

    assert.strictEqual(result.isError, true);
    assert.strictEqual(result.content[0]?.text, 'outcome_unknown');
    assert.strictEqual(handlerCalls, 1);
    assert.strictEqual(reports, 1);
  });
  it('admits facade unit_tests only for the exact signed AUnit object and normalized options', () => {
    const access = safeFacadeAunitAccess();
    assert.strictEqual(
      isMcpToolAllowed(access, 'sap_quality', exactFacadeAunitArgs),
      true,
    );
    assert.strictEqual(
      isMcpToolResourceAllowed(access, 'sap_quality', exactFacadeAunitArgs),
      true,
    );

    for (const candidate of [
      { ...exactFacadeAunitArgs, objectName: 'ZCL_OTHER' },
      { ...exactFacadeAunitArgs, objectType: undefined },
      { ...exactFacadeAunitArgs, coverage: true },
      { ...exactFacadeAunitArgs, withCoverage: true },
    ]) {
      assert.strictEqual(
        isMcpToolResourceAllowed(access, 'sap_quality', candidate),
        false,
      );
    }
  });

  it('fails closed for facade AUnit with read, ATC, wrong-operation, or wrong-surface envelopes', () => {
    const facadeAccess = safeFacadeAunitAccess();
    const readAccess: McpRequestAccess = {
      ...facadeAccess,
      classes: ['server', 'read'],
      scoped: {
        ...facadeAccess.scoped!,
        operationClass: 'read',
        safeExecutePolicy: undefined,
      },
    };
    assert.strictEqual(
      isMcpToolAllowed(readAccess, 'sap_quality', exactFacadeAunitArgs),
      false,
    );
    assert.strictEqual(
      isMcpToolResourceAllowed(readAccess, 'sap_quality', exactFacadeAunitArgs),
      false,
    );

    const atcAccess: McpRequestAccess = {
      ...facadeAccess,
      scoped: {
        ...facadeAccess.scoped!,
        safeExecutePolicy: atcPolicy,
      },
    };
    assert.strictEqual(
      isMcpToolResourceAllowed(atcAccess, 'sap_quality', exactFacadeAunitArgs),
      false,
    );

    const wrongSurface = safeAunitAccess();
    assert.strictEqual(
      isMcpToolAllowed(wrongSurface, 'sap_quality', exactFacadeAunitArgs),
      false,
    );

    const ordinaryRead: McpRequestAccess = {
      classes: ['server', 'read'],
      destinationKeys: ['tst-adt'],
    };
    assert.strictEqual(
      isMcpToolAllowed(ordinaryRead, 'sap_quality', exactFacadeAunitArgs),
      false,
    );
    assert.strictEqual(
      isMcpToolAllowed(ordinaryRead, 'sap_quality', {
        ...exactFacadeAunitArgs,
        action: 'syntax_check',
      }),
      true,
    );
  });

  it('keeps scoped facade read actions fail-closed', () => {
    const access = safeFacadeAunitAccess();
    for (const action of [
      'syntax_check',
      'lint',
      'lint_and_fix',
      'list_rules',
    ] as const) {
      const args = { ...exactFacadeAunitArgs, action };
      assert.strictEqual(isMcpToolAllowed(access, 'sap_quality', args), false);
      assert.strictEqual(
        isMcpToolResourceAllowed(access, 'sap_quality', args),
        false,
      );
    }
  });

  it('admits facade atc_run only for the exact signed ATC object scope', () => {
    const access = safeFacadeAtcAccess();
    assert.strictEqual(
      isMcpToolAllowed(access, 'sap_quality', exactFacadeAtcArgs),
      true,
    );
    assert.strictEqual(
      isMcpToolResourceAllowed(access, 'sap_quality', exactFacadeAtcArgs),
      true,
    );

    const wrongKeyCandidates = [
      {
        ...exactFacadeAtcArgs,
        scope: {
          kind: 'objects',
          objects: [{ objectType: 'CLAS', objectName: 'ZCL_OTHER' }],
        },
      },
      {
        ...exactFacadeAtcArgs,
        scope: {
          kind: 'objects',
          objects: [{ objectType: undefined, objectName: 'ZCL_RELEASE_GATE' }],
        },
      },
      {
        ...exactFacadeAtcArgs,
        scope: {
          kind: 'objects',
          objects: [
            { objectType: 'CLAS', objectName: 'ZCL_RELEASE_GATE' },
            { objectType: 'CLAS', objectName: 'ZCL_OTHER' },
          ],
        },
      },
    ];
    for (const candidate of wrongKeyCandidates) {
      assert.strictEqual(
        isMcpToolResourceAllowed(access, 'sap_quality', candidate),
        false,
      );
    }
  });

  it('fails closed exact ATC package objects because expansion is unknowable', () => {
    const packageObjectAccess = safeFacadeAtcAccess();
    packageObjectAccess.scoped = {
      ...packageObjectAccess.scoped!,
      resourceKeys: ['DEVC:ZRELEASE'],
      safeExecutePolicy: { ...atcPolicy, maxObjects: 1, maxPackages: 1 },
    };

    const packageObjectScope = {
      kind: 'objects',
      objects: [{ objectType: 'DEVC', objectName: 'ZRELEASE' }],
    };
    assert.strictEqual(
      isMcpToolResourceAllowed(packageObjectAccess, 'sap_quality', {
        ...exactFacadeAtcArgs,
        scope: packageObjectScope,
      }),
      false,
      'an exact package reference still expands server-side beyond the signed object set',
    );

    const fineGrainedAccess = safeAccess();
    fineGrainedAccess.scoped = {
      ...fineGrainedAccess.scoped!,
      resourceKeys: ['DEVC:ZRELEASE'],
      safeExecutePolicy: { ...atcPolicy, maxObjects: 1, maxPackages: 1 },
    };
    assert.strictEqual(
      isMcpToolResourceAllowed(fineGrainedAccess, 'atc_run', {
        ...exactAtcArgs,
        scope: packageObjectScope,
      }),
      false,
      'fine-grained ATC uses the same fail-closed container admission',
    );
  });

  it('fails closed facade ATC package, transport, object-count, and variant-count mismatches', () => {
    const access = safeFacadeAtcAccess();
    for (const scope of [
      { kind: 'package', packageName: 'ZRELEASE' },
      { kind: 'transport_request', trkorr: 'TSTK900001' },
    ]) {
      assert.strictEqual(
        isMcpToolResourceAllowed(access, 'sap_quality', {
          ...exactFacadeAtcArgs,
          scope,
        }),
        false,
      );
    }

    const objectCountAccess = safeFacadeAtcAccess();
    objectCountAccess.scoped = {
      ...objectCountAccess.scoped!,
      resourceKeys: ['CLAS:ZCL_RELEASE_GATE', 'PROG:ZRELEASE_REPORT'].sort(
        (left, right) => left.localeCompare(right),
      ),
      safeExecutePolicy: { ...atcPolicy, maxObjects: 1 },
    };
    assert.strictEqual(
      isMcpToolResourceAllowed(objectCountAccess, 'sap_quality', {
        ...exactFacadeAtcArgs,
        scope: {
          kind: 'objects',
          objects: [
            { objectType: 'CLAS', objectName: 'ZCL_RELEASE_GATE' },
            { objectType: 'PROG', objectName: 'ZRELEASE_REPORT' },
          ],
        },
      }),
      false,
      'two exact objects exceed the signed maxObjects=1 count bound',
    );

    const variantCountAccess = safeFacadeAtcAccess();
    variantCountAccess.scoped = {
      ...variantCountAccess.scoped!,
      safeExecutePolicy: { ...atcPolicy, maxVariants: 0 },
    };
    assert.strictEqual(
      isMcpToolResourceAllowed(
        variantCountAccess,
        'sap_quality',
        exactFacadeAtcArgs,
      ),
      false,
      'the single effective ATC variant exceeds a zero maxVariants bound',
    );
  });

  it('fails closed facade ATC with read, AUnit, wrong-surface, and ordinary-read envelopes', () => {
    const facadeAccess = safeFacadeAtcAccess();
    const readAccess: McpRequestAccess = {
      ...facadeAccess,
      classes: ['server', 'read'],
      scoped: {
        ...facadeAccess.scoped!,
        operationClass: 'read',
        safeExecutePolicy: undefined,
      },
    };
    assert.strictEqual(
      isMcpToolAllowed(readAccess, 'sap_quality', exactFacadeAtcArgs),
      false,
    );
    assert.strictEqual(
      isMcpToolResourceAllowed(readAccess, 'sap_quality', exactFacadeAtcArgs),
      false,
    );

    const aunitAccess = safeFacadeAunitAccess();
    assert.strictEqual(
      isMcpToolResourceAllowed(aunitAccess, 'sap_quality', exactFacadeAtcArgs),
      false,
    );

    const wrongSurface = safeAccess();
    assert.strictEqual(
      isMcpToolAllowed(wrongSurface, 'sap_quality', exactFacadeAtcArgs),
      false,
    );

    const ordinaryRead: McpRequestAccess = {
      classes: ['server', 'read'],
      destinationKeys: ['tst-adt'],
    };
    assert.strictEqual(
      isMcpToolAllowed(ordinaryRead, 'sap_quality', exactFacadeAtcArgs),
      false,
    );
  });

  it('keeps scoped facade read actions fail-closed for an ATC grant', () => {
    const access = safeFacadeAtcAccess();
    for (const action of [
      'syntax_check',
      'lint',
      'lint_and_fix',
      'list_rules',
    ] as const) {
      const args = { ...exactFacadeAtcArgs, action };
      assert.strictEqual(isMcpToolAllowed(access, 'sap_quality', args), false);
      assert.strictEqual(
        isMcpToolResourceAllowed(access, 'sap_quality', args),
        false,
      );
    }
  });

  it('dispatches facade atc_run through the existing safe-execute machinery for an exact grant', async () => {
    const target = new CapturingServer();
    const events: string[] = [];
    const access = safeFacadeAtcAccess();
    const server = destinationModeServer(target as unknown as McpServer, {
      requestAccess: () => access,
      consumeExecutionAuthorization: async (input) => {
        events.push(`consume:${input.operationId}`);
        return true;
      },
      executeWithDeadline: async ({ operation }) => await operation(),
      reportExecutionOutcome: async ({ outcome }) => {
        events.push(`outcome:${outcome}`);
        return true;
      },
    });
    server.tool('sap_quality', {}, async () => {
      events.push('handler');
      return { content: [{ type: 'text' as const, text: 'permitted' }] };
    });

    const result = await target.handlers.get('sap_quality')!(
      exactFacadeAtcArgs,
      { sessionId: 'session-1' },
    );

    assert.strictEqual(result.isError, undefined);
    assert.deepStrictEqual(events, [
      'consume:atc_run',
      'handler',
      'outcome:succeeded',
    ]);
  });

  it('dispatches facade unit_tests through the existing safe-execute machinery for an exact grant', async () => {
    const target = new CapturingServer();
    const events: string[] = [];
    const access = safeFacadeAunitAccess();
    const server = destinationModeServer(target as unknown as McpServer, {
      requestAccess: () => access,
      consumeExecutionAuthorization: async (input) => {
        events.push(`consume:${input.operationId}`);
        return true;
      },
      executeWithDeadline: async ({ operation }) => await operation(),
      reportExecutionOutcome: async ({ outcome }) => {
        events.push(`outcome:${outcome}`);
        return true;
      },
    });
    server.tool('sap_quality', {}, async () => {
      events.push('handler');
      return { content: [{ type: 'text' as const, text: 'permitted' }] };
    });

    const result = await target.handlers.get('sap_quality')!(
      exactFacadeAunitArgs,
      { sessionId: 'session-1' },
    );

    assert.strictEqual(result.isError, undefined);
    assert.deepStrictEqual(events, [
      'consume:run_unit_tests',
      'handler',
      'outcome:succeeded',
    ]);
  });
});
