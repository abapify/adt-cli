import { describe, expect, it, vi } from 'vitest';
import { AdkPackage } from '../src/objects/repository/devc';
import type { AdkContext } from '../src/base/context';

type SearchRow = {
  name?: string;
  type?: string;
  packageName?: string;
  description?: string;
  uri?: string;
};

function objectRow(
  name: string,
  packageName: string | undefined = 'ZROOT',
): SearchRow {
  return {
    name,
    type: 'CLAS/OC',
    packageName,
    description: `${name} text`,
    uri: `/sap/bc/adt/oo/classes/${name.toLowerCase()}`,
  };
}

function packageRow(name: string): SearchRow {
  return { name, type: 'DEVC/K' };
}

function searchResponse(rows: SearchRow[]) {
  return { objectReferences: { objectReference: rows } };
}

function packageResponse(name: string, superPackage?: string) {
  return {
    package: {
      name,
      type: 'DEVC/K',
      description: `${name} package`,
      ...(superPackage ? { superPackage: { name: superPackage } } : {}),
    },
  };
}

function createCtx(
  searchRows:
    | SearchRow[]
    | ((input: {
        packageName?: string;
        objectType?: string;
        maxResults?: number;
      }) => SearchRow[]),
) {
  const quickSearch = vi
    .fn()
    .mockImplementation(
      async (input: {
        packageName?: string;
        objectType?: string;
        maxResults?: number;
      }) => {
        const rows =
          typeof searchRows === 'function' ? searchRows(input) : searchRows;
        const boundedRows =
          typeof input.maxResults === 'number'
            ? rows.slice(0, input.maxResults)
            : rows;
        return searchResponse(boundedRows);
      },
    );
  const packagesGet = vi.fn().mockImplementation(async (name: string) => {
    if (name === 'ZCHILD' || name === 'ZCHILD2') {
      return packageResponse(name, 'ZROOT');
    }
    if (name === 'ZGRANDCHILD' || name === 'ZGRANDCHILD2') {
      return packageResponse(name, 'ZCHILD');
    }
    return packageResponse(name);
  });
  const ctx = {
    client: {
      adt: {
        repository: {
          informationsystem: {
            search: { quickSearch },
          },
        },
        packages: { get: packagesGet },
      },
    },
  } as unknown as AdkContext;
  return { ctx, quickSearch, packagesGet };
}

