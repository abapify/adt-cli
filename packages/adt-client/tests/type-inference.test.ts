/**
 * Compile-time type inference coverage for core contract response and request
 * body types on the current client.adt architecture.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import type { ClassResponse, DiscoveryResponse } from '@abapify/adt-contracts';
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

describe('Type Inference', () => {
  it('infers the discovery response type through client.adt', () => {
    const client = createAdtClient({
      baseUrl: 'https://example.com',
      username: 'test',
      password: 'test',
      client: '100',
      language: 'EN',
    });

    type Actual = Awaited<ReturnType<typeof client.adt.discovery.getDiscovery>>;
    const responseCheck: MutuallyAssignable<Actual, DiscoveryResponse> = true;
    type Workspace = NonNullable<Actual['service']['workspace']>;

    const workspaceCountCheck: Workspace extends readonly unknown[]
      ? true
      : false = true;

    assert.ok(responseCheck);
    assert.ok(workspaceCountCheck);
    assert.equal(typeof client.adt.discovery.getDiscovery, 'function');
  });

  it('infers the class metadata response and POST body types', () => {
    const client = createAdtClient({
      baseUrl: 'https://example.com',
      username: 'test',
      password: 'test',
      client: '100',
      language: 'EN',
    });

    type GetResponse = Awaited<ReturnType<typeof client.adt.oo.classes.get>>;
    const getResponseCheck: MutuallyAssignable<GetResponse, ClassResponse> =
      true;

    type CreateBody = Parameters<typeof client.adt.oo.classes.post>[1];
    const createBodyNotAny: IsAny<CreateBody> = false;
    const createBodyAcceptsClass: ClassResponse extends CreateBody
      ? true
      : false = true;
    const testData: CreateBody = {
      abapClass: {
        name: 'ZCL_TEST',
        type: 'CLAS/OC',
        description: 'Test',
        category: 'normal',
        visibility: 'public',
        final: false,
        abstract: false,
        packageRef: {
          uri: '/test',
          type: 'DEVC/K',
          name: '$TMP',
        },
      },
    };

    assert.ok(getResponseCheck);
    assert.equal(createBodyNotAny, false);
    assert.ok(createBodyAcceptsClass);
    assert.equal(testData.abapClass.name, 'ZCL_TEST');
    assert.equal(typeof client.adt.oo.classes.post, 'function');
  });
});
