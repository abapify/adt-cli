import { describe, expect, it, vi } from 'vitest';
import { AdkTransaction } from '../src/objects/repository/tran/tran.model';
import type { AdkContext } from '../src/base/context';

function ctxFor(source: unknown) {
  const getWithSource = vi.fn().mockResolvedValue({
    response: {
      blueSource: {
        name: 'ZTRAN_TEST',
        type: 'TRAN/T',
        packageRef: { name: 'ZTEST' },
      },
    },
    source,
    collectionUri: '/sap/bc/adt/discovered/transactions',
    objectUri: '/sap/bc/adt/discovered/transactions/ztran_test',
  });
  const ctx = {
    client: { services: { transactions: { getWithSource } } },
  } as unknown as AdkContext;
  return { ctx, getWithSource };
}

const dialogSource = {
  formatVersion: '1',
  header: { description: 'Dialog transaction', originalLanguage: 'en' },
  generalInformation: {
    transactionType: 'dialogTransaction',
    dialogTransaction: {
      programName: 'ZPROGRAM',
      programDynnr: '0100',
      stvMaintenanceMode: 'allowed',
    },
  },
};

describe('AdkTransaction', () => {
  it('loads dialog evidence into the narrow snapshot model', async () => {
    const { ctx, getWithSource } = ctxFor(dialogSource);
    const object = await new AdkTransaction(ctx, 'ZTRAN_TEST').load();
    expect(getWithSource).toHaveBeenCalledWith('ZTRAN_TEST');
    expect(object.objectUri).toBe(
      '/sap/bc/adt/discovered/transactions/ztran_test',
    );
    expect(object.dataSync).toMatchObject({
      type: 'TRAN/T',
      transactionType: 'D',
      programName: 'ZPROGRAM',
      dynproNumber: '0100',
    });
  });

  it('loads parameter transaction evidence into the snapshot model', async () => {
    const { ctx, getWithSource } = ctxFor({
      ...dialogSource,
      generalInformation: {
        transactionType: 'parameterTransaction',
        parameterTransaction: {
          parParentTransactionCode: ' zdemo_parent ',
          skipInitialScreenMode: 'skip',
          parameterValues: [
            { parameterName: ' P_SOURCE ', parameterValue: 'X' },
            { parameterName: 'P_EMPTY', parameterValue: '' },
            { parameterName: '   ' },
            { parameterName: 'P_DYNNR' },
          ],
        },
      },
    });
    const object = await new AdkTransaction(ctx, 'ZTRAN_TEST').load();
    expect(getWithSource).toHaveBeenCalledWith('ZTRAN_TEST');
    expect(object.dataSync).toMatchObject({
      type: 'TRAN/T',
      transactionType: 'P',
      transactionFamily: 'parameterTransaction',
      parameterTransaction: {
        parentTransactionCode: 'ZDEMO_PARENT',
        skipInitialScreen: true,
        parameterValues: [
          { name: 'P_SOURCE', value: 'X' },
          { name: 'P_EMPTY' },
          { name: 'P_DYNNR' },
        ],
      },
    });
    expect(object.dataSync).not.toHaveProperty('programName');
    expect(object.dataSync).not.toHaveProperty('dynproNumber');
  });

  it('maps show mode parameter transactions to skipInitialScreen false', async () => {
    const { ctx } = ctxFor({
      ...dialogSource,
      generalInformation: {
        transactionType: 'parameterTransaction',
        parameterTransaction: {
          parParentTransactionCode: 'ZDEMO_PARENT',
          skipInitialScreenMode: 'show',
        },
      },
    });
    const object = await new AdkTransaction(ctx, 'ZTRAN_TEST').load();
    expect(object.dataSync.parameterTransaction).toEqual({
      parentTransactionCode: 'ZDEMO_PARENT',
      skipInitialScreen: false,
      parameterValues: [],
    });
  });

  it('maps omitted and explicit skipInitialScreenMode per the AFF default', async () => {
    // AFF v1: omitted skipInitialScreenMode defaults to 'skip'.
    const omitted = ctxFor({
      ...dialogSource,
      generalInformation: {
        transactionType: 'parameterTransaction',
        parameterTransaction: {
          parParentTransactionCode: 'ZDEMO_PARENT',
        },
      },
    });
    const omittedObject = await new AdkTransaction(
      omitted.ctx,
      'ZTRAN_TEST',
    ).load();
    expect(omittedObject.dataSync.parameterTransaction).toMatchObject({
      parentTransactionCode: 'ZDEMO_PARENT',
      skipInitialScreen: true,
    });

    // An explicit 'show' keeps the initial screen visible.
    const show = ctxFor({
      ...dialogSource,
      generalInformation: {
        transactionType: 'parameterTransaction',
        parameterTransaction: {
          parParentTransactionCode: 'ZDEMO_PARENT',
          skipInitialScreenMode: 'show',
        },
      },
    });
    const showObject = await new AdkTransaction(show.ctx, 'ZTRAN_TEST').load();
    expect(showObject.dataSync.parameterTransaction).toMatchObject({
      parentTransactionCode: 'ZDEMO_PARENT',
      skipInitialScreen: false,
    });
  });

  it('preserves whitespace-only parameter values as non-empty strings', async () => {
    const { ctx } = ctxFor({
      ...dialogSource,
      generalInformation: {
        transactionType: 'parameterTransaction',
        parameterTransaction: {
          parParentTransactionCode: 'ZDEMO_PARENT',
          skipInitialScreenMode: 'show',
          parameterValues: [
            { parameterName: 'P_SPACE', parameterValue: ' ' },
            { parameterName: 'P_EMPTY', parameterValue: '' },
            { parameterName: 'P_ABSENT' },
          ],
        },
      },
    });
    const object = await new AdkTransaction(ctx, 'ZTRAN_TEST').load();
    expect(object.dataSync.parameterTransaction).toMatchObject({
      parentTransactionCode: 'ZDEMO_PARENT',
      skipInitialScreen: false,
      parameterValues: [
        // Whitespace-only values are non-empty strings and stay preserved;
        // only empty or absent values normalize to the valueless form.
        { name: 'P_SPACE', value: ' ' },
        { name: 'P_EMPTY' },
        { name: 'P_ABSENT' },
      ],
    });
  });

  it('fails parameter transactions without parent evidence closed', async () => {
    const { ctx } = ctxFor({
      ...dialogSource,
      generalInformation: { transactionType: 'parameterTransaction' },
    });
    await expect(new AdkTransaction(ctx, 'ZTRAN_TEST').load()).rejects.toThrow(
      /invalid or incomplete/,
    );
  });

  it('fails unsupported transaction families closed', async () => {
    for (const family of ['ooTransaction', 'variantTransaction', 'bogus']) {
      const { ctx } = ctxFor({
        ...dialogSource,
        generalInformation: { transactionType: family },
      });
      await expect(
        new AdkTransaction(ctx, 'ZTRAN_TEST').load(),
      ).rejects.toMatchObject({
        code: 'TRANSACTION_TYPE_UNSUPPORTED',
      });
    }
  });

  it('fails missing dynpro evidence closed', async () => {
    const { ctx } = ctxFor({
      ...dialogSource,
      generalInformation: {
        transactionType: 'dialogTransaction',
        dialogTransaction: {
          programName: 'ZPROGRAM',
          stvMaintenanceMode: 'allowed',
        },
      },
    });
    await expect(new AdkTransaction(ctx, 'ZTRAN_TEST').load()).rejects.toThrow(
      /invalid or incomplete/,
    );
  });

  it('fails malformed dynpro evidence closed', async () => {
    const { ctx } = ctxFor({
      ...dialogSource,
      generalInformation: {
        transactionType: 'dialogTransaction',
        dialogTransaction: {
          programName: 'ZPROGRAM',
          programDynnr: 'ABCD',
          stvMaintenanceMode: 'allowed',
        },
      },
    });
    await expect(new AdkTransaction(ctx, 'ZTRAN_TEST').load()).rejects.toThrow(
      /invalid or incomplete/,
    );
  });
});
