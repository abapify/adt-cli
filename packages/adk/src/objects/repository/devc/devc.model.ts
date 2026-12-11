/**
 * DEVC - ABAP Package
 *
 * ADK object for ABAP packages (DEVC).
 */

import { AdkMainObject } from '../../../base/model';
import type { PackageResponse } from '../../../base/adt';
import { Package as PackageKind } from '../../../base/kinds';
import { getGlobalContext } from '../../../base/global-context';
import { mapOrdered } from '../../../base/map-ordered';
import type { AdkContext } from '../../../base/context';
import type { AbapObject } from '../../../base/types';
import type {
  AbapPackage,
  PackageAttributes,
  ObjectReference,
  ApplicationComponent,
  TransportConfig,
} from './devc.types';
import {
  aggregatePackageListingCompleteness,
  createPackageObjectListingMetadata,
  listPackageObjectsBounded,
  queryPackageRowsBounded,
  validatePackageObjectListingLimit,
  type PackageObjectListingCompleteness,
  type PackageObjectListingMetadata,
  type PackageObjectReference,
  type PackageRowsBoundedResult,
} from './listing';

/**
 * Package data type - inferred from packagesContract response
 *
 * The schema wraps everything in a 'package' element, so we unwrap it here
 * to provide a flat structure for ADK consumers.
 */
export type PackageXml = NonNullable<PackageResponse['package']>;

/** Default bounded display limit used by the legacy package listing methods. */
export const DEFAULT_PACKAGE_LISTING_LIMIT = 1000;

/** Bounded fan-out for package metadata probes, matching ADK's conservative default concurrency. */
const PACKAGE_CANDIDATE_LOOKUP_CONCURRENCY = 4;

export interface PackageListingOptions {
  /** Maximum rows returned per package listing probe. Defaults to 1000. */
  maxResults?: number;
}

export interface AdkPackageObjectsListing {
  objects: AbapObject[];
  objectListing: PackageObjectListingMetadata;
}

export interface PackageSubpackageListingMetadata extends PackageObjectListingMetadata {
  /** Evidence specific to hierarchical quickSearch direct-child discovery. */
  directSubpackages: {
    hierarchical: true;
    /** Hierarchical DEVC candidates inside the bounded probe window. */
    candidateCount: number;
    /** Candidates proven to be direct children before applying the limit. */
    directCandidateCount: number;
  };
}

export interface AdkPackageSubpackagesListing {
  subpackages: AdkPackage[];
  objectListing: PackageSubpackageListingMetadata;
}

export interface AdkPackageScopedObjectListing {
  packageName: string;
  objectListing: PackageObjectListingMetadata;
}

export interface AdkPackageScopedSubpackageListing {
  packageName: string;
  objectListing: PackageSubpackageListingMetadata;
}

export interface AdkPackageRecursiveSubpackageListingMetadata {
  /** Subpackage rows returned by the bounded recursive traversal. */
  returnedCount: number;
  /** Per-package display limit used by every direct listing probe. */
  limit: number;
  /** Conservative aggregate of all contributing per-package listings. */
  completeness: PackageObjectListingCompleteness;
  /** quickSearch does not model total-count evidence. */
  totalCount: null;
  totalCountAvailable: false;
  /** Number of packages visited in the discovered tree, including the root. */
  packageCount: number;
  subpackageListings: AdkPackageScopedSubpackageListing[];
  completeListingCount: number;
  truncatedListingCount: number;
  unknownListingCount: number;
}

export interface AdkPackageAllSubpackagesListing {
  subpackages: AdkPackage[];
  objectListing: AdkPackageRecursiveSubpackageListingMetadata;
}

