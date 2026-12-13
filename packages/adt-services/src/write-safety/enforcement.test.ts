import { describe, expect, it } from 'vitest';
import type { HttpRequestOptions } from '@abapify/adt-contracts';
import type { AdtClient } from '@abapify/adt-client';
import type { CliCommandPlugin, CliContext } from '@abapify/adt-plugin';
import { deleteAdtObjectByUri } from '../services/object-deletion/service';
import type { WriteSafetyAuditEvent, WriteSafetyAuditSink } from './audit';
import { WriteSafetyAuditError } from './audit';
import {
  runWriteSafetySdkOperation,
  WriteSafetySdkActivationError,
  WriteSafetySdkOperationDeniedError,
} from './enforcement';
import type {
  WriteSafetyOperationInvocation,
  WriteSafetyPolicy,
} from './policy-types';
import {
  createWriteSafetyRuntimeScope,
  currentWriteSafetyRuntimeContext,
  runWithWriteSafetyRuntimeScope,
  setCurrentWriteSafetyRuntimeContext,
  WriteSafetyEffectiveTransportDenialError,
  writeSafetyEffectiveTransportRequestInterceptor,
} from './runtime';

const INPUT_TASK = 'DEVK900002';
const PARENT_REQUEST = 'DEVK900001';

function writePolicy(
  overrides: Partial<WriteSafetyPolicy> = {},
): WriteSafetyPolicy {
  return {
    readOnly: false,
    allowWrites: true,
    allowDestructiveDelete: true,
    ...overrides,
  };
}

function readTransportInvocation(): WriteSafetyOperationInvocation {
  return {
    surface: 'sdk',
    operation: 'CtsTransportLifecycleService.getTransport',
    transportRequest: INPUT_TASK,
  };
}

function deleteTransportInvocation(
  transportRequest = INPUT_TASK,
): WriteSafetyOperationInvocation {
  return {
    surface: 'sdk',
    operation: 'CtsTransportLifecycleService.delete',
    transportRequest,
  };
}

function mutationRequest(corrNr: string): HttpRequestOptions {
  return {
    method: 'DELETE',
    url: 'https://sap.example.invalid/sap/bc/adt/oo/classes/z_test',
    query: { corrNr },
    headers: {},
  };
}

function deferred(): {
  promise: Promise<void>;
  resolve: () => void;
} {
  let resolvePromise: (() => void) | undefined;
  const promise = new Promise<void>((resolve) => {
    resolvePromise = resolve;
  });
  return {
    promise,
    resolve: () => resolvePromise?.(),
  };
}

function recordingSink(events: WriteSafetyAuditEvent[]): WriteSafetyAuditSink {
  return {
    append(event) {
      events.push(event);
    },
  };
}

function throwingSink(): WriteSafetyAuditSink {
  return {
    append() {
      throw new Error('simulated audit disk failure');
    },
  };
}

function deleteByUriInvocation(): WriteSafetyOperationInvocation {
  return {
    surface: 'sdk',
    operation: 'deleteAdtObjectByUri',
    objectType: 'CLAS',
    objectName: 'Z_PLUGIN_SHAPED_OBJECT',
    transportRequest: INPUT_TASK,
  };
}

function pluginContext(): CliContext {
  const noop = () => undefined;
  return {
    cwd: process.cwd(),
    config: {},
    logger: {
      debug: noop,
      info: noop,
      warn: noop,
      error: noop,
    },
  };
}

function createDeleteByUriPlugin(calls: string[]): CliCommandPlugin & {
  execute: NonNullable<CliCommandPlugin['execute']>;
} {
  const client = {
    fetch: async (
      ...args: Parameters<AdtClient['fetch']>
    ): Promise<unknown> => {
      calls.push(`${args[1]?.method ?? 'GET'} ${args[0]}`);
      return undefined;
    },
  } as unknown as AdtClient;

  const plugin = {
    name: 'write-safety-delete-by-uri-fixture',
    description:
      'Plugin-shaped fixture that composes a shared service operation',
    async execute() {
      await deleteAdtObjectByUri(
        client,
        '/sap/bc/adt/oo/classes/z_plugin_shaped_object',
        INPUT_TASK,
      );
    },
  } satisfies CliCommandPlugin;

  return plugin;
}

