/**
 * ADK v2 - ABAP Development Kit
 *
 * Facade over ADT client providing stable ABAP object interfaces.
 *
 * Usage:
 *   import { createAdk, type AbapPackage } from '@abapify/adk';
 *
 *   const adk = createAdk(client);
 *   const pkg = await adk.getPackage('ZPACKAGE');
 *   const objects = await pkg.getObjects();
 */

// Base types
export type { AbapObject } from './base/types';
export type { AdkContext } from './base/context';
export type { LockRegistry, LockEntry } from './base/lock-registry';
export type { LockStore, LockService } from '@abapify/adt-locks';
export { createLockService } from '@abapify/adt-locks';
export {
  AdkObject,
  AdkMainObject,
  AdkPostCreateLockError,
  type LockHandle,
  type SaveOptions,
  type ActivationResult,
  type AtomLink,
  type AdtObjectReference,
  type AdkObjectData,
  type AdkMainObjectData,
} from './base/model';

// Typed loaded-metadata contract shared by all ADK model families
export {
  isAdkLoadedMetadataProvider,
  type AdkLoadedMetadataProvider,
} from './base/loaded-metadata';
export { extractAdtObjectReferences } from './base/object-references';

// Object Set - bulk operations service
export {
  AdkObjectSet,
  type BulkSaveResult,
  type BulkSaveOptions,
  type BulkActivateOptions,
} from './base/object-set';

// ADT integration layer - single point for adt-client types
export type {
  AdtClient,
  AdtContracts,
  AdkContract,
  ClassResponse,
  InterfaceResponse,
  PackageResponse,
  ProgramResponse,
  IncludeResponse,
  FunctionGroupResponse,
  FunctionModuleResponse,
  TransportGetResponse,
  DomainResponse,
  DataElementResponse,
  TableTypeResponse,
  SetGetParameterResponse,
  AuthorizationObjectResponse,
  AuthorizationObjectPayload,
  AuthorizationDefaultResponse,
  AuthorizationDefaultPayload,
  HttpServiceResponse,
  HttpServicePayload,
  BadiResponse,
} from './base/adt';
export { createAdkContract } from './base/adt';

// Global context management
export {
  initializeAdk,
  getGlobalContext,
  isAdkInitialized,
  resetAdk,
  tryGetGlobalContext,
} from './base/global-context';

// Package types and class
export type {
  AbapPackage,
  PackageType,
  PackageAttributes,
  ObjectReference,
  ApplicationComponent,
  SoftwareComponent,
  TransportLayer,
  TransportConfig,
  PackageXml, // Raw API response type (inferred from schema)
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
  ListPackageObjectsBoundedInput,
  PackageMissingPackageNamePolicy,
  PackageObjectListingCompleteness,
  PackageObjectListingMetadata,
  PackageObjectListingResult,
  PackageObjectReference,
} from './objects/repository/devc';
export {
  AdkPackage,
  DEFAULT_PACKAGE_LISTING_LIMIT,
  listPackageObjectsBounded,
  validatePackageMissingPackageNamePolicy,
  validatePackageObjectListingLimit,
} from './objects/repository/devc';

// Class types and class
export type {
  AbapClass,
  ClassCategory,
  ClassVisibility,
  ClassInclude,
  ClassIncludeType,
  ClassXml, // Raw API response type
} from './objects/repository/clas';
export { AdkClass } from './objects/repository/clas';

// Interface types and class
export type {
  AbapInterface,
  InterfaceXml, // Raw API response type
} from './objects/repository/intf';
export { AdkInterface } from './objects/repository/intf';

// Program types and class
export type {
  AbapProgram,
  ProgramXml, // Raw API response type
} from './objects/repository/prog';
export { AdkProgram } from './objects/repository/prog';
export {
  AdkClassTextPool,
  AdkProgramTextPool,
  type ClassTextPoolData,
  type ProgramTextPoolData,
} from './objects/repository/rept';
export { AdkMessageClass } from './objects/repository/msag/msag.model';
export {
  AdkSetGetParameter,
  type SetGetParameterData,
} from './objects/repository/para';
export {
  AdkAuthorizationObject,
  type AuthorizationObjectData,
} from './objects/repository/suso';
export {
  AdkAuthorizationDefault,
  type AuthorizationDefaultData,
  type AuthorizationDefaultCheckFlagRow,
  type AuthorizationDefaultValueRow,
} from './objects/repository/sush';
export { AdkIcfService, type HttpServiceData } from './objects/repository/sicf';
export {
  AdkTransaction,
  type TransactionData,
} from './objects/repository/tran';
export {
  AdkKtdDocument,
  type KtdDocumentData,
  type KtdDocumentElementRow,
  type KtdDocumentInstructionRow,
} from './objects/repository/sktd';
export {
  AdkDmeeTree,
  parseDmeeObjectName,
  isDmeeObjectType,
  type DmeeTreeData,
  type ParsedDmeeObjectName,
} from './objects/repository/dmee';