describe('AdkPackage metadata-preserving listing', () => {
  it('exposes direct object metadata and preserves strict packageName filtering', async () => {
    const { ctx, quickSearch } = createCtx([
      objectRow('ZCL_ONE'),
      { ...objectRow('ZCL_MISSING'), packageName: undefined },
      objectRow('ZCL_OTHER', 'ZOTHER'),
      { name: 'ZROOT', type: 'DEVC/K', packageName: 'ZROOT' },
    ]);
    const pkg = new AdkPackage(ctx, 'ZROOT');

    const result = await pkg.listObjects({ maxResults: 4 });

    expect(quickSearch).toHaveBeenCalledWith({
      query: '*',
      packageName: 'ZROOT',
      maxResults: 5,
    });
    expect(result.objects.map((object) => object.name)).toEqual(['ZCL_ONE']);
    expect(result.objects[0]?.uri).toBe('/sap/bc/adt/oo/classes/zcl_one');
    expect(result.objectListing).toMatchObject({
      returnedCount: 1,
      limit: 4,
      requestedMaxResults: 5,
      completeness: 'complete',
      totalCount: null,
      totalCountAvailable: false,
      missingPackageName: 'exclude',
    });
  });

  it('does not collapse truncation evidence into an exact total', async () => {
    const { ctx } = createCtx([
      objectRow('ZCL_ONE'),
      objectRow('ZCL_TWO'),
      objectRow('ZCL_THREE'),
    ]);
    const pkg = new AdkPackage(ctx, 'ZROOT');

    const result = await pkg.listObjects({ maxResults: 2 });

    expect(result.objects).toHaveLength(2);
    expect(result.objectListing.returnedCount).toBe(2);
    expect(result.objectListing.filteredResultCount).toBe(3);
    expect(result.objectListing.completeness).toBe('truncated');
    expect(result.objectListing.totalCount).toBeNull();
    expect(result.objectListing.totalCountAvailable).toBe(false);
  });

  it('filters unnamed object references before applying the display limit', async () => {
    const { ctx } = createCtx([
      { type: 'CLAS/OC', packageName: 'ZROOT' },
      objectRow('ZCL_ONE'),
    ]);
    const pkg = new AdkPackage(ctx, 'ZROOT');

    const result = await pkg.listObjects({ maxResults: 1 });

    expect(result.objects.map((object) => object.name)).toEqual(['ZCL_ONE']);
    expect(result.objectListing.filteredResultCount).toBe(1);
    expect(result.objectListing.completeness).toBe('unknown');
    expect(result.objectListing.objectNameRequired).toBe(true);
  });

  it('preserves truncation evidence when two named rows fill the probe window', async () => {
    const { ctx } = createCtx([objectRow('ZCL_ONE'), objectRow('ZCL_TWO')]);
    const pkg = new AdkPackage(ctx, 'ZROOT');

    const result = await pkg.listObjects({ maxResults: 1 });

    expect(result.objects.map((object) => object.name)).toEqual(['ZCL_ONE']);
    expect(result.objectListing.filteredResultCount).toBe(2);
    expect(result.objectListing.completeness).toBe('truncated');
  });

  it('keeps legacy bare-array methods compatible and shares the default cache', async () => {
    const { ctx, quickSearch } = createCtx([objectRow('ZCL_ONE')]);
    const pkg = new AdkPackage(ctx, 'ZROOT');

    const listed = await pkg.listObjects();
    const legacy = await pkg.getObjects();

    expect(Array.isArray(legacy)).toBe(true);
    expect(legacy).toEqual(listed.objects);
    expect(quickSearch).toHaveBeenCalledTimes(1);
  });

  it('validates listing limits before SAP I/O', async () => {
    const { ctx, quickSearch } = createCtx([]);
    const pkg = new AdkPackage(ctx, 'ZROOT');

    await expect(pkg.listObjects({ maxResults: 0 })).rejects.toThrow(
      /maxResults must be a positive safe integer/,
    );
    expect(quickSearch).not.toHaveBeenCalled();
  });

  it('reports direct-subpackage truncation after inspecting probe-window candidates', async () => {
    const { ctx, packagesGet } = createCtx([
      packageRow('ZCHILD'),
      packageRow('ZCHILD2'),
    ]);
    const pkg = new AdkPackage(ctx, 'ZROOT');

    const result = await pkg.listSubpackages({ maxResults: 1 });

    expect(packagesGet).toHaveBeenCalledWith('ZCHILD');
    expect(packagesGet).toHaveBeenCalledWith('ZCHILD2');
    expect(result.subpackages.map((entry) => entry.name)).toEqual(['ZCHILD']);
    expect(result.objectListing.completeness).toBe('truncated');
    expect(result.objectListing.filteredResultCount).toBe(2);
    expect(result.objectListing.directSubpackages).toEqual({
      hierarchical: true,
      candidateCount: 2,
      directCandidateCount: 2,
    });
  });

  it('bounds concurrent subpackage metadata probes', async () => {
    const rows = Array.from({ length: 8 }, (_, index) =>
      packageRow(`ZCHILD${index}`),
    );
    const { ctx, packagesGet } = createCtx(rows);
    let active = 0;
    let maxActive = 0;
    packagesGet.mockImplementation(async (name: string) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 1));
      active -= 1;
      return packageResponse(name, 'ZROOT');
    });
    const pkg = new AdkPackage(ctx, 'ZROOT');

    const result = await pkg.listSubpackages({ maxResults: 7 });

    expect(maxActive).toBeLessThanOrEqual(4);
    expect(result.subpackages).toHaveLength(7);
    expect(result.objectListing.directSubpackages.candidateCount).toBe(8);
  });

  it('excludes the self package case-insensitively without dropping evidence', async () => {
    const { ctx, packagesGet } = createCtx([
      packageRow('zroot'),
      packageRow('ZCHILD'),
    ]);
    const pkg = new AdkPackage(ctx, 'ZROOT');

    const result = await pkg.listSubpackages({ maxResults: 1 });

    expect(packagesGet).not.toHaveBeenCalledWith('zroot');
    expect(result.subpackages.map((entry) => entry.name)).toEqual(['ZCHILD']);
    expect(result.objectListing.completeness).toBe('unknown');
    expect(result.objectListing.directSubpackages.candidateCount).toBe(1);
  });

  it('retains verified children when only the extra evidence candidate lookup fails', async () => {
    const { ctx, packagesGet } = createCtx([
      packageRow('ZCHILD'),
      packageRow('ZCHILD2'),
    ]);
    packagesGet.mockImplementation(async (name: string) => {
      if (name === 'ZCHILD2') throw new Error('stale package');
      return packageResponse(name, 'ZROOT');
    });
    const pkg = new AdkPackage(ctx, 'ZROOT');

    const result = await pkg.listSubpackages({ maxResults: 1 });

    expect(result.subpackages.map((entry) => entry.name)).toEqual(['ZCHILD']);
    expect(result.objectListing.completeness).toBe('unknown');
    expect(result.objectListing.filteredResultCount).toBe(1);
    expect(result.objectListing.directSubpackages.candidateCount).toBe(2);
    expect(result.objectListing.directSubpackages.directCandidateCount).toBe(1);
  });

  it('rejects inside-window lookup failures without scheduling the remaining queue', async () => {
    const rows = Array.from({ length: 8 }, (_, index) =>
      packageRow(`ZCHILD${index}`),
    );
    const { ctx, packagesGet } = createCtx(rows);
    packagesGet.mockImplementation(async (name: string) => {
      if (name === 'ZCHILD0') throw new Error('stale package');
      await new Promise((resolve) => setTimeout(resolve, 1));
      return packageResponse(name, 'ZROOT');
    });
    const pkg = new AdkPackage(ctx, 'ZROOT');

    await expect(pkg.listSubpackages({ maxResults: 7 })).rejects.toThrow(
      'stale package',
    );
    expect(packagesGet).not.toHaveBeenCalledWith('ZCHILD4');
  });

  it('reports unknown direct-subpackage evidence when hierarchical probe rows are exhausted', async () => {
    const { ctx } = createCtx([
      packageRow('ZCHILD'),
      packageRow('ZGRANDCHILD'),
    ]);
    const pkg = new AdkPackage(ctx, 'ZROOT');

    const result = await pkg.listSubpackages({ maxResults: 1 });

    expect(result.subpackages.map((entry) => entry.name)).toEqual(['ZCHILD']);
    expect(result.objectListing.completeness).toBe('unknown');
    expect(result.objectListing.filteredResultCount).toBe(1);
    expect(result.objectListing.directSubpackages.candidateCount).toBe(2);
    expect(result.objectListing.directSubpackages.directCandidateCount).toBe(1);
  });

  it('lists recursive subpackages with aggregate evidence and no exact total', async () => {
    const { ctx } = createCtx((input) => {
      if (input.objectType !== 'DEVC') return [];
      if (input.packageName === 'ZROOT') return [packageRow('ZCHILD')];
      if (input.packageName === 'ZCHILD') return [packageRow('ZGRANDCHILD')];
      return [];
    });
    const pkg = new AdkPackage(ctx, 'ZROOT');

    const result = await pkg.listAllSubpackages({ maxResults: 10 });

    expect(result.subpackages.map((entry) => entry.name)).toEqual([
      'ZCHILD',
      'ZGRANDCHILD',
    ]);
    expect(result.objectListing).toMatchObject({
      returnedCount: 2,
      completeness: 'complete',
      totalCount: null,
      totalCountAvailable: false,
      packageCount: 3,
    });
    expect(result.objectListing.subpackageListings).toHaveLength(3);
  });

  it('bounds recursive package listing fan-out', async () => {
    const children = Array.from({ length: 8 }, (_, index) =>
      packageRow(`ZCHILD${index}`),
    );
    const { ctx, quickSearch, packagesGet } = createCtx([]);
    let active = 0;
    let maxActive = 0;
    quickSearch.mockImplementation(
      async (input: {
        packageName?: string;
        objectType?: string;
        maxResults?: number;
      }) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        try {
          await new Promise((resolve) => setTimeout(resolve, 1));
          if (input.objectType === 'DEVC' && input.packageName === 'ZROOT') {
            return searchResponse(children);
          }
          return searchResponse([]);
        } finally {
          active -= 1;
        }
      },
    );
    packagesGet.mockImplementation(async (name: string) =>
      packageResponse(name, 'ZROOT'),
    );
    const pkg = new AdkPackage(ctx, 'ZROOT');

    const result = await pkg.listAllSubpackages({ maxResults: 10 });

    expect(maxActive).toBeLessThanOrEqual(4);
    expect(result.subpackages).toHaveLength(8);

    active = 0;
    maxActive = 0;
    await pkg.listAllObjects({ maxResults: 10 });
    expect(maxActive).toBeLessThanOrEqual(4);
  });

  it('preserves truncated and unknown recursive subpackage evidence counts', async () => {
    const { ctx } = createCtx((input) => {
      if (input.objectType !== 'DEVC') return [];
      if (input.packageName === 'ZROOT') {
        return [packageRow('zroot'), packageRow('ZCHILD')];
      }
      if (input.packageName === 'ZCHILD') {
        return [packageRow('ZGRANDCHILD'), packageRow('ZGRANDCHILD2')];
      }
      return [];
    });
    const pkg = new AdkPackage(ctx, 'ZROOT');

    const result = await pkg.listAllSubpackages({ maxResults: 1 });

    expect(result.subpackages.map((entry) => entry.name)).toEqual([
      'ZCHILD',
      'ZGRANDCHILD',
    ]);
    expect(result.objectListing.completeness).toBe('truncated');
    expect(result.objectListing.truncatedListingCount).toBe(1);
    expect(result.objectListing.unknownListingCount).toBe(1);
  });

  it('returns recursive aggregate evidence without an exact total', async () => {
    const { ctx } = createCtx((input) => {
      if (input.objectType === 'DEVC') {
        return input.packageName === 'ZROOT' ? [packageRow('ZCHILD')] : [];
      }
      if (input.packageName === 'ZROOT') return [objectRow('ZCL_ROOT')];
      return [objectRow('ZCL_CHILD', 'ZCHILD')];
    });
    const pkg = new AdkPackage(ctx, 'ZROOT');

    const result = await pkg.listAllObjects({ maxResults: 10 });

    expect(result.objects.map((object) => object.name)).toEqual([
      'ZCL_ROOT',
      'ZCL_CHILD',
    ]);
    expect(result.objectListing).toMatchObject({
      returnedCount: 2,
      completeness: 'complete',
      totalCount: null,
      totalCountAvailable: false,
      packageCount: 2,
    });
    expect(result.objectListing.objectListings).toHaveLength(2);
    expect(result.objectListing.subpackageListings).toHaveLength(2);
  });

  it('propagates truncated recursive evidence conservatively', async () => {
    const { ctx } = createCtx((input) => {
      if (input.objectType === 'DEVC') return [];
      return [
        objectRow('ZCL_ONE'),
        objectRow('ZCL_TWO'),
        objectRow('ZCL_THREE'),
      ];
    });
    const pkg = new AdkPackage(ctx, 'ZROOT');

    const result = await pkg.listAllObjects({ maxResults: 2 });

    expect(result.objects).toHaveLength(2);
    expect(result.objectListing.completeness).toBe('truncated');
    expect(result.objectListing.truncatedListingCount).toBeGreaterThan(0);
    expect(result.objectListing.totalCount).toBeNull();
  });
});
