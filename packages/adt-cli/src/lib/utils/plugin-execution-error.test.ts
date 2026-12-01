import { describe, expect, it } from 'vitest';
import { formatPluginExecutionError } from './plugin-execution-error';

describe('formatPluginExecutionError', () => {
  it('renders a typed domain failure without its stack', () => {
    const error = Object.assign(
      new Error('Source history did not prove an exact transport boundary.'),
      { code: 'manifest_inexact' },
    );
    error.stack = 'internal stack that must not reach CI logs';

    expect(formatPluginExecutionError(error)).toBe(
      '❌ Command failed [manifest_inexact]: Source history did not prove an exact transport boundary.',
    );
  });

  it('renders allow-listed diagnostic details without leaking arbitrary fields', () => {
    const error = Object.assign(
      new Error('An indexed file differs from its recorded content hash.'),
      {
        code: 'working_tree_diverged',
        details: {
          object: 'CLAS/ZCL_SAMPLE',
          path: 'src/feature/zcl_sample.clas.abap',
          token: 'must-not-be-logged',
        },
      },
    );

    const rendered = formatPluginExecutionError(error);

    expect(rendered).toContain('object=CLAS/ZCL_SAMPLE');
    expect(rendered).toContain('path=src/feature/zcl_sample.clas.abap');
    expect(rendered).not.toContain('must-not-be-logged');
  });

  it('does not stringify an arbitrary thrown value', () => {
    expect(formatPluginExecutionError({ token: 'must-not-be-logged' })).toBe(
      '❌ Command failed: unexpected failure',
    );
  });

  it('does not leak messages from untyped errors', () => {
    const error = new Error('/secret/path token=abc123');

    expect(formatPluginExecutionError(error)).toBe(
      '❌ Command failed: unexpected failure',
    );
  });

  it('renders a classified command failure with stage and HTTP status', () => {
    const cause = Object.assign(new Error('HTTP 500: Internal Server Error'), {
      name: 'AdtError',
      status: 500,
      url: '/sap/bc/adt/atc/worklists',
      rawBody: 'ZCL_SECRET_IDENTIFIER',
    });
    const error = Object.assign(
      new Error('atc.worklist_create failed (HTTP 500)', { cause }),
      {
        code: 'http_error',
        details: { stage: 'atc.worklist_create', status: '500' },
      },
    );

    const rendered = formatPluginExecutionError(error);

    expect(rendered).toBe(
      '❌ Command failed [http_error]: atc.worklist_create failed (HTTP 500) [stage=atc.worklist_create, status=500]',
    );
    // The ADT cause details never reach the log line.
    expect(rendered).not.toContain('/sap/bc/adt');
    expect(rendered).not.toContain('ZCL_SECRET');
    expect(rendered).not.toContain('Internal Server Error');
  });

  it('renders transport failures without a status', () => {
    const error = Object.assign(
      new Error('aunit.testrun failed', {
        cause: Object.assign(new Error('getaddrinfo failed'), {
          code: 'ENOTFOUND',
        }),
      }),
      { code: 'transport_error', details: { stage: 'aunit.testrun' } },
    );

    expect(formatPluginExecutionError(error)).toBe(
      '❌ Command failed [transport_error]: aunit.testrun failed [stage=aunit.testrun]',
    );
  });

  it('strips newlines and terminal control sequences from typed messages', () => {
    const error = Object.assign(
      new Error('line one\n\x1b[31mforged log line\x1b[0m\nline two'),
      { code: 'invalid_input' },
    );

    const rendered = formatPluginExecutionError(error);

    expect(rendered).toBe(
      '❌ Command failed [invalid_input]: line one forged log line line two',
    );
    expect(rendered).not.toContain('\n');
    expect(rendered).not.toContain('\x1b');
  });

  it('rejects codes that are not single-line identifiers', () => {
    const error = Object.assign(new Error('boom'), {
      code: 'fake_code\n❌ Command failed [forged]: injected',
    });

    expect(formatPluginExecutionError(error)).toBe(
      '❌ Command failed: unexpected failure',
    );
  });
});
