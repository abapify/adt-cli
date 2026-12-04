/**
 * Type inference for the read-only HTTP service (SICF) contract.
 * If this file compiles, contract-to-client inference is working.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import type {
  HttpServicePayload,
  HttpServiceResponse,
} from '@abapify/adt-contracts';
import { createAdtClient } from '../src/index';

describe('HTTP service type inference', () => {
  it('infers the typed GET response without write methods', () => {
    const client = createAdtClient({
      baseUrl: 'https://example.com',
      username: 'test',
      password: 'test',
      client: '100',
      language: 'EN',
    });

    type Response = Awaited<ReturnType<typeof client.adt.sicf.get>>;
    const responseCheck: Response extends HttpServiceResponse ? true : false =
      true;
    const responseNotNever: [Response] extends [never] ? false : true = true;
    type Payload = Extract<Response, { abap: unknown }>['abap'];
    const payloadCheck: Payload extends HttpServicePayload ? true : false =
      true;
    const metadataCheck: Payload extends {
      name: string;
      type: string;
      handler_servicehandler?: string | undefined;
      header_canonicalurl?: string | undefined;
      header_icf_name?: string | undefined;
      text_shorttext?: string | undefined;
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
      ReturnType<typeof client.services.httpServices.get>
    >;
    const serviceResponseCheck: ServiceResult['response'] extends HttpServiceResponse
      ? true
      : false = true;
    const serviceUriCheck: ServiceResult['objectUri'] extends string
      ? true
      : false = true;

    assert.ok(responseCheck);
    assert.ok(responseNotNever);
    assert.ok(payloadCheck);
    assert.ok(metadataCheck);
    assert.ok(optionalMetadataKeysCheck);
    assert.ok(serviceResponseCheck);
    assert.ok(serviceUriCheck);
    assert.equal(typeof client.adt.sicf.get, 'function');
    assert.equal(typeof client.services.httpServices.get, 'function');
    assert.equal(
      (client.adt.sicf as Record<string, unknown>)['put'],
      undefined,
    );
    assert.equal(
      (client.adt.sicf as Record<string, unknown>)['delete'],
      undefined,
    );
  });
});
