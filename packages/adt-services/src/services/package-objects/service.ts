import type { AdtClient } from '@abapify/adt-client';
import {
  extractAdtObjectReferences,
  type AdtObjectReference,
} from '../../utils/object-references';

export type PackageObjectListingCompleteness =
  'complete' | 'truncated' | 'unknown';

export type PackageObjectReference = AdtObjectReference;

export interface PackageObjectListingMetadata {
  /** Number of post-filter rows returned in objects. */
  returnedCount: number;
  /** Maximum number of rows returned to the caller. */
  limit: number;
  /** One-extra-row probe sent to quickSearch. */
  requestedMaxResults: number;
  /** Rows in the quickSearch response before local package filtering. */
  rawResultCount: number;
  /** Rows after local package filtering and before applying limit. */
  filteredResultCount: number;
  /**
   * Evidence classification: complete means no overflow evidence in the
   * one-extra probe; truncated means rows surviving the local filter were omitted; unknown means
   * the bounded server response plus post-filtering cannot prove completeness.
   */
  completeness: PackageObjectListingCompleteness;
  /** quickSearch does not model total-count evidence. */
  totalCount: null;
  totalCountAvailable: false;
}

export interface PackageObjectListingResult {
  objects: PackageObjectReference[];
  /** Backward-compatible alias: number of rows returned in objects. */
  count: number;
  objectListing: PackageObjectListingMetadata;
}

export interface ListPackageObjectsBoundedInput {
  packageName: string;
  objectType?: string;
  maxResults: number;
}

function invalidPackageObjectListingLimit(maxResults: number): boolean {
  if (!Number.isSafeInteger(maxResults)) return true;
  if (maxResults < 1) return true;
  return maxResults >= Number.MAX_SAFE_INTEGER;
}

export function validatePackageObjectListingLimit(maxResults: number): void {
  if (invalidPackageObjectListingLimit(maxResults)) {
    throw new Error(
      'Package object listing maxResults must be a positive safe integer less than Number.MAX_SAFE_INTEGER',
    );
  }
}

function classifyCompleteness(
  rawResultCount: number,
  filteredResultCount: number,
  limit: number,
): PackageObjectListingCompleteness {
  if (filteredResultCount > limit) return 'truncated';
  if (rawResultCount > limit) return 'unknown';
  return 'complete';
}

/**
 * List package objects with explicit bounded-result evidence.
 *
 * quickSearch has no modeled total-count or truncation attribute. This helper
 * therefore requests one extra row and reports tri-state evidence instead of
 * turning the internal cap into a false exact total.
 */
export async function listPackageObjectsBounded(
  client: AdtClient,
  input: ListPackageObjectsBoundedInput,
): Promise<PackageObjectListingResult> {
  validatePackageObjectListingLimit(input.maxResults);

  const limit = input.maxResults;
  const requestedMaxResults = limit + 1;
  const packageName = input.packageName.toUpperCase();

  const searchResult =
    await client.adt.repository.informationsystem.search.quickSearch({
      query: '*',
      packageName,
      maxResults: requestedMaxResults,
      ...(input.objectType ? { objectType: input.objectType } : {}),
    });

  const rawObjects = extractAdtObjectReferences(searchResult);
  const filteredObjects = rawObjects.filter(
    (object) =>
      object.type !== 'DEVC/K' &&
      (!object.packageName || object.packageName.toUpperCase() === packageName),
  );
  const objects = filteredObjects.slice(0, limit);

  return {
    objects,
    count: objects.length,
    objectListing: {
      returnedCount: objects.length,
      limit,
      requestedMaxResults,
      rawResultCount: rawObjects.length,
      filteredResultCount: filteredObjects.length,
      completeness: classifyCompleteness(
        rawObjects.length,
        filteredObjects.length,
        limit,
      ),
      totalCount: null,
      totalCountAvailable: false,
    },
  };
}
