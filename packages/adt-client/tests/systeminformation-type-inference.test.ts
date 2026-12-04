/**
 * System information type inference for the current client.adt contract
 * surface. If this file compiles, contract-to-client inference is working.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import type { SystemInformationJson } from '@abapify/adt-schemas';
import { createAdtClient } from '../src/index';

describe('System Information Type Inference', () => {
  it('infers the typed getSystemInfo response through client.adt', () => {
    const client = createAdtClient({
      baseUrl: 'https://example.com',
      username: 'test',
      password: 'test',
      client: '100',
      language: 'EN',
    });

    type Actual = Awaited<
      ReturnType<typeof client.adt.core.http.systeminformation.getSystemInfo>
    >;
    const responseCheck: Actual extends SystemInformationJson ? true : false =
      true;
    const responseNotNever: [Actual] extends [never] ? false : true = true;

    const typedResponse: SystemInformationJson = {
      systemID: 'NPL',
      client: '001',
      userName: 'DEVELOPER',
      userFullName: 'Test User',
      language: 'EN',
    };

    assert.ok(responseCheck);
    assert.ok(responseNotNever);
    assert.strictEqual(typedResponse.systemID, 'NPL');
    assert.equal(
      typeof client.adt.core.http.systeminformation.getSystemInfo,
      'function',
    );
  });

  it('keeps documented response fields type-accessible', () => {
    const client = createAdtClient({
      baseUrl: 'https://example.com',
      username: 'test',
      password: 'test',
      client: '100',
      language: 'EN',
    });

    type Response = Awaited<
      ReturnType<typeof client.adt.core.http.systeminformation.getSystemInfo>
    >;
    type SystemId = Response['systemID'];
    type Client = Response['client'];
    type UserName = Response['userName'];
    type Language = Response['language'];

    const systemIdCheck: SystemId extends string | undefined ? true : false =
      true;
    const clientCheck: Client extends string | undefined ? true : false = true;
    const userNameCheck: UserName extends string | undefined ? true : false =
      true;
    const languageCheck: Language extends string | undefined ? true : false =
      true;

    assert.ok(systemIdCheck);
    assert.ok(clientCheck);
    assert.ok(userNameCheck);
    assert.ok(languageCheck);
    assert.equal(
      typeof client.adt.core.http.systeminformation.getSystemInfo,
      'function',
    );
  });
});
