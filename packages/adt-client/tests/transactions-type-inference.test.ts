/** Compile-time inference coverage for discovery-mediated transaction reads. */
import { describe, it } from 'node:test';
import assert from 'node:assert';
import type {
  TransactionAffV1,
  TransactionMetadataResponse,
} from '@abapify/adt-contracts';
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

describe('transaction type inference', () => {
  it('infers metadata and AFF source response types', () => {
    const client = createAdtClient({
      baseUrl: 'https://example.com',
      username: 'test',
      password: 'test',
      client: '100',
      language: 'EN',
    });
    type Metadata = Awaited<ReturnType<typeof client.adt.transactions.get>>;
    type Source = Awaited<ReturnType<typeof client.adt.transactions.getSource>>;
    const metadataCheck: MutuallyAssignable<
      Metadata,
      TransactionMetadataResponse
    > = true;
    const sourceCheck: MutuallyAssignable<Source, TransactionAffV1> = true;
    assert.ok(metadataCheck);
    assert.ok(sourceCheck);
    assert.equal(typeof client.adt.transactions.get, 'function');
    assert.equal(typeof client.adt.transactions.getSource, 'function');
  });
});
