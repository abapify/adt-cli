/**
 * Command-level failure diagnostics for the atc plugin.
 *
 * Mocked ADT client failures must surface as bounded, allowlisted command
 * failures: stage, low-level error category and HTTP status only — never
 * server text, URLs, bodies or ABAP identifiers.
 */

import { describe, it, expect } from 'vitest';

import { atcCommand } from '@abapify/adt-atc/commands/atc';

function makeCtx(client: unknown) {
  const lines: string[] = [];
  return {
    lines,
    ctx: {
      cwd: process.cwd(),
      config: {},
      adtSystemName: 'MOCK',
      logger: {
        debug: () => {},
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
    url: '/sap/bc/adt/atc/worklists',
    rawBody: 'ZCL_SECRET_IDENTIFIER failed for ZFOO_PACKAGE',
  });
}

const customizingClient = (failingStage: 'create' | 'run') => ({
  adt: {
    atc: {
      customizing: {
        get: async () => ({
          customizing: {
            properties: {
              property: [{ name: 'systemCheckVariant', value: 'DEFAULT' }],
            },
          },
        }),
      },
      worklists: {
        create: async () => {
          if (failingStage === 'create') throw adtHttpError(500);
          return { worklistRun: { worklistId: 'WL1' } };
        },
        get: async () => ({ worklist: { id: 'WL1' } }),
      },
      checkvariants: {
        formtemplate: async () => {
          throw new Error('not used in this scenario');
        },
      },
      runs: {
        post: async () => {
          if (failingStage === 'run') throw adtHttpError(500);
        },
      },
    },
  },
});

describe('atc command failure diagnostics', () => {
  it('reports a bounded http_error with the worklist_create stage', async () => {
    const { ctx } = makeCtx(customizingClient('create'));

    await expect(
      atcCommand.execute!(
        { package: 'ZFOO', variant: 'DEFAULT', format: 'console' },
        ctx as never,
      ),
    ).rejects.toMatchObject({
      code: 'http_error',
      stage: 'atc.worklist_create',
      status: 500,
      message: 'atc.worklist_create failed (HTTP 500)',
    });
  });

  it('reports a bounded http_error with the run stage', async () => {
    const { ctx } = makeCtx(customizingClient('run'));

    await expect(
      atcCommand.execute!(
        { package: 'ZFOO', variant: 'DEFAULT', format: 'console' },
        ctx as never,
      ),
    ).rejects.toMatchObject({
      code: 'http_error',
      stage: 'atc.run',
      status: 500,
      message: 'atc.run failed (HTTP 500)',
    });
  });

  it('never leaks ADT URLs, bodies or identifiers through the diagnostic', async () => {
    const { ctx } = makeCtx(customizingClient('create'));

    const failure = await atcCommand.execute!(
      { package: 'ZFOO', variant: 'DEFAULT', format: 'console' },
      ctx as never,
    ).catch((error: Error) => error);

    const message =
      failure instanceof Error ? failure.message : String(failure);
    expect(message).not.toContain('/sap/bc/adt');
    expect(message).not.toContain('ZCL_SECRET_IDENTIFIER');
    expect(message).not.toContain('ZFOO_PACKAGE');
  });
});
