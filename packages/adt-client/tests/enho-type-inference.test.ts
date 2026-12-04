/**
 * Type inference for the discovery-mediated ENHO/XHH read contract.
 * If this file compiles, contract-to-client inference is working.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import type { BadiResponse } from '@abapify/adt-contracts';
import { createAdtClient } from '../src/index';

type IsAny<T> = 0 extends 1 & T ? true : false;
type MutuallyAssignable<Actual, Expected> =
  IsAny<Actual> extends true
    ? false
    : IsAny<Expected> extends true
      ? false
      : [Actual] extends [Expected]
        ? [Expected] extends [Actual]
          ? true
          : false
        : false;

describe('ENHO/XHH type inference', () => {
  it('infers the typed GET response without adding write methods', () => {
    const client = createAdtClient({
      baseUrl: 'https://example.com',
      username: 'test',
      password: 'test',
      client: '100',
      language: 'EN',
    });

    type Response = Awaited<
      ReturnType<typeof client.adt.enhancements.enhoxhhDiscovery.get>
    >;
    const responseCheck: MutuallyAssignable<Response, BadiResponse> = true;
    const responseNotNever: [Response] extends [never] ? false : true = true;
    const responseNotAny: IsAny<Response> = false;
    type Payload = Response['enhancementImplementation'];
    const payloadNotAny: IsAny<Payload> = false;
    const metadataCheck: Payload extends {
      name: string;
      type: string;
    }
      ? true
      : false = true;
    const optionalMetadataKeysCheck: [
      'masterLanguage' extends keyof Payload ? true : false,
      'responsible' extends keyof Payload ? true : false,
      'masterSystem' extends keyof Payload ? true : false,
      'abapLanguageVersion' extends keyof Payload ? true : false,
    ] extends [true, true, true, true]
      ? true
      : false = true;

    type ServiceResult = Awaited<
      ReturnType<typeof client.services.enhancementImplementations.get>
    >;
    const serviceResponseCheck: ServiceResult['response'] extends BadiResponse
      ? true
      : false = true;
    const serviceUriCheck: ServiceResult['objectUri'] extends string
      ? true
      : false = true;

    assert.ok(responseCheck);
    assert.ok(responseNotNever);
    assert.equal(responseNotAny, false);
    assert.equal(payloadNotAny, false);
    assert.ok(metadataCheck);
    assert.ok(optionalMetadataKeysCheck);
    assert.ok(serviceResponseCheck);
    assert.ok(serviceUriCheck);
    assert.equal(
      typeof client.adt.enhancements.enhoxhhDiscovery.get,
      'function',
    );
    assert.equal(
      typeof client.services.enhancementImplementations.get,
      'function',
    );
    assert.deepEqual(
      Object.keys(client.adt.enhancements.enhoxhhDiscovery).sort(),
      ['get'],
    );
  });
});