export interface AdkPackageRecursiveObjectListingMetadata {
  /** Deduplicated object rows returned by the bounded recursive traversal. */
  returnedCount: number;
  /** Per-package display limit used by every direct listing probe. */
  limit: number;
  /** Conservative aggregate of all contributing per-package listings. */
  completeness: PackageObjectListingCompleteness;
  /** quickSearch does not model total-count evidence. */
  totalCount: null;
  totalCountAvailable: false;
  /** Number of packages visited in the discovered tree, including the root. */
  packageCount: number;
  objectListings: AdkPackageScopedObjectListing[];
  subpackageListings: AdkPackageScopedSubpackageListing[];
  completeListingCount: number;
  truncatedListingCount: number;
  unknownListingCount: number;
}

export interface AdkPackageAllObjectsListing {
  objects: AbapObject[];
  objectListing: AdkPackageRecursiveObjectListingMetadata;
}

function countListingsByCompleteness(
  listings: readonly Pick<PackageObjectListingMetadata, 'completeness'>[],
): Pick<
  AdkPackageRecursiveSubpackageListingMetadata,
  'completeListingCount' | 'truncatedListingCount' | 'unknownListingCount'
> {
  return {
    completeListingCount: listings.filter(
      (listing) => listing.completeness === 'complete',
    ).length,
    truncatedListingCount: listings.filter(
      (listing) => listing.completeness === 'truncated',
    ).length,
    unknownListingCount: listings.filter(
      (listing) => listing.completeness === 'unknown',
    ).length,
  };
}

function packageListingCacheKey(kind: string, maxResults: number): string {
  return maxResults === DEFAULT_PACKAGE_LISTING_LIMIT
    ? kind
    : `${kind}:maxResults:${maxResults}`;
}

function resolvePackageListingLimit(options?: PackageListingOptions): number {
  const maxResults = options?.maxResults ?? DEFAULT_PACKAGE_LISTING_LIMIT;
  validatePackageObjectListingLimit(maxResults);
  return maxResults;
}

type SubpackageCandidate = {
  ref: PackageObjectReference & { name: string };
  probeIndex: number;
};

function collectSubpackageCandidates(
  rows: readonly PackageObjectReference[],
  packageName: string,
): SubpackageCandidate[] {
  const normalizedPackageName = packageName.toUpperCase();
  return rows
    .map((ref, probeIndex) => ({ ref, probeIndex }))
    .filter(
      (candidate): candidate is SubpackageCandidate =>
        typeof candidate.ref.name === 'string' &&
        candidate.ref.name.length > 0 &&
        candidate.ref.type === 'DEVC/K' &&
        candidate.ref.name.toUpperCase() !== normalizedPackageName,
    );
}

type LoadedSubpackageCandidate =
  | { probeIndex: number; pkg: AdkPackage }
  | { probeIndex: number; error: unknown };

async function loadSubpackageCandidates(
  ctx: AdkContext,
  candidates: readonly SubpackageCandidate[],
  limit: number,
): Promise<AdkPackage[]> {
  // Rows beyond the display limit are evidence probes: a stale extra row must
  // not reject rows inside the legacy window, while in-window failures do.
  const loaded: LoadedSubpackageCandidate[] = await mapOrdered(
    candidates,
    PACKAGE_CANDIDATE_LOOKUP_CONCURRENCY,
    async ({ ref, probeIndex }) => {
      const pkg = new AdkPackage(ctx, ref.name);
      try {
        await pkg.load();
        return { probeIndex, pkg } as const;
      } catch (error) {
        return { probeIndex, error } as const;
      }
    },
  );

  for (const entry of loaded) {
    if ('error' in entry && entry.probeIndex < limit) {
      throw entry.error;
    }
  }

  return loaded.flatMap((entry) => ('pkg' in entry ? [entry.pkg] : []));
}

