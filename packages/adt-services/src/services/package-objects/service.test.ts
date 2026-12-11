import assert from 'node:assert/strict';
import { describe, it, vi } from 'vitest';
import type { AdtClient } from '@abapify/adt-client';
import {
  listPackageObjectsBounded,
  type PackageObjectReference,
} from './service';

function object(
  name: string,
  packageName = 'ZPACKAGE',
): PackageObjectReference {
  return { name, type: 'CLAS/OC', packageName };
}

function clientReturning(rows: PackageObjectReference[]) {
  const quickSearch = vi.fn().mockResolvedValue({
    objectReferences: { objectReference: rows },
  });
  const client = {
    adt: {
      repository: {
        informationsystem: {
          search: { quickSearch },
        },
      },
    },
  } as unknown as AdtClient;
  return { client, quickSearch };
}

describe('listPackageObjectsBounded', () => {
  it('reports an under-limit result as complete with returned-count metadata', async () => {
    const rows = [object('ZCL_ONE'), object('ZCL_TWO')];
    const { client, quickSearch } = clientReturning(rows);

    const result = await listPackageObjectsBounded(client, {
      packageName: 'zpackage',
      maxResults: 3,
    });

    assert.deepEqual(quickSearch.mock.calls[0]?.[0], {
      query: '*',
      packageName: 'ZPACKAGE',
      maxResults: 4,
    });
    assert.equal(result.objects.length, 2);
    assert.equal(result.count, 2);
    assert.deepEqual(result.objectListing, {
      returnedCount: 2,
      limit: 3,
      requestedMaxResults: 4,
      rawResultCount: 2,
      filteredResultCount: 2,
      completeness: 'complete',
      totalCount: null,
      totalCountAvailable: false,
      missingPackageName: 'include',
    });
  });

  it('treats exact display-limit output below the probe window as complete evidence', async () => {
    const { client } = clientReturning([object('ZCL_ONE'), object('ZCL_TWO')]);

    const result = await listPackageObjectsBounded(client, {
      packageName: 'ZPACKAGE',
      maxResults: 2,
    });

    assert.equal(result.count, 2);
    assert.equal(result.objectListing.completeness, 'complete');
    assert.equal(result.objectListing.totalCountAvailable, false);
  });

  it('bounds definite overflow and reports truncation', async () => {
    const { client } = clientReturning([
      object('ZCL_ONE'),
      object('ZCL_TWO'),
      object('ZCL_THREE'),
    ]);

    const result = await listPackageObjectsBounded(client, {
      packageName: 'ZPACKAGE',
      maxResults: 2,
    });

    assert.deepEqual(
      result.objects.map((entry) => entry.name),
      ['ZCL_ONE', 'ZCL_TWO'],
    );
    assert.equal(result.count, 2);
    assert.equal(result.objectListing.returnedCount, 2);
    assert.equal(result.objectListing.filteredResultCount, 3);
    assert.equal(result.objectListing.completeness, 'truncated');
  });

  it('classifies overflow by local-filter survival even when packageName evidence is absent', async () => {
    const rows = [
      { ...object('ZCL_ONE'), packageName: undefined },
      { ...object('ZCL_TWO'), packageName: undefined },
    ];
    const { client } = clientReturning(rows);

    const result = await listPackageObjectsBounded(client, {
      packageName: 'ZPACKAGE',
      maxResults: 1,
    });

    assert.equal(result.count, 1);
    assert.equal(result.objectListing.filteredResultCount, 2);
    assert.equal(result.objectListing.completeness, 'truncated');
  });

  it('does not call post-filtered output complete when probe rows were consumed by filtered rows', async () => {
    const { client } = clientReturning([
      object('ZCL_ONE'),
      { name: 'ZPACKAGE', type: 'DEVC/K', packageName: 'ZPACKAGE' },
      object('ZCL_OTHER', 'ZOTHER'),
    ]);

    const result = await listPackageObjectsBounded(client, {
      packageName: 'ZPACKAGE',
      maxResults: 2,
    });

    assert.deepEqual(
      result.objects.map((entry) => entry.name),
      ['ZCL_ONE'],
    );
    assert.equal(result.count, 1);
    assert.equal(result.objectListing.rawResultCount, 3);
    assert.equal(result.objectListing.filteredResultCount, 1);
    assert.equal(result.objectListing.completeness, 'unknown');
  });

  it('passes objectType through while preserving local package filtering', async () => {
    const { client, quickSearch } = clientReturning([
      object('ZCL_ONE'),
      { ...object('ZCL_MISSING_PACKAGE'), packageName: undefined },
    ]);

    const result = await listPackageObjectsBounded(client, {
      packageName: 'ZPACKAGE',
      objectType: 'CLAS',
      maxResults: 5,
    });

    assert.equal(quickSearch.mock.calls[0]?.[0]?.objectType, 'CLAS');
    assert.equal(result.objects.length, 2);
    assert.equal(result.objectListing.completeness, 'complete');
  });

  it('keeps missing-packageName rows by default for lenient service consumers', async () => {
    const { client } = clientReturning([
      { ...object('ZCL_MISSING_PACKAGE'), packageName: undefined },
    ]);

    const result = await listPackageObjectsBounded(client, {
      packageName: 'ZPACKAGE',
      maxResults: 5,
    });

    assert.equal(result.objects.length, 1);
    assert.equal(result.objectListing.missingPackageName, 'include');
  });

  it('excludes missing-packageName rows when strict policy is explicit', async () => {
    const { client } = clientReturning([
      object('ZCL_ONE'),
      { ...object('ZCL_MISSING_PACKAGE'), packageName: undefined },
    ]);

    const result = await listPackageObjectsBounded(client, {
      packageName: 'ZPACKAGE',
      maxResults: 5,
      missingPackageName: 'exclude',
    });

    assert.deepEqual(
      result.objects.map((entry) => entry.name),
      ['ZCL_ONE'],
    );
    assert.equal(result.objectListing.returnedCount, 1);
    assert.equal(result.objectListing.missingPackageName, 'exclude');
  });

  it('rejects an invalid missing-packageName policy before quickSearch', async () => {
    const { client, quickSearch } = clientReturning([]);

    await assert.rejects(
      listPackageObjectsBounded(client, {
        packageName: 'ZPACKAGE',
        maxResults: 5,
        missingPackageName: 'sometimes' as unknown as 'include' | 'exclude',
      }),
      /missingPackageName must be 'include' or 'exclude'/u,
    );
    assert.equal(quickSearch.mock.calls.length, 0);
  });

  it('keeps unnamed rows by default for lenient service consumers', async () => {
    const { client } = clientReturning([
      { type: 'CLAS/OC', packageName: 'ZPACKAGE' },
    ]);

    const result = await listPackageObjectsBounded(client, {
      packageName: 'ZPACKAGE',
      maxResults: 5,
    });

    assert.equal(result.objects.length, 1);
    assert.equal(result.objectListing.objectNameRequired, undefined);
  });

  it('rejects empty package names before quickSearch', async () => {
    const { client, quickSearch } = clientReturning([]);

    for (const packageName of ['', '   ']) {
      await assert.rejects(
        listPackageObjectsBounded(client, {
          packageName,
          maxResults: 5,
        }),
        /packageName must be non-empty/u,
      );
    }
    assert.equal(quickSearch.mock.calls.length, 0);
  });

  it('rejects invalid limits before quickSearch', async () => {
    const { client, quickSearch } = clientReturning([]);

    for (const maxResults of [
      0,
      -1,
      1.5,
      Number.MAX_SAFE_INTEGER,
      Number.POSITIVE_INFINITY,
    ]) {
      await assert.rejects(
        listPackageObjectsBounded(client, {
          packageName: 'ZPACKAGE',
          maxResults,
        }),
        /maxResults must be a positive safe integer/u,
      );
    }
    assert.equal(quickSearch.mock.calls.length, 0);
  });
});
