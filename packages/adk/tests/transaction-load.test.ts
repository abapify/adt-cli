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

  it('fails parameter transactions closed', async () => {
    const { ctx } = ctxFor({
      ...dialogSource,
      generalInformation: { transactionType: 'parameterTransaction' },
    });
    await expect(
      new AdkTransaction(ctx, 'ZTRAN_TEST').load(),
    ).rejects.toMatchObject({
      code: 'TRANSACTION_TYPE_UNSUPPORTED',
    });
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
