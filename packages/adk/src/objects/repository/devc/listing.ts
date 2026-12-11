import type { AdtClient } from '../../../base/adt';
import type { AdtObjectReference } from '../../../base/model';
import { extractAdtObjectReferences } from '../../../base/object-references';

export type PackageObjectListingCompleteness =
  'complete' | 'truncated' | 'unknown';

export type PackageObjectReference = AdtObjectReference;

/** Policy for rows where quickSearch omits packageName evidence. */
export type PackageMissingPackageNamePolicy = 'include' | 'exclude';

export interface PackageObjectListingMetadata {
  /** Number of post-filter rows returned in objects. */
  returnedCount: number;
  /** Maximum number of rows returned to the caller. */
  limit: number;
  /** One-extra-row probe sent to quickSearch. */
  requestedMaxResults: number;
  /** Rows in the quickSearch response before local package filtering. */
  rawResultCount: number;
  /** Rows after local package/object eligibility filtering and before applying limit. */
  filteredResultCount: number;
  /**
   * Evidence classification: complete means no overflow evidence in the
   * one-extra probe; truncated means rows surviving the local filter were
   * omitted; unknown means the bounded server response plus post-filtering
   * cannot prove completeness.
   */
  completeness: PackageObjectListingCompleteness;
  /** quickSearch does not model total-count evidence. */
  totalCount: null;
  totalCountAvailable: false;
  /**
   * Policy applied to rows that omit packageName. `include` is the lenient
   * service default; `exclude` preserves strict direct-package filtering.
   */
  missingPackageName: PackageMissingPackageNamePolicy;
  /** Present when rows without object names were filtered before applying the limit. */
  objectNameRequired?: true;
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
  /**
   * Rows with no packageName are included by default because the server-side
   * package query is the package evidence. Use `exclude` for strict
   * direct-package filtering that requires exact per-row package evidence.
   */
  missingPackageName?: PackageMissingPackageNamePolicy;
  /**
   * Filter rows without object names before applying the display limit.
   * Service consumers keep the lenient default; object-materializing ADK
   * consumers require names because rows cannot be represented without one.
   */
  requireObjectName?: boolean;
}

export interface PackageRowsBoundedResult {
  rows: PackageObjectReference[];
  limit: number;
  requestedMaxResults: number;
  packageName: string;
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

export function validatePackageMissingPackageNamePolicy(
  policy: PackageMissingPackageNamePolicy | undefined,
): void {
  if (policy === undefined) return;
  if (policy !== 'include' && policy !== 'exclude') {
    throw new Error(
      "Package object listing missingPackageName must be 'include' or 'exclude'",
    );
  }
}

export function classifyPackageListingCompleteness(
  rawResultCount: number,
  filteredResultCount: number,
  limit: number,
): PackageObjectListingCompleteness {
  if (filteredResultCount > limit) return 'truncated';
  if (rawResultCount > limit) return 'unknown';
  return 'complete';
}

export function aggregatePackageListingCompleteness(
  listings: readonly Pick<PackageObjectListingMetadata, 'completeness'>[],
): PackageObjectListingCompleteness {
  if (listings.some((listing) => listing.completeness === 'truncated')) {
    return 'truncated';
  }
  if (listings.some((listing) => listing.completeness === 'unknown')) {
    return 'unknown';
  }
  return 'complete';
}

export function createPackageObjectListingMetadata(input: {
  returnedCount: number;
  limit: number;
  requestedMaxResults: number;
  rawResultCount: number;
  filteredResultCount: number;
  completeness?: PackageObjectListingCompleteness;
  missingPackageName: PackageMissingPackageNamePolicy;
  objectNameRequired?: boolean;
}): PackageObjectListingMetadata {
  return {
    returnedCount: input.returnedCount,
    limit: input.limit,
    requestedMaxResults: input.requestedMaxResults,
    rawResultCount: input.rawResultCount,
    filteredResultCount: input.filteredResultCount,
    completeness:
      input.completeness ??
      classifyPackageListingCompleteness(
        input.rawResultCount,
        input.filteredResultCount,
        input.limit,
      ),
    totalCount: null,
    totalCountAvailable: false,
    missingPackageName: input.missingPackageName,
    ...(input.objectNameRequired ? { objectNameRequired: true as const } : {}),
  };
}

/**
 * Bounded hierarchical quickSearch probe shared by object and subpackage
 * listings. This is intentionally not exported from the package root: public
 * consumers use listPackageObjectsBounded or AdkPackage listing methods.
 */
export async function queryPackageRowsBounded(
  client: AdtClient,
  input: {
    packageName: string;
    objectType?: string;
    maxResults: number;
  },
): Promise<PackageRowsBoundedResult> {
  if (input.packageName.trim().length === 0) {
    throw new Error('Package object listing packageName must be non-empty');
  }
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

  return {
    rows: extractAdtObjectReferences(searchResult),
    limit,
    requestedMaxResults,
    packageName,
  };
}

/**
 * List direct package objects with explicit bounded-result evidence.
 *
 * quickSearch has no modeled total-count or truncation attribute. This helper
 * therefore requests one extra row and reports tri-state evidence instead of
 * turning the internal cap into a false exact total.
 */
export async function listPackageObjectsBounded(
  client: AdtClient,
  input: ListPackageObjectsBoundedInput,
): Promise<PackageObjectListingResult> {
  validatePackageMissingPackageNamePolicy(input.missingPackageName);
  const missingPackageName = input.missingPackageName ?? 'include';
  const probe = await queryPackageRowsBounded(client, input);
  const { rows: rawObjects, limit, requestedMaxResults, packageName } = probe;

  const filteredObjects = rawObjects.filter((object) => {
    if (object.type === 'DEVC/K') return false;
    if (input.requireObjectName && !object.name) return false;
    if (!object.packageName) return missingPackageName === 'include';
    return object.packageName.toUpperCase() === packageName;
  });
  const objects = filteredObjects.slice(0, limit);

  return {
    objects,
    count: objects.length,
    objectListing: createPackageObjectListingMetadata({
      returnedCount: objects.length,
      limit,
      requestedMaxResults,
      rawResultCount: rawObjects.length,
      filteredResultCount: filteredObjects.length,
      missingPackageName,
      objectNameRequired: input.requireObjectName,
    }),
  };
}
