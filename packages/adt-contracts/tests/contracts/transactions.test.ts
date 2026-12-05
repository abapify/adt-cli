import { describe, expect, it } from 'vitest';
import { blueSource } from '../../src/schemas';
import {
  TransactionAffValidationError,
  transactionAffV1Schema,
  transactionsDiscoveryContract,
} from '../../src/adt/transactions';

describe('transaction discovery contract', () => {
  it('uses one discovery-mediated object segment and evidenced blue accept types', () => {
    const descriptor = transactionsDiscoveryContract.get({
      collectionUri: '/sap/bc/adt/discovered/transactions/',
      name: 'ZTRAN_TEST',
    });
    expect(descriptor.method).toBe('GET');
    expect(descriptor.path).toBe(
      '/sap/bc/adt/discovered/transactions/ztran_test',
    );
    expect(descriptor.headers?.['Accept']).toBe(
      'application/vnd.sap.adt.blues.v2+xml, application/vnd.sap.adt.blues.v1+xml',
    );
    expect(descriptor.responses?.[200]).toBe(blueSource);
  });

  it('reads source/main as typed AFF JSON', () => {
    const descriptor = transactionsDiscoveryContract.getSource({
      collectionUri: '/sap/bc/adt/discovered/transactions',
      name: 'ZTRAN_TEST',
    });
    expect(descriptor.method).toBe('GET');
    expect(descriptor.path).toBe(
      '/sap/bc/adt/discovered/transactions/ztran_test/source/main',
    );
    expect(descriptor.headers?.['Accept']).toBe('application/json');
    expect(descriptor.responses?.[200]).toBe(transactionAffV1Schema);
  });

  it('validates AFF JSON at runtime and preserves unknown extensions', () => {
    const valid = {
      formatVersion: '1',
      header: { description: 'Transaction', originalLanguage: 'en' },
      generalInformation: { transactionType: 'dialogTransaction' },
      vendorExtension: { nested: true },
    };
    expect(transactionAffV1Schema.parse(JSON.stringify(valid))).toEqual(valid);
  });

  it('rejects syntactically malformed JSON as invalid AFF', () => {
    expect(() => transactionAffV1Schema.parse('{')).toThrowError(
      TransactionAffValidationError,
    );
  });

  it.each([
    ['wrong format version', { formatVersion: '2' }],
    [
      'unknown transaction family',
      {
        formatVersion: '1',
        header: { description: 'Transaction', originalLanguage: 'en' },
        generalInformation: { transactionType: 'unknownTransaction' },
      },
    ],
  ])('rejects %s', (_label, payload) => {
    expect(() =>
      transactionAffV1Schema.parse(JSON.stringify(payload)),
    ).toThrowError(/Transaction AFF JSON is invalid or incomplete/);
  });
});
