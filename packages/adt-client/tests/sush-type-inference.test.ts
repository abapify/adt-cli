/**
 * Type inference for the read-only authorization default contract.
 * If this file compiles, contract-to-client inference is working.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import type {
  AuthorizationDefaultPayload,
  AuthorizationDefaultResponse,
} from '@abapify/adt-contracts';
import { createAdtClient } from '../src/index';

describe('authorization default type inference', () => {
  it('infers the typed GET response without write methods', () => {
    const client = createAdtClient({
      baseUrl: 'https://example.com',
      username: 'test',
      password: 'test',
      client: '100',
      language: 'EN',
    });

    type Response = Awaited<ReturnType<typeof client.adt.sush.get>>;
    const responseCheck: Response extends AuthorizationDefaultResponse
      ? true
      : false = true;
    const responseNotNever: [Response] extends [never] ? false : true = true;
    type Payload = Extract<Response, { sush: unknown }>['sush'];
    const payloadCheck: Payload extends AuthorizationDefaultPayload
      ? true
      : false = true;
    const metadataCheck: Payload extends {
      name: string;
      type: string;
      content: { authObjects: unknown };
    }
      ? true
      : false = true;

    type ServiceResult = Awaited<
      ReturnType<typeof client.services.authorizationDefaults.get>
    >;
    const serviceResponseCheck: ServiceResult['response'] extends AuthorizationDefaultResponse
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
    assert.equal(typeof client.adt.sush.get, 'function');
    assert.equal(typeof client.services.authorizationDefaults.get, 'function');
    assert.equal(
      (client.adt.sush as Record<string, unknown>)['put'],
      undefined,
    );
    assert.equal(
      (client.adt.sush as Record<string, unknown>)['delete'],
      undefined,
    );
  });
});
