import { describe, expect, it } from 'vitest';
import type { HttpRequestOptions } from '@abapify/adt-contracts';
import {
  createWriteSafetyRuntimeScope,
  currentWriteSafetyRuntimeContext,
  runWithWriteSafetyRuntimeScope,
  setCurrentWriteSafetyRuntimeContext,
  WriteSafetyEffectiveTransportDenialError,
  writeSafetyEffectiveTransportRequestInterceptor,
  writeSafetyRequestCorrelations,
} from './runtime';
import type {
  WriteSafetyOperationInvocation,
  WriteSafetyPolicy,
} from './policy-types';

const INPUT_TASK = 'DEVK900002';
const PARENT_REQUEST = 'DEVK900001';

function invocation(
  transportRequest = INPUT_TASK,
): WriteSafetyOperationInvocation {
  return {
    surface: 'cli',
    operation: 'source put',
    objectType: 'CLAS',
    objectName: 'ZCL_SECRET_OBJECT',
    transportRequest,
  };
}

function writePolicy(
  overrides: Partial<WriteSafetyPolicy> = {},
): WriteSafetyPolicy {
  return {
    readOnly: false,
    allowWrites: true,
    ...overrides,
  };
}

function mutationRequest(urlCorrelation = PARENT_REQUEST): HttpRequestOptions {
  return {
    method: 'PUT',
    url: `https://sap.example.invalid/sap/bc/adt/oo/classes/zcl_secret_object/source/main?lockHandle=LOCK&corrNr=${urlCorrelation}`,
    headers: {},
  };
}

function interceptWithRuntime(
  policy: WriteSafetyPolicy,
  request: HttpRequestOptions,
  invocations: readonly WriteSafetyOperationInvocation[] = [invocation()],
): HttpRequestOptions {
  return runWithWriteSafetyRuntimeScope(createWriteSafetyRuntimeScope(), () => {
    setCurrentWriteSafetyRuntimeContext({ policy, invocations });
    return writeSafetyEffectiveTransportRequestInterceptor(request);
  });
}