// Include types and class
export type {
  AbapInclude,
  IncludeXml, // Raw API response type
} from './objects/repository/incl';
export { AdkInclude } from './objects/repository/incl';

// Function group types and class
export type {
  AbapFunctionGroup,
  FunctionGroupXml, // Raw API response type
} from './objects/repository/fugr';
export { AdkFunctionGroup } from './objects/repository/fugr';

// Function module types and class (child of function group)
export type {
  AbapFunctionModule,
  FunctionModuleXml, // Raw API response type
} from './objects/repository/fugr';
export { AdkFunctionModule } from './objects/repository/fugr';

// Function-group include types and class (child of function group)
export type {
  AbapFunctionInclude,
  FunctionIncludeXml, // Raw API response type
} from './objects/repository/fugr';
export { AdkFunctionInclude } from './objects/repository/fugr';

// DDIC types and classes
export {
  AdkDomain,
  AdkDataElement,
  AdkTable,
  AdkStructure,
  AdkTableType,
  type DomainXml,
  type DataElementXml,
  type TableXml,
  type TableTypeXml,
} from './objects/ddic';

// CDS types (DDL, DCL)
export {
  AdkDdlSource,
  AdkDclSource,
  AdkDdlExtension,
  AdkScalarFunctionDefinition,
  AdkScalarFunctionImplementation,
  AdkEntityBuffer,
  AdkCdsAspect,
  AdkCdsType,
  AdkDynamicCache,
  AdkTuningIndex,
  AdkStaticCache,
  AdkExternalSchema,
} from './objects/cds';

// RAP types and classes
export { AdkBehaviorDefinition } from './objects/repository/bdef';
export {
  AdkBadi,
  type BadiEnhancementImplementationData,
} from './objects/repository/badi';
export {
  AdkClassicBadiDefinition,
  AdkClassicBadiImplementation,
} from './objects/repository/classic-badi';
export { AdkServiceDefinition } from './objects/repository/srvd';
export { AdkServiceBinding } from './objects/repository/srvb';

// CTS types (legacy complex transport)
export type {
  TransportData,
  TransportRequestData,
  TransportTaskData,
  TransportObjectData,
  TransportStatus,
  TransportType,
  TransportCreateOptions,
  TransportUpdateOptions,
  ReleaseResult,
} from './objects/cts';
export {
  AdkTransportItem,
  AdkTransportRequest,
  AdkTransportTask,
  AdkTransportObject,
  clearConfigCache,
} from './objects/cts';

// CTS - Simplified transport for import operations
export {
  AdkTransport,
  AdkTransportObjectRef,
  AdkTransportTaskRef,
  MergedTransportView,
  matchesSelector,
  resolveTransportObjects,
  resolveClassComponentOwnerName,
  isClassOwnedRepsReference,
  isFunctionGroupRepsReference,
  resolveProgramRepresentationType,
  type ProgramRepresentationType,
  type TransportObjectOwnerReference,
  type TransportObjectSelector,
  type TransportResponse,
  type ResolvedTransportObjects,
} from './objects/cts';

// CTS source-history manifest (metadata references only)
export {
  buildTransportSourceManifest,
  isRepositoryObjectSubtypeConflictDiagnostic,
  listObjectSourceVersions,
  METADATA_SNAPSHOT_OBJECT_TYPES,
  ObjectSourceHistoryError,
  selectTransportSourceVersions,
  type BuildTransportSourceManifestOptions,
  type ListObjectSourceVersionsOptions,
  type ObjectSourceHistoryErrorCode,
  type ObjectSourceHistoryIdentity,
  type ObjectSourceVersionsComponent,
  type ObjectSourceVersionsResult,
  type RepositoryObjectSubtypeConflictDiagnostic,
  type RepositoryObjectSubtypeConflictDiagnosticDetails,
  type SourceHistoryDiagnostic,
  type SourceHistoryDiagnosticCode,
  type TransportSourceChangeKind,
  type TransportSourceDiagnostic,
  type TransportSourceManifest,
  type TransportInventoryResolution,
  type TransportObjectInventoryEntry,
  type TransportSourceManifestAbsentComponent,
  type TransportSourceManifestComponent,
  type TransportSourceManifestEntry,
  type TransportSourceManifestObject,
  type TransportSourceVersionSelection,
} from './transport-source-manifest';

// Factory and registry
export type { AdkFactory } from './factory';
export {
  createAdk,
  createAdkFactory,
  AdkGenericObject,
  parseXmlIdentity,
} from './factory';
export {
  registerObjectType,
  resolveType,
  resolveKind,
  parseAdtType,
  getMainType,
  getKindForType,
  getTypeForKind,
  isTypeRegistered,
  getRegisteredTypes,
  getRegisteredKinds,
  getEndpointForType,
  getObjectUri,
  getObjectRootUri,
  normalizeObjectName,
  ADT_TYPE_MAPPINGS,
  type NameTransform,
  type RegisterObjectTypeOptions,
} from './base/registry';

// ADK kinds and type mapping
export * from './base/kinds';
export type { AdkObjectForKind } from './base/kinds';
