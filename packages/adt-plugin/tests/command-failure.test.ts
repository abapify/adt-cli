/**
 * Unit tests for the bounded CLI command failure classification.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { CliCommandFailure, classifyCommandFailure } from '../src/index';

/** AdtError-shaped failure as the ADT client throws it. */
function adtHttpError(
  status: number,
  message: string,
  rawBody = '<exc:exception>ZCL_SECRET_IDENTIFIER</exc:exception>',
): Error {
  return Object.assign(new Error(`HTTP ${status}: ${message}`), {
    name: 'AdtError',
    status,
    statusText: message,
    url: '/sap/bc/adt/atc/worklists',
    rawBody,
  });
}

describe('classifyCommandFailure', () => {
  it('classifies ADT HTTP failures with the bounded status only', () => {
    const failure = classifyCommandFailure(
      'atc.worklist_create',
      adtHttpError(
        500,
        'Internal Server Error - OBJECT_NOT_FOUND ZCL_SECRET',
        '<exc:exception>ZCL_SECRET_IDENTIFIER</exc:exception>',
      ),
    );

    assert.ok(failure instanceof CliCommandFailure);
    assert.equal(failure.code, 'http_error');
    assert.equal(failure.stage, 'atc.worklist_create');
    assert.equal(failure.status, 500);
    assert.equal(failure.message, 'atc.worklist_create failed (HTTP 500)');
  });

  it('never renders server text, URLs or identifiers from the cause', () => {
    const cause = adtHttpError(500, 'Internal Server Error');
    const failure = classifyCommandFailure('aunit.testrun', cause);

    assert.ok(!failure.message.includes(cause.message));
    const url = (cause as Error & { url: string }).url;
    assert.ok(!failure.message.includes(url));
    assert.ok(!failure.message.includes('ZCL_SECRET'));
    assert.ok(!failure.message.includes('exc:exception'));
  });

  it('classifies transport failures from system codes', () => {
    const cause = Object.assign(new Error('getaddrinfo failed'), {
      code: 'ENOTFOUND',
    });
    const failure = classifyCommandFailure('aunit.testrun', cause);

    assert.equal(failure.code, 'transport_error');
    assert.equal(failure.status, undefined);
    assert.equal(failure.message, 'aunit.testrun failed');
    assert.ok(!failure.message.includes('getaddrinfo'));
  });

  it('reads statuses and codes through the cause chain', () => {
    const statusFailure = classifyCommandFailure(
      'atc.run',
      new Error('wrapped', { cause: adtHttpError(404, 'Not Found') }),
    );
    assert.equal(statusFailure.code, 'http_error');
    assert.equal(statusFailure.status, 404);

    const transportFailure = classifyCommandFailure(
      'atc.run',
      new Error('wrapped', {
        cause: Object.assign(new Error('connection refused'), {
          code: 'ECONNREFUSED',
        }),
      }),
    );
    assert.equal(transportFailure.code, 'transport_error');
  });

  it('keeps the original error as the cause for programmatic consumers', () => {
    const cause = adtHttpError(503, 'Service Unavailable');
    const failure = classifyCommandFailure('atc.worklist_get', cause);
    assert.equal(failure.cause, cause);
  });

  it('classifies untyped failures as client errors without leaking text', () => {
    const failure = classifyCommandFailure(
      'aunit.testrun',
      new Error('Cannot read properties of undefined (reading abap_object)'),
    );

    assert.equal(failure.code, 'client_error');
    assert.equal(failure.status, undefined);
    assert.equal(failure.message, 'aunit.testrun failed');
    assert.ok(!failure.message.includes('abap_object'));
  });

  it('rejects statuses outside the HTTP range', () => {
    const failure = classifyCommandFailure(
      'aunit.testrun',
      Object.assign(new Error('weird'), { status: 99999 }),
    );
    assert.equal(failure.code, 'client_error');
    assert.equal(failure.status, undefined);
  });

  it('rejects non-integer status values', () => {
    const failure = classifyCommandFailure(
      'aunit.testrun',
      Object.assign(new Error('fractional'), { status: 500.5 }),
    );
    assert.equal(failure.code, 'client_error');
    assert.equal(failure.status, undefined);
  });

  it('classifies broken pipes as transport failures', () => {
    const failure = classifyCommandFailure(
      'atc.run',
      Object.assign(new Error('write failed'), { code: 'EPIPE' }),
    );
    assert.equal(failure.code, 'transport_error');
  });

  it('classifies local file permission failures as client errors', () => {
    // EACCES from an unreadable --from-file is a filesystem failure, not a
    // transport one; the diagnostic stays bounded either way.
    const failure = classifyCommandFailure(
      'aunit.setup',
      Object.assign(new Error('read ENOENT: missing.aunit'), {
        code: 'EACCES',
      }),
    );
    assert.equal(failure.code, 'client_error');
  });
});
