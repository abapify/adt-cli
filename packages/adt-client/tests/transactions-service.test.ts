import { describe, expect, it, vi } from 'vitest';
import type { AdtClientType } from '@abapify/adt-contracts';
import { createTransactionsService } from '../src/services/transactions';

function clientDouble(href = '/sap/bc/adt/discovered/transactions/') {
  const get = vi.fn().mockResolvedValue({ blueSource: {} });
  const getSource = vi.fn().mockResolvedValue({ formatVersion: '1' });
  const getDiscovery = vi.fn().mockResolvedValue({
    service: {
      workspace: [
        {
          collection: [
            {
              href,
              category: [
                { scheme: 'http://www.sap.com/wbobj/trant', term: 'trant' },
              ],
            },
          ],
        },
      ],
    },
  });
  const adt = {
    discovery: { getDiscovery },
    transactions: { get, getSource },
  } as unknown as AdtClientType;
  return { adt, get, getSource, getDiscovery };
}

describe('transactions service', () => {
  it('resolves exact trant discovery evidence and reads metadata plus source', async () => {
    const { adt, get, getSource } = clientDouble();
    const result =
      await createTransactionsService(adt).getWithSource('ZTRAN_TEST');
    expect(get).toHaveBeenCalledWith({
      collectionUri: '/sap/bc/adt/discovered/transactions',
      name: 'ZTRAN_TEST',
    });
    expect(getSource).toHaveBeenCalledWith({
      collectionUri: '/sap/bc/adt/discovered/transactions',
      name: 'ZTRAN_TEST',
    });
    expect(result.objectUri).toBe(
      '/sap/bc/adt/discovered/transactions/ztran_test',
    );
  });

  it('rejects missing exact discovery evidence before object reads', async () => {
    const { adt, get, getSource, getDiscovery } = clientDouble();
    getDiscovery.mockResolvedValue({ service: { workspace: [] } });
    await expect(
      createTransactionsService(adt).get('ZTRAN_TEST'),
    ).rejects.toMatchObject({
      code: 'TRAN_DISCOVERY_COLLECTION_MISSING',
    });
    expect(get).not.toHaveBeenCalled();
    expect(getSource).not.toHaveBeenCalled();
  });
});
