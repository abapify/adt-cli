import { describe, expect, it } from 'vitest';
import { fixtures } from '@abapify/adt-fixtures';
import { blueSource } from '../../src/schemas';
import {
  TransactionAffValidationError,
  transactionAffV1Schema,
  transactionsDiscoveryContract,
} from '../../src/adt/transactions';
import {
  ContractScenario,
  checkContractOperation,
  type ContractOperation,
} from './base';

class TransactionsDiscoveryScenario extends ContractScenario {
  readonly name = 'Transactions Discovery';

  readonly operations: ContractOperation[] = [
    {
      name: 'uses one discovery-mediated object segment and evidenced blue accept types',
      contract: () =>
        transactionsDiscoveryContract.get({
          collectionUri: '/sap/bc/adt/discovered/transactions/',
          name: 'ZTRAN_TEST',
        }),
      method: 'GET',
      path: '/sap/bc/adt/discovered/transactions/ztran_test',
      headers: {
        Accept:
          'application/vnd.sap.adt.blues.v2+xml, application/vnd.sap.adt.blues.v1+xml',
      },
      response: {
        status: 200,
        schema: blueSource,
      },
    },
    {
      name: 'reads source/main as typed AFF JSON',
      contract: () =>
        transactionsDiscoveryContract.getSource({
          collectionUri: '/sap/bc/adt/discovered/transactions',
          name: 'ZTRAN_TEST',
        }),
      method: 'GET',
      path: '/sap/bc/adt/discovered/transactions/ztran_test/source/main',
      headers: { Accept: 'application/json' },
      response: {
        status: 200,
        schema: transactionAffV1Schema,
        fixture: fixtures.transactions.officialAffExample,
      },
    },
  ];
}