function createDirectSubpackageListing(input: {
  probe: PackageRowsBoundedResult;
  subpackages: AdkPackage[];
  candidateCount: number;
  directCandidateCount: number;
}): AdkPackageSubpackagesListing {
  const { probe, subpackages, candidateCount, directCandidateCount } = input;
  const completeness: PackageObjectListingCompleteness =
    directCandidateCount > probe.limit
      ? 'truncated'
      : probe.rows.length > probe.limit
        ? 'unknown'
        : 'complete';
  const baseMetadata = createPackageObjectListingMetadata({
    returnedCount: subpackages.length,
    limit: probe.limit,
    requestedMaxResults: probe.requestedMaxResults,
    rawResultCount: probe.rows.length,
    filteredResultCount: directCandidateCount,
    completeness,
    // Legacy subpackage discovery never required per-row packageName;
    // directness is established from loaded superPackage metadata.
    missingPackageName: 'include',
  });

  return {
    subpackages,
    objectListing: {
      ...baseMetadata,
      directSubpackages: {
        hierarchical: true,
        candidateCount,
        directCandidateCount,
      },
    },
  };
}

async function listDirectSubpackages(
  ctx: AdkContext,
  packageName: string,
  maxResults: number,
): Promise<AdkPackageSubpackagesListing> {
  const probe = await queryPackageRowsBounded(ctx.client, {
    packageName,
    objectType: 'DEVC',
    maxResults,
  });
  const candidates = collectSubpackageCandidates(probe.rows, packageName);
  const loadedPackages = await loadSubpackageCandidates(
    ctx,
    candidates,
    probe.limit,
  );
  const normalizedPackageName = packageName.toUpperCase();
  const directCandidates = loadedPackages.filter(
    (pkg) => pkg.superPackage?.name?.toUpperCase() === normalizedPackageName,
  );

  return createDirectSubpackageListing({
    probe,
    subpackages: directCandidates.slice(0, probe.limit),
    candidateCount: candidates.length,
    directCandidateCount: directCandidates.length,
  });
}

/**
 * ADK Package object
 *
 * Inherits from AdkMainObject which provides:
 * - AdkObject: name, type, description, version, language, changedBy/At, createdBy/At, links
 * - AdkMainObject: packageRef, responsible, masterLanguage, masterSystem, abapLanguageVersion
 *
 * Note: For packages, the parent package is stored in `superPackage` not `packageRef`.
 * The `package` getter is overridden to return the super package name.
 */
