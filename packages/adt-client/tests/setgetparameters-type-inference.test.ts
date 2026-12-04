/**
 * Type inference for the read-only SET/GET parameter contract.
 * If this file compiles, contract-to-client inference is working.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import type { SetGetParameterResponse } from '@abapify/adt-contracts';
import { createAdtClient } from '../src/index';

describe('SET/GET parameter type inference', () => {
  it('infers the typed GET response without write methods', () => {
    const client = createAdtClient({
      baseUrl: 'https://example.com',
      username: 'test',
      password: 'test',
      client: '100',
      language: 'EN',
    });

    type Response = Awaited<ReturnType<typeof client.adt.setgetparameters.get>>;
    const responseCheck: Response extends SetGetParameterResponse
      ? true
      : false = true;
    const responseNotNever: [Response] extends [never] ? false : true = true;
    const metadataCheck: Response['setGetParameter'] extends {
      name: string;
      type: string;
      userValue: unknown;
      currentValue: unknown;
    }
      ? true
      : false = true;

    type ServiceResult = Awaited<
      ReturnType<typeof client.services.setGetParameters.get>
    >;
    const serviceResponseCheck: ServiceResult['response'] extends SetGetParameterResponse
      ? true
      : false = true;
    const serviceUriCheck: ServiceResult['objectUri'] extends string
      ? true
      : false = true;

    assert.ok(responseCheck);
    assert.ok(responseNotNever);
    assert.ok(metadataCheck);
    assert.ok(serviceResponseCheck);
    assert.ok(serviceUriCheck);
    assert.equal(typeof client.adt.setgetparameters.get, 'function');
    assert.equal(typeof client.services.setGetParameters.get, 'function');
    assert.equal(
      (client.adt.setgetparameters as Record<string, unknown>)['put'],
      undefined,
    );
    assert.equal(
      (client.adt.setgetparameters as Record<string, unknown>)['delete'],
      undefined,
    );
  });
});
