/**
 * Type inference for the discovery-mediated ENHO/XHH read contract.
 * If this file compiles, contract-to-client inference is working.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import type { BadiResponse } from '@abapify/adt-contracts';
import { createAdtClient } from '../src/index';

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
    const responseCheck: Response extends BadiResponse ? true : false = true;
    const responseNotNever: [Response] extends [never] ? false : true = true;
    type Payload = Response['enhancementImplementation'];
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
    assert.equal(
      (client.adt.enhancements.enhoxhhDiscovery as Record<string, unknown>)[
        'put'
      ],
      undefined,
    );
    assert.equal(
      (client.adt.enhancements.enhoxhhDiscovery as Record<string, unknown>)[
        'delete'
      ],
      undefined,
    );
  });
});
