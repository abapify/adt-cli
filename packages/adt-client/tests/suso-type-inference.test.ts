/**
 * Type inference for the read-only authorization object contract.
 * If this file compiles, contract-to-client inference is working.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import type {
  AuthorizationObjectPayload,
  AuthorizationObjectResponse,
} from '@abapify/adt-contracts';
import { createAdtClient } from '../src/index';

describe('authorization object type inference', () => {
  it('infers the typed GET response without write methods', () => {
    const client = createAdtClient({
      baseUrl: 'https://example.com',
      username: 'test',
      password: 'test',
      client: '100',
      language: 'EN',
    });

    type Response = Awaited<ReturnType<typeof client.adt.suso.get>>;
    const responseCheck: Response extends AuthorizationObjectResponse
      ? true
      : false = true;
    const responseNotNever: [Response] extends [never] ? false : true = true;
    type Payload = Extract<Response, { suso: unknown }>['suso'];
    const payloadCheck: Payload extends AuthorizationObjectPayload
      ? true
      : false = true;
    const metadataCheck: Payload extends {
      name: string;
      type: string;
      content: { objectClassName: string };
    }
      ? true
      : false = true;

    type ServiceResult = Awaited<
      ReturnType<typeof client.services.authorizationObjects.get>
    >;
    const serviceResponseCheck: ServiceResult['response'] extends AuthorizationObjectResponse
      ? true
      : false = true;
    const serviceUriCheck: ServiceResult['objectUri'] extends string
      ? true
      : false = true;

    assert.ok(responseCheck);
    assert.ok(responseNotNever);
    assert.ok(payloadCheck);
    assert.ok(metadataCheck);
    assert.ok(serviceResponseCheck);
    assert.ok(serviceUriCheck);
    assert.equal(typeof client.adt.suso.get, 'function');
    assert.equal(typeof client.services.authorizationObjects.get, 'function');
    assert.equal(
      (client.adt.suso as Record<string, unknown>)['put'],
      undefined,
    );
    assert.equal(
      (client.adt.suso as Record<string, unknown>)['delete'],
      undefined,
    );
  });
});