describe('explicit SDK write-safety enforcement', () => {
  it('allows an ordinary inventoried read according to policy and invokes the callback', () => {
    let invoked = false;

    const result = runWriteSafetySdkOperation(
      {
        policy: { readOnly: true },
        invocations: [readTransportInvocation()],
      },
      () => {
        invoked = true;
        return 'read-result';
      },
    );

    expect(result).toBe('read-result');
    expect(invoked).toBe(true);
  });

  it('denies a configured mutation before the operation callback can dispatch', () => {
    const policy = writePolicy({ denyTransports: [INPUT_TASK] });
    let invoked = false;

    let caught: unknown;
    try {
      runWriteSafetySdkOperation(
        { policy, invocations: [deleteTransportInvocation()] },
        () => {
          invoked = true;
        },
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(WriteSafetySdkOperationDeniedError);
    const denial = caught as WriteSafetySdkOperationDeniedError;
    expect(denial.operation).toBe('CtsTransportLifecycleService.delete');
    expect(denial.decision.reasonCode).toBe('WRITE_SAFETY_TRANSPORT_DENIED');
    expect(denial.message).not.toContain(INPUT_TASK);
    expect(invoked).toBe(false);
  });

  it('records initial deny audit semantics without weakening the denial when audit fails', () => {
    const events: WriteSafetyAuditEvent[] = [];
    const audit = {
      correlationId: '11111111-1111-4111-8111-111111111111',
      sink: recordingSink(events),
    };
    const policy = writePolicy({ denyTransports: [INPUT_TASK] });

    expect(() =>
      runWriteSafetySdkOperation(
        {
          policy,
          invocations: [deleteTransportInvocation()],
          audit,
        },
        () => undefined,
      ),
    ).toThrowError(WriteSafetySdkOperationDeniedError);

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      surface: 'sdk',
      operation: 'CtsTransportLifecycleService.delete',
      decision: 'deny',
      evaluationPoint: 'surface',
      correlationId: audit.correlationId,
    });

    expect(() =>
      runWriteSafetySdkOperation(
        {
          policy,
          invocations: [deleteTransportInvocation()],
          audit: { ...audit, sink: throwingSink() },
        },
        () => undefined,
      ),
    ).toThrowError(WriteSafetySdkOperationDeniedError);
  });

  it('fails closed before callback dispatch when a selected allow audit event cannot be written', () => {
    let invoked = false;

    expect(() =>
      runWriteSafetySdkOperation(
        {
          policy: writePolicy(),
          invocations: [deleteTransportInvocation()],
          audit: {
            correlationId: '22222222-2222-4222-8222-222222222222',
            sink: throwingSink(),
          },
        },
        () => {
          invoked = true;
        },
      ),
    ).toThrowError(WriteSafetyAuditError);
    expect(invoked).toBe(false);
  });

  it('does not audit ordinary unambiguous reads merely because a sink is configured', () => {
    let invoked = false;

    runWriteSafetySdkOperation(
      {
        policy: { readOnly: true },
        invocations: [readTransportInvocation()],
        audit: {
          correlationId: '33333333-3333-4333-8333-333333333333',
          sink: throwingSink(),
        },
      },
      () => {
        invoked = true;
      },
    );

    expect(invoked).toBe(true);
  });

  it('keeps effective corrNr pre-dispatch enforcement active inside the explicit SDK scope', async () => {
    const policy = writePolicy({ denyTransports: [PARENT_REQUEST] });

    await expect(
      runWriteSafetySdkOperation(
        { policy, invocations: [deleteByUriInvocation()] },
        async () => {
          writeSafetyEffectiveTransportRequestInterceptor(
            mutationRequest(PARENT_REQUEST),
          );
        },
      ),
    ).rejects.toBeInstanceOf(WriteSafetyEffectiveTransportDenialError);
  });

  it('isolates concurrent async operations so policy scopes do not leak', async () => {
    const release = deferred();
    const deniedPolicy = writePolicy({ denyTransports: [PARENT_REQUEST] });
    const permissivePolicy = writePolicy();

    const deniedOperation = runWriteSafetySdkOperation(
      { policy: deniedPolicy, invocations: [deleteByUriInvocation()] },
      async () => {
        await release.promise;
        writeSafetyEffectiveTransportRequestInterceptor(
          mutationRequest(PARENT_REQUEST),
        );
        return 'denied-unexpectedly-passed';
      },
    );
    const allowedOperation = runWriteSafetySdkOperation(
      { policy: permissivePolicy, invocations: [deleteByUriInvocation()] },
      async () => {
        await release.promise;
        writeSafetyEffectiveTransportRequestInterceptor(
          mutationRequest(PARENT_REQUEST),
        );
        return 'allowed';
      },
    );

    release.resolve();
    await expect(deniedOperation).rejects.toBeInstanceOf(
      WriteSafetyEffectiveTransportDenialError,
    );
    await expect(allowedOperation).resolves.toBe('allowed');
  });

  it('rejects nested activation instead of replacing an outer adapter policy', () => {
    const outerPolicy = writePolicy({ denyTransports: [PARENT_REQUEST] });
    const outerInvocations = [deleteTransportInvocation()];
    let invoked = false;

    runWithWriteSafetyRuntimeScope(createWriteSafetyRuntimeScope(), () => {
      setCurrentWriteSafetyRuntimeContext({
        policy: outerPolicy,
        invocations: outerInvocations,
      });
      const before = currentWriteSafetyRuntimeContext();

      expect(() =>
        runWriteSafetySdkOperation(
          {
            policy: writePolicy(),
            invocations: [deleteTransportInvocation()],
          },
          () => {
            invoked = true;
          },
        ),
      ).toThrowError(WriteSafetySdkActivationError);

      expect(currentWriteSafetyRuntimeContext()).toBe(before);
      expect(currentWriteSafetyRuntimeContext()?.policy).toBe(outerPolicy);
    });
    expect(invoked).toBe(false);
  });

  it('passes unrelated callback errors through unchanged', async () => {
    const synchronousError = new Error('unrelated synchronous failure');
    let caught: unknown;
    try {
      runWriteSafetySdkOperation(
        {
          policy: { readOnly: true },
          invocations: [readTransportInvocation()],
        },
        () => {
          throw synchronousError;
        },
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBe(synchronousError);
    expect(caught).not.toBeInstanceOf(WriteSafetySdkOperationDeniedError);

    const asynchronousError = new Error('unrelated asynchronous failure');
    await expect(
      runWriteSafetySdkOperation(
        {
          policy: { readOnly: true },
          invocations: [readTransportInvocation()],
        },
        async () => {
          throw asynchronousError;
        },
      ),
    ).rejects.toBe(asynchronousError);
  });

  it('rejects empty or non-SDK invocation configuration loudly', () => {
    expect(() =>
      runWriteSafetySdkOperation(
        { policy: writePolicy(), invocations: [] },
        () => undefined,
      ),
    ).toThrowError(WriteSafetySdkActivationError);

    expect(() =>
      runWriteSafetySdkOperation(
        {
          policy: writePolicy(),
          invocations: [{ surface: 'cli', operation: 'source put' }],
        },
        () => undefined,
      ),
    ).toThrowError(WriteSafetySdkActivationError);
  });

  it('leaves direct unwrapped programmatic execution honestly outside enforcement', () => {
    expect(currentWriteSafetyRuntimeContext()).toBeUndefined();
    expect(() =>
      writeSafetyEffectiveTransportRequestInterceptor(
        mutationRequest(PARENT_REQUEST),
      ),
    ).not.toThrow();
  });

  it('covers plugin-shaped direct execution honestly: unwrapped is outside, explicitly wrapped uses the seam', async () => {
    const serviceCalls: string[] = [];
    const plugin = createDeleteByUriPlugin(serviceCalls);
    const context = pluginContext();
    const policy = writePolicy({ denyTransports: [INPUT_TASK] });

    // Direct programmatic execution is not ambiently protected, even though the
    // same object satisfies the real CLI command plugin shape and the policy
    // below would deny this exact invocation if a boundary were active.
    await plugin.execute({}, context);
    expect(serviceCalls).toEqual([
      'DELETE /sap/bc/adt/oo/classes/z_plugin_shaped_object?corrNr=DEVK900002',
    ]);

    // The feasible boundary is explicit composition around the exact public
    // service operation. The policy denial happens before plugin.execute runs,
    // so the already-recorded unwrapped call remains the only service dispatch.
    let caught: unknown;
    try {
      await runWriteSafetySdkOperation(
        { policy, invocations: [deleteByUriInvocation()] },
        () => plugin.execute({}, context),
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(WriteSafetySdkOperationDeniedError);
    expect((caught as WriteSafetySdkOperationDeniedError).operation).toBe(
      'deleteAdtObjectByUri',
    );
    expect(serviceCalls).toHaveLength(1);
  });
});
