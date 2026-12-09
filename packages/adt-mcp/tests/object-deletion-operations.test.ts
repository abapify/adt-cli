import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import type { AdtClient } from '@abapify/adt-client';
import { executeDeleteObjectOperation } from '../src/lib/tools/object-deletion-operations';

interface SearchObjectFixture {
  name: string;
  type: string;
  uri: string;
}

function createFallbackClient(searchObjects: SearchObjectFixture[]) {
  const searchCalls: Array<{
    query: string;
    maxResults: number;
    objectType?: string;
  }> = [];
  const deletes: string[] = [];
  const client = {
    adt: {
      repository: {
        informationsystem: {
          search: {
            quickSearch: async (params: {
              query: string;
              maxResults: number;
              objectType?: string;
            }) => {
              searchCalls.push(params);
              return { objectReference: searchObjects };
            },
          },
        },
      },
    },
    fetch: async (url: string) => {
      deletes.push(url);
    },
  } as unknown as AdtClient;
  return { client, searchCalls, deletes };
}

describe('executeDeleteObjectOperation qualified fallback resolution', () => {
  it('matches a qualified subtype exactly instead of deleting the same-named base object', async () => {
    const correctUri =
      '/sap/bc/adt/functions/groups/zfg_test/functions/zfm_test';
    const { client, searchCalls, deletes } = createFallbackClient([
      {
        name: 'ZFM_TEST',
        type: 'FUGR',
        uri: '/sap/bc/adt/functions/groups/zfm_test',
      },
      { name: 'ZFM_TEST', type: 'FUGR/FF', uri: correctUri },
    ]);

    const outcome = await executeDeleteObjectOperation(client, {
      objectName: 'zfm_test',
      objectType: 'fugr/ff',
      transport: 'DEVK900001',
    });

    assert.equal(outcome.ok, true);
    assert.deepEqual(searchCalls, [
      { query: 'ZFM_TEST', maxResults: 10, objectType: 'FUGR/FF' },
    ]);
    assert.deepEqual(deletes, [`${correctUri}?corrNr=DEVK900001`]);
  });

  it('fails closed when quickSearch only finds the same-named base object', async () => {
    const { client, deletes } = createFallbackClient([
      {
        name: 'ZFM_TEST',
        type: 'FUGR',
        uri: '/sap/bc/adt/functions/groups/zfm_test',
      },
    ]);

    const outcome = await executeDeleteObjectOperation(client, {
      objectName: 'ZFM_TEST',
      objectType: 'FUGR/FF',
    });

    assert.deepEqual(outcome, {
      ok: false,
      notFound: true,
      objectName: 'ZFM_TEST',
    });
    assert.deepEqual(deletes, []);
  });
});
