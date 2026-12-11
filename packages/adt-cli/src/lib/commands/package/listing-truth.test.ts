import { describe, expect, it, vi } from 'vitest';
import { buildPackageListJsonPayload, printPackageListing } from './list';
import { formatReturnedRowsEvidence } from './listing-output';
import { buildPackageGetJsonPayload, renderObjectsSection } from './get';
import type {
  PackageObjectListingMetadata,
  PackageSubpackageListingMetadata,
} from '@abapify/adk';

function objectListing(
  completeness: PackageObjectListingMetadata['completeness'],
): PackageObjectListingMetadata {
  return {
    returnedCount: 1,
    limit: 1,
    requestedMaxResults: 2,
    rawResultCount: 1,
    filteredResultCount: 1,
    completeness,
    totalCount: null,
    totalCountAvailable: false,
    missingPackageName: 'exclude',
  };
}

function subpackageListing(
  completeness: PackageObjectListingMetadata['completeness'],
): PackageSubpackageListingMetadata {
  return {
    ...objectListing(completeness),
    missingPackageName: 'include',
    directSubpackages: {
      hierarchical: true,
      candidateCount: 1,
      directCandidateCount: 1,
    },
  };
}

describe('package listing truth output helpers', () => {
  it('labels counts as returned rows with completeness evidence', () => {
    expect(formatReturnedRowsEvidence(2, 'unknown')).toBe(
      '2 returned rows; completeness: unknown',
    );
    expect(formatReturnedRowsEvidence(2, 'truncated')).not.toBe('2');
  });

  it('includes structured object and subpackage metadata in package list JSON', () => {
    const objects = objectListing('truncated');
    const subpackages = subpackageListing('complete');
    const payload = buildPackageListJsonPayload({
      subpackages: [],
      objects: [{ name: 'ZCL_ONE' }],
      subpackageListing: subpackages,
      objectListing: objects,
    }) as {
      objectListing: PackageObjectListingMetadata;
      subpackageListing: PackageSubpackageListingMetadata;
    };

    expect(payload.objectListing.completeness).toBe('truncated');
    expect(payload.objectListing.totalCount).toBeNull();
    expect(payload.objectListing.totalCountAvailable).toBe(false);
    expect(payload.subpackageListing.directSubpackages.hierarchical).toBe(true);
  });

  it('serializes subpackages through public fields rather than class internals', () => {
    const classLikeSubpackage = {
      _name: 'ZCHILD',
      get name() {
        return this._name;
      },
      get type() {
        return 'DEVC/K';
      },
      get description() {
        return 'Child package';
      },
      get objectUri() {
        return '/sap/bc/adt/packages/zchild';
      },
    };

    const payload = buildPackageListJsonPayload({
      subpackages: [classLikeSubpackage],
      subpackageListing: subpackageListing('complete'),
    });

    expect(payload.subpackages).toEqual([
      {
        name: 'ZCHILD',
        type: 'DEVC/K',
        description: 'Child package',
        uri: '/sap/bc/adt/packages/zchild',
      },
    ]);
    expect(JSON.stringify(payload)).not.toContain('"_name"');
  });

  it('omits unqueried objects from subpackages-only JSON', () => {
    const payload = buildPackageListJsonPayload({
      subpackages: [],
      subpackageListing: subpackageListing('complete'),
    });

    expect('objects' in payload).toBe(false);
    expect('objectListing' in payload).toBe(false);
  });

  it('prints zero-row object evidence instead of hiding the object section', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    printPackageListing(
      [],
      [],
      { recursive: false, long: false, subpackagesOnly: false },
      'ZROOT',
      {
        subpackageListing: subpackageListing('complete'),
        objectListing: objectListing('complete'),
      },
    );

    const output = log.mock.calls.flat().join('\n');
    log.mockRestore();
    expect(output).toContain(
      'Subpackages (0 returned rows; completeness: complete)',
    );
    expect(output).toContain(
      'Objects (0 returned rows; completeness: complete)',
    );
  });

  it('renders recursive package labels from the ADK package field', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);

    renderObjectsSection(
      [
        {
          kind: 'CLAS',
          type: 'CLAS/OC',
          name: 'ZCL_ONE',
          package: 'ZCHILD',
          description: '',
        },
      ],
      'ZROOT',
      true,
      objectListing('complete'),
    );

    const output = log.mock.calls.flat().join('\n');
    log.mockRestore();
    expect(output).toContain('ZCHILD');
    expect(output).toContain('1 returned rows; completeness: complete');
  });

  it('includes structured object metadata in package get JSON', () => {
    const listing = objectListing('unknown');
    const payload = buildPackageGetJsonPayload({
      packageResponse: { package: { name: 'ZROOT' } },
      objects: [{ name: 'ZCL_ONE' }],
      objectListing: listing,
    }) as { objectListing: PackageObjectListingMetadata };

    expect(payload.objectListing).toEqual(listing);
    expect(payload.objectListing.totalCount).toBeNull();
  });
});
