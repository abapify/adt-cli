/**
 * DEVC - ABAP Package
 */

// Public types
export type {
  AbapPackage,
  PackageType,
  PackageAttributes,
  ObjectReference,
  ApplicationComponent,
  SoftwareComponent,
  TransportLayer,
  TransportConfig,
} from './devc.types';

// ADK object (internal implementation)
export { AdkPackage, DEFAULT_PACKAGE_LISTING_LIMIT } from './devc.model';

// Schema-inferred type for raw API response
export type { PackageXml } from './devc.model';
export type {
  AdkPackageAllObjectsListing,
  AdkPackageAllSubpackagesListing,
  AdkPackageObjectsListing,
  AdkPackageRecursiveObjectListingMetadata,
  AdkPackageRecursiveSubpackageListingMetadata,
  AdkPackageScopedObjectListing,
  AdkPackageScopedSubpackageListing,
  AdkPackageSubpackagesListing,
  PackageListingOptions,
  PackageSubpackageListingMetadata,
} from './devc.model';

// Bounded package listing contract shared with adt-services
export {
  aggregatePackageListingCompleteness,
  listPackageObjectsBounded,
  validatePackageMissingPackageNamePolicy,
  validatePackageObjectListingLimit,
} from './listing';
export type {
  ListPackageObjectsBoundedInput,
  PackageMissingPackageNamePolicy,
  PackageObjectListingCompleteness,
  PackageObjectListingMetadata,
  PackageObjectListingResult,
  PackageObjectReference,
} from './listing';
