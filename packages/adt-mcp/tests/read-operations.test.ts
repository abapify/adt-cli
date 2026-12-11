import assert from 'node:assert/strict';
import { describe, it, vi } from 'vitest';
import type { AdtClient } from '@abapify/adt-client';
import {
  executeDiscoveryRead,
  executePackageRead,
  executeSystemInfoRead,
  fetchObjectStructure,
} from '../src/lib/tools/read-operations';
import type { ToolContext } from '../src/lib/types';

describe('fetchObjectStructure', () => {
  it('passes namespaced typed object names as one encoded URI segment', async () => {
    const objectstructure = vi.fn().mockResolvedValue({ ok: true });
    const client = {
      adt: {
        functions: {
          groups: { objectstructure },
        },
      },
    } as unknown as AdtClient;

    await fetchObjectStructure(client, '/ACME/Z_FG', 'FUGR');

    assert.deepEqual(objectstructure.mock.calls[0], ['%2Facme%2Fz_fg', {}]);
  });
});

function packageClient(rows: unknown[]) {
  const quickSearch = vi.fn().mockResolvedValue({
    objectReferences: { objectReference: rows },
  });
  const client = {
    adt: {
      packages: {
        get: vi.fn().mockResolvedValue({ package: { name: 'ZPACKAGE' } }),
      },
      repository: {
        informationsystem: {
          search: { quickSearch },
        },
      },
    },
  } as unknown as AdtClient;
  return { client, quickSearch };
}

function jsonPayload(result: { content: unknown }): Record<string, unknown> {
  const text = (
    result.content as Array<{ type: string; text: string }> | undefined
  )?.[0]?.text;
  return JSON.parse(text ?? '{}') as Record<string, unknown>;
}

describe('executePackageRead bounded object listing', () => {
  it('preserves backward-compatible fields and adds explicit complete metadata', async () => {
    const rows = [
      { name: 'ZCL_ONE', type: 'CLAS/OC', packageName: 'ZPACKAGE' },
    ];
    const { client, quickSearch } = packageClient(rows);
    const ctx: ToolContext = { getClient: () => client };

    const result = await executePackageRead(
      ctx,
      {
        baseUrl: 'http://sap.example',
        packageName: 'zpackage',
        includeObjects: true,
      },
      {},
    );
    const payload = jsonPayload(result);

    assert.equal(result.isError, undefined);
    assert.deepEqual(quickSearch.mock.calls[0]?.[0], {
      query: '*',
      packageName: 'ZPACKAGE',
      maxResults: 1001,
    });
    assert.equal(payload.packageName, 'ZPACKAGE');
    assert.equal(payload.count, 1);
    assert.equal(Array.isArray(payload.objects), true);
    assert.deepEqual(payload.objectListing, {
      returnedCount: 1,
      limit: 1000,
      requestedMaxResults: 1001,
      rawResultCount: 1,
      filteredResultCount: 1,
      completeness: 'complete',
      totalCount: null,
      totalCountAvailable: false,
      missingPackageName: 'include',
    });
  });

  it('does not claim completeness when locally filtered rows consume the probe window', async () => {
    const rows = [
      { name: 'ZCL_ONE', type: 'CLAS/OC', packageName: 'ZPACKAGE' },
      ...Array.from({ length: 1000 }, (_, index) => ({
        name: `FILTERED_${index}`,
        type: 'CLAS/OC',
        packageName: 'ZOTHER',
      })),
    ];
    const { client } = packageClient(rows);
    const ctx: ToolContext = { getClient: () => client };

    const result = await executePackageRead(
      ctx,
      {
        baseUrl: 'http://sap.example',
        packageName: 'ZPACKAGE',
        includeObjects: true,
      },
      {},
    );
    const payload = jsonPayload(result);
    const listing = payload.objectListing as Record<string, unknown>;

    assert.equal(payload.count, 1);
    assert.equal(listing.returnedCount, 1);
    assert.equal(listing.filteredResultCount, 1);
    assert.equal(listing.completeness, 'unknown');
    assert.equal(listing.totalCountAvailable, false);
  });

  it('omits object listing metadata when includeObjects is not requested', async () => {
    const { client, quickSearch } = packageClient([]);
    const ctx: ToolContext = { getClient: () => client };

    const result = await executePackageRead(
      ctx,
      { baseUrl: 'http://sap.example', packageName: 'ZPACKAGE' },
      {},
    );
    const payload = jsonPayload(result);

    assert.equal(quickSearch.mock.calls.length, 0);
    assert.equal(payload.objects, undefined);
    assert.equal(payload.count, undefined);
    assert.equal(payload.objectListing, undefined);
  });
});

describe('shared administration read operations', () => {
  it('preserves the exact discovery error prefix', async () => {
    const client = {
      adt: {
        discovery: {
          getDiscovery: async () => {
            throw new Error('discovery boom');
          },
        },
      },
    } as unknown as AdtClient;
    const ctx: ToolContext = { getClient: () => client };

    const result = await executeDiscoveryRead(
      ctx,
      { baseUrl: 'http://sap.example' },
      {},
    );

    assert.equal(result.isError, true);
    assert.match(
      result.content[0]?.text ?? '',
      /^Discovery failed: discovery boom/u,
    );
  });

  it('preserves the exact system-info error prefix', async () => {
    const client = {
      adt: {
        core: {
          http: {
            sessions: {
              getSession: async () => {
                throw new Error('system boom');
              },
            },
          },
        },
      },
    } as unknown as AdtClient;
    const ctx: ToolContext = { getClient: () => client };

    const result = await executeSystemInfoRead(
      ctx,
      { baseUrl: 'http://sap.example', scope: 'session' },
      {},
    );

    assert.equal(result.isError, true);
    assert.match(
      result.content[0]?.text ?? '',
      /^System info failed: system boom/u,
    );
  });
});