describe('transaction discovery contract', () => {
  describe('Transactions Discovery', () => {
    const scenario = new TransactionsDiscoveryScenario();
    for (const op of scenario.operations) {
      it(op.name, async () => {
        await checkContractOperation(op);
      });
    }
  });

  it('validates AFF JSON at runtime and preserves unknown extensions', () => {
    const valid = {
      formatVersion: '1',
      header: { description: 'Transaction', originalLanguage: 'en' },
      generalInformation: {
        transactionType: 'dialogTransaction',
        nestedVendorExtension: { future: true },
      },
      vendorExtension: { nested: true },
    };
    expect(transactionAffV1Schema.parse(JSON.stringify(valid))).toEqual(valid);
  });

  it('accepts the centralized upstream AFF example as shape evidence', async () => {
    const upstream = JSON.parse(
      await fixtures.transactions.officialAffExample.load(),
    ) as unknown;
    expect(transactionAffV1Schema.parse(JSON.stringify(upstream))).toEqual(
      upstream,
    );
  });

  it('counts string bounds as Unicode code points', () => {
    const valid = {
      formatVersion: '1',
      header: {
        description: '😀'.repeat(80),
        originalLanguage: 'en',
      },
      generalInformation: { transactionType: 'dialogTransaction' },
    };
    expect(transactionAffV1Schema.parse(JSON.stringify(valid))).toEqual(valid);
  });

  it('does not invent family consistency rules beyond the upstream schema', () => {
    const valid = {
      formatVersion: '1',
      header: { description: 'Transaction', originalLanguage: 'en' },
      generalInformation: {
        transactionType: 'reportTransaction',
        dialogTransaction: { stvMaintenanceMode: 'notAllowed' },
        reportTransaction: {},
      },
    };
    expect(transactionAffV1Schema.parse(JSON.stringify(valid))).toEqual(valid);
  });

  it.each([
    [
      'unknown ABAP language version',
      {
        formatVersion: '1',
        header: {
          description: 'Transaction',
          originalLanguage: 'en',
          abapLanguageVersion: 'invented',
        },
        generalInformation: { transactionType: 'dialogTransaction' },
      },
    ],
    [
      'description over upstream maximum length',
      {
        formatVersion: '1',
        header: {
          description: 'x'.repeat(81),
          originalLanguage: 'en',
        },
        generalInformation: { transactionType: 'dialogTransaction' },
      },
    ],
    [
      'original language below upstream minimum length',
      {
        formatVersion: '1',
        header: { description: 'Transaction', originalLanguage: 'e' },
        generalInformation: { transactionType: 'dialogTransaction' },
      },
    ],
    [
      'blank required description',
      {
        formatVersion: '1',
        header: { description: '   ', originalLanguage: 'en' },
        generalInformation: { transactionType: 'dialogTransaction' },
      },
    ],
    [
      'dialog program over upstream maximum length',
      {
        formatVersion: '1',
        header: { description: 'Transaction', originalLanguage: 'en' },
        generalInformation: {
          transactionType: 'dialogTransaction',
          dialogTransaction: {
            programName: 'x'.repeat(41),
            stvMaintenanceMode: 'allowed',
          },
        },
      },
    ],
    [
      'non-numeric dialog dynpro',
      {
        formatVersion: '1',
        header: { description: 'Transaction', originalLanguage: 'en' },
        generalInformation: {
          transactionType: 'dialogTransaction',
          dialogTransaction: {
            programDynnr: '10A0',
            stvMaintenanceMode: 'allowed',
          },
        },
      },
    ],
    [
      'numeric dialog dynpro over upstream maximum length',
      {
        formatVersion: '1',
        header: { description: 'Transaction', originalLanguage: 'en' },
        generalInformation: {
          transactionType: 'dialogTransaction',
          dialogTransaction: {
            programDynnr: '10000',
            stvMaintenanceMode: 'allowed',
          },
        },
      },
    ],
    [
      'unicode description over upstream maximum code-point length',
      {
        formatVersion: '1',
        header: {
          description: `${'😀'.repeat(80)}x`,
          originalLanguage: 'en',
        },
        generalInformation: { transactionType: 'dialogTransaction' },
      },
    ],
    [
      'dialog object without required maintenance mode',
      {
        formatVersion: '1',
        header: { description: 'Transaction', originalLanguage: 'en' },
        generalInformation: {
          transactionType: 'dialogTransaction',
          dialogTransaction: { programName: 'ZPROGRAM' },
        },
      },
    ],
    [
      'non-numeric report dynpro',
      {
        formatVersion: '1',
        header: { description: 'Transaction', originalLanguage: 'en' },
        generalInformation: {
          transactionType: 'reportTransaction',
          reportTransaction: { reportDynnr: 'ABCD' },
        },
      },
    ],
    [
      'report variant over upstream maximum length',
      {
        formatVersion: '1',
        header: { description: 'Transaction', originalLanguage: 'en' },
        generalInformation: {
          transactionType: 'reportTransaction',
          reportTransaction: { reportVariantName: 'x'.repeat(15) },
        },
      },
    ],
    [
      'parameter object without required parent transaction',
      {
        formatVersion: '1',
        header: { description: 'Transaction', originalLanguage: 'en' },
        generalInformation: {
          transactionType: 'parameterTransaction',
          parameterTransaction: { skipInitialScreenMode: 'show' },
        },
      },
    ],
    [
      'OO object without required method',
      {
        formatVersion: '1',
        header: { description: 'Transaction', originalLanguage: 'en' },
        generalInformation: {
          transactionType: 'ooTransaction',
          ooTransaction: { className: 'ZCL_TEST' },
        },
      },
    ],
    [
      'variant object without required parent transaction',
      {
        formatVersion: '1',
        header: { description: 'Transaction', originalLanguage: 'en' },
        generalInformation: {
          transactionType: 'variantTransaction',
          variantTransaction: { transactionVariantName: 'ZVARIANT' },
        },
      },
    ],
    [
      'OO boolean flag with non-boolean value',
      {
        formatVersion: '1',
        header: { description: 'Transaction', originalLanguage: 'en' },
        generalInformation: {
          transactionType: 'ooTransaction',
          ooTransaction: {
            className: 'ZCL_TEST',
            methodName: 'RUN',
            localInProgramIndi: 'true',
          },
        },
      },
    ],
    [
      'parameter row without required parameter name',
      {
        formatVersion: '1',
        header: { description: 'Transaction', originalLanguage: 'en' },
        generalInformation: {
          transactionType: 'parameterTransaction',
          parameterTransaction: {
            parParentTransactionCode: 'SE16',
            parameterValues: [{ parameterValue: 'TSTC' }],
          },
        },
      },
    ],
    [
      'IAC service over upstream maximum length',
      {
        formatVersion: '1',
        header: { description: 'Transaction', originalLanguage: 'en' },
        generalInformation: { transactionType: 'dialogTransaction' },
        userInterface: {
          uiAttributes: { iacServiceName: 'x'.repeat(15) },
        },
      },
    ],
    [
      'authorization defaults without required default-values flag',
      {
        formatVersion: '1',
        header: { description: 'Transaction', originalLanguage: 'en' },
        generalInformation: { transactionType: 'dialogTransaction' },
        authorizations: {
          authorizationDefaults: { maintenanceMode: 'manual' },
        },
      },
    ],
  ])('rejects upstream-invalid AFF shape: %s', (_label, payload) => {
    expect(() =>
      transactionAffV1Schema.parse(JSON.stringify(payload)),
    ).toThrowError(TransactionAffValidationError);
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
