/**
 * Command-level failure diagnostics for the aunit plugin.
 *
 * Mocked ADT client failures must surface as bounded, allowlisted command
 * failures: stage, low-level error category and HTTP status only — never
 * server text, URLs, bodies or ABAP identifiers.
 */

import { describe, it, expect } from 'vitest';

import { aunitCommand } from '../../src/commands/aunit';

function makeCtx(client: unknown) {
  const lines: string[] = [];
  return {
    lines,
    ctx: {
      cwd: process.cwd(),
      config: {},
      adtSystemName: 'MOCK',
      logger: {
        debug: () => undefined,
        info: (message: string) => lines.push(message),
        warn: (message: string) => lines.push(message),
        error: (message: string) => lines.push(message),
      },
      getAdtClient: async () => client,
    },
  };
}

function adtHttpError(status: number): Error {
  return Object.assign(new Error(`HTTP ${status}: Service Unavailable`), {
    name: 'AdtError',
    status,
    statusText: 'Service Unavailable',
    url: '/sap/bc/adt/aunit/testruns',
    rawBody: 'ZCL_SECRET_IDENTIFIER failed in ZFOO_PACKAGE',
  });
}

describe('aunit command failure diagnostics', () => {
  it('reports a bounded http_error with stage and status on ADT failure', async () => {
    const { ctx } = makeCtx({
      adt: {
        aunit: {
          testruns: {
            post: async () => {
              throw adtHttpError(500);
            },
          },
        },
      },
    });

    await expect(
      aunitCommand.execute!(
        { package: 'ZFOO', format: 'console' },
        ctx as never,
      ),
    ).rejects.toMatchObject({
      code: 'http_error',
      stage: 'aunit.testrun',
      status: 500,
      message: 'aunit.testrun failed (HTTP 500)',
    });
  });

  it('never leaks ADT URLs, bodies or identifiers through the diagnostic', async () => {
    const { ctx } = makeCtx({
      adt: {
        aunit: {
          testruns: {
            post: async () => {
              throw adtHttpError(500);
            },
          },
        },
      },
    });

    // A resolving command must fail the test, not satisfy the leak checks
    // with an undefined error.
    const failure = await aunitCommand.execute!(
      { package: 'ZFOO', format: 'console' },
      ctx as never,
    ).then(
      () => {
        throw new Error('expected the command to reject');
      },
      (error: Error) => error,
    );

    expect(failure).toBeInstanceOf(Error);
    const message = failure.message;
    expect(message).not.toContain('/sap/bc/adt');
    expect(message).not.toContain('ZCL_SECRET_IDENTIFIER');
    expect(message).not.toContain('ZFOO_PACKAGE');
    expect(message).not.toContain('ZFOO');
    // The preserved cause must not be rendered into the diagnostic either.
    expect(message).not.toContain(String(failure.cause ?? '').slice(0, 40));
  });

  it('reports transport failures without a status', async () => {
    const cause = Object.assign(new Error('connect ECONNREFUSED 10.0.0.1'), {
      code: 'ECONNREFUSED',
    });
    const { ctx } = makeCtx({
      adt: {
        aunit: {
          testruns: {
            post: async () => {
              throw new Error('fetch failed', { cause });
            },
          },
        },
      },
    });

    await expect(
      aunitCommand.execute!(
        { package: 'ZFOO', format: 'console' },
        ctx as never,
      ),
    ).rejects.toMatchObject({
      code: 'transport_error',
      stage: 'aunit.testrun',
      message: 'aunit.testrun failed',
    });
  });
});