describe('write-safety effective transport runtime', () => {
  it('denies a parent lock correlation before mutation even when the input task selector was allowed', () => {
    const policy = writePolicy({ denyTransports: [PARENT_REQUEST] });

    let caught: unknown;
    try {
      interceptWithRuntime(policy, mutationRequest());
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(WriteSafetyEffectiveTransportDenialError);
    const denial = caught as WriteSafetyEffectiveTransportDenialError;
    expect(denial.decision.reasonCode).toBe('WRITE_SAFETY_TRANSPORT_DENIED');
    expect(denial.message).toContain('source put');
    expect(denial.message).not.toContain(PARENT_REQUEST);
    expect(denial.message).not.toContain(INPUT_TASK);
    expect(denial.message).not.toContain('ZCL_SECRET_OBJECT');
  });

  it('uses the effective correlation for positive transport allow scope', () => {
    const policy = writePolicy({ allowTransports: [INPUT_TASK] });

    expect(() => interceptWithRuntime(policy, mutationRequest())).toThrowError(
      WriteSafetyEffectiveTransportDenialError,
    );

    try {
      interceptWithRuntime(policy, mutationRequest());
    } catch (error) {
      expect(
        (error as WriteSafetyEffectiveTransportDenialError).decision.reasonCode,
      ).toBe('WRITE_SAFETY_TRANSPORT_NOT_ALLOWED');
    }
  });

  it('allows the mutation when both selector scope and effective parent scope are admissible', () => {
    const policy = writePolicy({
      allowTransports: [INPUT_TASK, PARENT_REQUEST],
    });

    const request = mutationRequest();
    expect(interceptWithRuntime(policy, request)).toBe(request);
  });

  it('reads the effective correlation from typed-contract query objects', () => {
    const request: HttpRequestOptions = {
      method: 'PUT',
      url: 'https://sap.example.invalid/sap/bc/adt/oo/classes/zcl_test',
      query: { lockHandle: 'LOCK', corrNr: PARENT_REQUEST },
    };
    expect(writeSafetyRequestCorrelations(request)).toEqual([PARENT_REQUEST]);

    const policy = writePolicy({ denyTransports: [PARENT_REQUEST] });
    expect(() => interceptWithRuntime(policy, request)).toThrowError(
      WriteSafetyEffectiveTransportDenialError,
    );
  });

  it('mirrors adapter query serialization before extracting correlations', () => {
    const request: HttpRequestOptions = {
      method: 'PUT',
      url: 'https://sap.example.invalid/sap/bc/adt/x',
      query: {
        corrNr: [123, ['DEVK900003', 'DEVK900004'], null, undefined],
      },
    };

    expect(writeSafetyRequestCorrelations(request)).toEqual([
      '123',
      'DEVK900003,DEVK900004',
      'null',
    ]);
  });

  it('evaluates duplicate correlation parameters conjunctively', () => {
    const policy = writePolicy({ denyTransports: [PARENT_REQUEST] });
    const request: HttpRequestOptions = {
      method: 'PUT',
      url: `https://sap.example.invalid/sap/bc/adt/x?corrNr=${INPUT_TASK}&corrnr=${PARENT_REQUEST}`,
    };

    expect(writeSafetyRequestCorrelations(request)).toEqual([
      INPUT_TASK,
      PARENT_REQUEST,
    ]);
    expect(() => interceptWithRuntime(policy, request)).toThrowError(
      WriteSafetyEffectiveTransportDenialError,
    );
  });

  it('does not let a dry-run flag suppress evaluation of a materialized mutation', () => {
    const policy = writePolicy({ denyTransports: [PARENT_REQUEST] });
    const dryRunInvocation: WriteSafetyOperationInvocation = {
      surface: 'cli',
      operation: 'checkin',
      transportRequest: INPUT_TASK,
      input: { dryRun: true },
    };

    let caught: unknown;
    try {
      interceptWithRuntime(policy, mutationRequest(), [dryRunInvocation]);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(WriteSafetyEffectiveTransportDenialError);
    expect(
      (caught as WriteSafetyEffectiveTransportDenialError).decision.reasonCode,
    ).toBe('WRITE_SAFETY_TRANSPORT_DENIED');
  });

  it('is inert without an active write-safety runtime context', () => {
    const policy = writePolicy({ denyTransports: [PARENT_REQUEST] });
    void policy;
    const request = mutationRequest();
    expect(writeSafetyEffectiveTransportRequestInterceptor(request)).toBe(
      request,
    );
  });

  it('does not re-evaluate read-shaped HTTP requests', () => {
    const policy = writePolicy({ denyTransports: [PARENT_REQUEST] });
    const request = { ...mutationRequest(), method: 'GET' };
    expect(interceptWithRuntime(policy, request)).toEqual(request);
  });

  it('snapshots policy and invocation scope when activation is set', () => {
    const denyTransports = [PARENT_REQUEST];
    const invocations = [invocation()];
    const policy = writePolicy({ denyTransports });

    runWithWriteSafetyRuntimeScope(createWriteSafetyRuntimeScope(), () => {
      setCurrentWriteSafetyRuntimeContext({ policy, invocations });
      denyTransports.length = 0;
      invocations.length = 0;

      expect(() =>
        writeSafetyEffectiveTransportRequestInterceptor(mutationRequest()),
      ).toThrowError(WriteSafetyEffectiveTransportDenialError);
    });
  });

  it('keeps runtime context scoped to the async execution', () => {
    const scope = createWriteSafetyRuntimeScope();
    runWithWriteSafetyRuntimeScope(scope, () => {
      setCurrentWriteSafetyRuntimeContext({
        policy: writePolicy(),
        invocations: [invocation()],
      });
      expect(
        currentWriteSafetyRuntimeContext()?.invocations[0]?.operation,
      ).toBe('source put');
    });
    expect(currentWriteSafetyRuntimeContext()).toBeUndefined();
  });
});