export class AdkPackage
  extends AdkMainObject<typeof PackageKind, PackageXml>
  implements AbapPackage
{
  static readonly kind = PackageKind;
  readonly kind = AdkPackage.kind;

  // ADT object URI
  get objectUri(): string {
    return `/sap/bc/adt/packages/${encodeURIComponent(this.name)}`;
  }

  // Override package getter to use superPackage (packages use superPackage, not packageRef)
  override get package(): string {
    return (
      (this.dataSync as unknown as { superPackage?: { name?: string } })
        .superPackage?.name ?? ''
    );
  }

  // pak:* elements
  get attributes(): PackageAttributes {
    const attrs = this.dataSync.attributes;
    return {
      packageType: (attrs?.packageType ??
        'development') as PackageAttributes['packageType'],
      isEncapsulated: attrs?.isEncapsulated ?? false,
      isAddingObjectsAllowed: attrs?.isAddingObjectsAllowed ?? true,
      recordChanges: attrs?.recordChanges ?? false,
      languageVersion: attrs?.languageVersion ?? '',
    };
  }

  get superPackage(): ObjectReference | undefined {
    const sp = this.dataSync.superPackage;
    if (!sp?.name) return undefined;
    return {
      uri: sp.uri ?? '',
      type: sp.type ?? 'DEVC/K',
      name: sp.name,
      description: sp.description,
    };
  }

  get applicationComponent(): ApplicationComponent | undefined {
    const ac = this.dataSync.applicationComponent;
    if (!ac?.name) return undefined;
    return {
      name: ac.name,
      description: ac.description ?? '',
    };
  }

  get transport(): TransportConfig | undefined {
    const t = this.dataSync.transport;
    if (!t) return undefined;
    return {
      softwareComponent: t.softwareComponent?.name
        ? {
            name: t.softwareComponent.name,
            description: t.softwareComponent.description ?? '',
          }
        : undefined,
      transportLayer: t.transportLayer?.name
        ? {
            name: t.transportLayer.name,
            description: t.transportLayer.description ?? '',
          }
        : undefined,
    };
  }

  // Lazy segments

  /**
   * List direct package objects with bounded returned-row evidence.
   *
   * This metadata-preserving form uses strict packageName equality, matching
   * the legacy getObjects() filter. Rows with missing packageName evidence are
   * explicitly excluded here even though the shared service-level helper
   * defaults to lenient inclusion.
   */
  async listObjects(
    options?: PackageListingOptions,
  ): Promise<AdkPackageObjectsListing> {
    const maxResults = resolvePackageListingLimit(options);
    return this.lazy(
      packageListingCacheKey('objects', maxResults),
      async () => {
        const result = await listPackageObjectsBounded(this.ctx.client, {
          packageName: this.name,
          maxResults,
          missingPackageName: 'exclude',
          requireObjectName: true,
        });

        const objects = result.objects
          .filter((ref): ref is typeof ref & { name: string } =>
            Boolean(ref.name),
          )
          .map((ref) => ({
            kind: ref.type ?? '',
            type: ref.type ?? '',
            name: ref.name,
            description: ref.description ?? '',
            package: ref.packageName ?? '',
            ...(ref.uri ? { uri: ref.uri } : {}),
          }));

        return {
          objects,
          objectListing: {
            ...result.objectListing,
            returnedCount: objects.length,
          },
        };
      },
    );
  }

  /**
   * List direct subpackages with bounded hierarchical-search evidence.
   *
   * quickSearch with packageName is hierarchical, so directness is proven by
   * loading every candidate in the probe window and comparing superPackage.
   */
  async listSubpackages(
    options?: PackageListingOptions,
  ): Promise<AdkPackageSubpackagesListing> {
    const maxResults = resolvePackageListingLimit(options);
    return this.lazy(packageListingCacheKey('subpackages', maxResults), () =>
      listDirectSubpackages(this.ctx, this.name, maxResults),
    );
  }

  /**
   * List recursive subpackages with conservative per-package aggregate
   * evidence. The returned count is returned-row evidence, never an exact
   * package-tree total.
   */
  async listAllSubpackages(
    options?: PackageListingOptions,
  ): Promise<AdkPackageAllSubpackagesListing> {
    const maxResults = resolvePackageListingLimit(options);
    return this.lazy(
      packageListingCacheKey('allSubpackages', maxResults),
      async () => {
        const subpackages: AdkPackage[] = [];
        const subpackageListings: AdkPackageScopedSubpackageListing[] = [];
        const visited = new Set([this.name.toUpperCase()]);
        let frontier: AdkPackage[] = [this];

        while (frontier.length > 0) {
          const listings = await mapOrdered(
            frontier,
            PACKAGE_CANDIDATE_LOOKUP_CONCURRENCY,
            async (pkg) => ({
              pkg,
              listing: await pkg.listSubpackages({ maxResults }),
            }),
          );
          const nextFrontier: AdkPackage[] = [];

          for (const { pkg, listing } of listings) {
            subpackageListings.push({
              packageName: pkg.name,
              objectListing: listing.objectListing,
            });

            for (const child of listing.subpackages) {
              const key = child.name.toUpperCase();
              if (visited.has(key)) continue;
              visited.add(key);
              subpackages.push(child);
              nextFrontier.push(child);
            }
          }

          frontier = nextFrontier;
        }

        const contributingListings = subpackageListings.map(
          (entry) => entry.objectListing,
        );

        return {
          subpackages,
          objectListing: {
            returnedCount: subpackages.length,
            limit: maxResults,
            completeness:
              aggregatePackageListingCompleteness(contributingListings),
            totalCount: null,
            totalCountAvailable: false,
            packageCount: subpackageListings.length,
            subpackageListings,
            ...countListingsByCompleteness(contributingListings),
          },
        };
      },
    );
  }

  /**
   * List recursive objects with conservative per-package aggregate evidence.
   * The returned count is deduplicated returned-row evidence, never an exact
   * package total.
   */
  async listAllObjects(
    options?: PackageListingOptions,
  ): Promise<AdkPackageAllObjectsListing> {
    const maxResults = resolvePackageListingLimit(options);
    return this.lazy(
      packageListingCacheKey('allObjects', maxResults),
      async () => {
        const traversal = await this.listAllSubpackages({ maxResults });
        const packages = [this, ...traversal.subpackages];
        const directListings = await mapOrdered(
          packages,
          PACKAGE_CANDIDATE_LOOKUP_CONCURRENCY,
          async (pkg) => ({
            pkg,
            listing: await pkg.listObjects({ maxResults }),
          }),
        );

        const allObjects: AbapObject[] = [];
        const objectListings: AdkPackageScopedObjectListing[] = [];
        for (const { pkg, listing } of directListings) {
          allObjects.push(...listing.objects);
          objectListings.push({
            packageName: pkg.name,
            objectListing: listing.objectListing,
          });
        }

        // Deduplicate by type+name — SAP quickSearch may return the same
        // object at multiple package hierarchy levels.
        const seen = new Set<string>();
        const objects = allObjects.filter((obj) => {
          const key = `${obj.type}:${obj.name}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });

        const subpackageListings = traversal.objectListing.subpackageListings;
        const contributingListings = [
          ...objectListings.map((entry) => entry.objectListing),
          ...subpackageListings.map((entry) => entry.objectListing),
        ];

        return {
          objects,
          objectListing: {
            returnedCount: objects.length,
            limit: maxResults,
            completeness:
              aggregatePackageListingCompleteness(contributingListings),
            totalCount: null,
            totalCountAvailable: false,
            packageCount: packages.length,
            objectListings,
            subpackageListings,
            ...countListingsByCompleteness(contributingListings),
          },
        };
      },
    );
  }

  /** Legacy compatibility form: direct subpackages without metadata. */
  async getSubpackages(): Promise<AbapPackage[]> {
    return (await this.listSubpackages()).subpackages;
  }

  /** Legacy compatibility form: direct objects without metadata. */
  async getObjects(): Promise<AbapObject[]> {
    return (await this.listObjects()).objects;
  }

  /** Legacy compatibility form: recursive objects without metadata. */
  async getAllObjects(): Promise<AbapObject[]> {
    return (await this.listAllObjects()).objects;
  }

  // ============================================
  // Deferred Loading (implements abstract from AdkObject)
  // ============================================

  override async load(): Promise<this> {
    const response = await this.ctx.client.adt.packages.get(this.name);
    // Type guard: response is a union of { package } | { packageTree }
    // ADK Package objects only use the package variant
    if (!response || !('package' in response) || !response.package) {
      throw new Error(
        `Package '${this.name}' not found or returned empty response`,
      );
    }
    // Unwrap the package element from the response
    this.setData(response.package);
    return this;
  }

  protected override get wrapperKey() {
    return 'package' as const;
  }
  protected override get crudContract(): any {
    return this.ctx.client.adt.packages;
  }

  /**
   * Get skeleton data for package creation (POST).
   *
   * SAP requires ALL elements in the Package xs:sequence, even if empty.
   * The sequence order is: attributes, superPackage, extensionAlias, switch,
   * applicationComponent, transport, translation, useAccesses,
   * packageInterfaces, subPackages.
   * Missing elements cause "System expected the element ..." 400 errors.
   */
  protected override async getSkeletonData(): Promise<Record<string, unknown>> {
    const rawData = await this.data();
    const d = rawData as Record<string, unknown>;
    return {
      name: d.name,
      type: d.type ?? 'DEVC/K',
      description: d.description ?? '',
      language: d.language ?? 'EN',
      masterLanguage: d.masterLanguage ?? 'EN',
      responsible: d.responsible ?? '',
      // All xs:sequence elements required by SAP (even if empty)
      attributes: d.attributes ?? { packageType: 'development' },
      superPackage: d.superPackage ?? {},
      extensionAlias: d.extensionAlias ?? {},
      switch: d.switch ?? {},
      applicationComponent: d.applicationComponent ?? {},
      transport: d.transport ?? {},
      translation: d.translation ?? {},
      useAccesses: d.useAccesses ?? {},
      packageInterfaces: d.packageInterfaces ?? {},
      subPackages: d.subPackages ?? {},
    };
  }

  // Lock/unlock inherited from AdkObject using generic lock service

  // ============================================
  // Static Factory Methods
  // ============================================

  /**
   * Get a package by name
   *
   * @param name - Package name (e.g., '$TMP', 'ZPACKAGE')
   * @param ctx - Optional ADK context (uses global context if not provided)
   */
  static async get(name: string, ctx?: AdkContext): Promise<AdkPackage> {
    const context = ctx ?? getGlobalContext();
    const pkg = new AdkPackage(context, name);
    await pkg.load();
    return pkg;
  }

  /**
   * Check if a package exists on SAP
   *
   * @param name - Package name
   * @param ctx - Optional ADK context (uses global context if not provided)
   * @returns true if package exists, false otherwise
   */
  static async exists(name: string, ctx?: AdkContext): Promise<boolean> {
    try {
      const context = ctx ?? getGlobalContext();
      const pkg = new AdkPackage(context, name);
      await pkg.load();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Create a new package on SAP
   *
   * Builds an AdkPackage with the given data and saves it in 'create' mode.
   *
   * @param name - Package name (e.g., 'ZABAPGIT_EXAMPLES_CLAS')
   * @param data - Package data (superPackage, attributes, transport, etc.)
   * @param options - Save options (transport request)
   * @param ctx - Optional ADK context (uses global context if not provided)
   */
  static async create(
    name: string,
    data: Partial<PackageXml>,
    options?: { transport?: string },
    ctx?: AdkContext,
  ): Promise<AdkPackage> {
    const context = ctx ?? getGlobalContext();
    const pkg = new AdkPackage(context, name);
    // SAP requires ALL elements in the Package sequence, even if empty.
    // The sequence is: attributes, superPackage, extensionAlias, switch,
    // applicationComponent, transport, translation, useAccesses,
    // packageInterfaces, subPackages.
    // Missing elements cause "System expected the element ..." errors.
    pkg.setData({
      name,
      type: 'DEVC/K',
      description: data.description ?? name,
      responsible: data.responsible ?? '',
      attributes: {
        packageType: 'development',
        ...data.attributes,
      },
      superPackage: data.superPackage ?? {},
      extensionAlias: data.extensionAlias ?? {},
      switch: data.switch ?? {},
      applicationComponent: data.applicationComponent ?? {},
      transport: data.transport ?? {},
      translation: data.translation ?? {},
      useAccesses: data.useAccesses ?? {},
      packageInterfaces: data.packageInterfaces ?? {},
      subPackages: data.subPackages ?? {},
      ...data,
    } as PackageXml);
    await pkg.save({ transport: options?.transport, mode: 'create' });
    return pkg;
  }

  /**
   * Delete an ABAP package from SAP
   *
   * @param name - Package name
   * @param options - Delete options (transport, lockHandle)
   * @param ctx - Optional ADK context (uses global context if not provided)
   */
  static async delete(
    name: string,
    options?: { transport?: string; lockHandle?: string },
    ctx?: AdkContext,
  ): Promise<void> {
    const context = ctx ?? getGlobalContext();
    const pkg = new AdkPackage(context, name.toUpperCase());
    await pkg.crudContract.delete(name.toUpperCase(), {
      ...(options?.transport && { corrNr: options.transport }),
      ...(options?.lockHandle && { lockHandle: options.lockHandle }),
    });
  }
}

// Self-register with ADK registry
import { registerObjectType } from '../../../base/registry';
registerObjectType('DEVC', PackageKind, AdkPackage, {
  endpoint: 'packages',
  nameTransform: 'preserve',
});
