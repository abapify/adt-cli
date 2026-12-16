/**
 * ADT Client V2 - Minimalistic speci-based ADT client
 *
 * Uses speci's client generation instead of manually implementing HTTP calls.
 */

// Export main client factory
export {
  createAdtClient,
  type AdtClient,
  type BoundedTextFetchOptions,
} from './client';
export {
  registerAdtBeforeRequestHook,
  type AdtBeforeRequestHook,
} from './before-request';

// Export contract for advanced use cases
export { adtContract, type AdtContract } from '@abapify/adt-contracts';

// Export types
export type {
  AdtConnectionConfig,
  OperationResult,
  LockHandle,
  AdtError,
  Logger,
} from './types';

// Response types are re-exported from adt-contracts for consumers
// Note: Session and SystemInformation types are available via contract response inference

// Export adapter for advanced use cases
export {
  createAdtAdapter,
  AdtResponseTooLargeError,
  type HttpAdapter,
  type AdtAdapterConfig,
  type AdtHttpAdapter,
  type BoundedTextRequestOptions,
  type TransientReadRetryOptions,
} from './adapter';
export {
  DEFAULT_RETRY_AFTER_MAX_DELAY_MS,
  parseRetryAfter,
  type RetryAfterParseOptions,
  type RetryAfterParseResult,
  type RetryAfterSource,
} from './retry-after';
export { runWithAdtAbortSignal, activeAdtAbortSignal } from './cancellation';

// Export plugins
export {
  type ResponsePlugin,
  type ResponseContext,
  type LogFunction,
  type FileLoggingConfig,
  LoggingPlugin,
  FileLoggingPlugin,
} from './plugins';

// Export session management and shared SAP concurrency primitive
export { SessionManager, CookieStore, CsrfTokenManager } from './utils/session';
export { SapRequestSemaphore } from './utils/semaphore';

// Re-export contract types needed for declaration generation
export type {
  RestEndpointDescriptor,
  Serializable,
  RestContract,
} from '@abapify/adt-contracts';

// Re-export CRUD contract types for ADK consumers
// This allows ADK to use typed CRUD contracts without depending on adt-contracts directly
export type {
  CrudContract,
  CrudContractBase,
  CrudQueryParams,
  LockOptions,
  UnlockOptions,
  ObjectStructureOptions,
  SourceOperations,
  SourcesContract,
  IncludesContractSkeleton,
} from '@abapify/adt-contracts';

// Re-export contract response types for ADK consumers
// This allows ADK to depend only on adt-client, not adt-contracts directly
export type { ClassResponse, InterfaceResponse } from '@abapify/adt-contracts';
export type { Package as PackageResponse } from '@abapify/adt-contracts';
export type { ProgramResponse } from '@abapify/adt-contracts';
export type { IncludeResponse } from '@abapify/adt-contracts';
export type { FunctionGroupResponse } from '@abapify/adt-contracts';
export type { FunctionModuleResponse } from '@abapify/adt-contracts';
export type {
  DomainResponse,
  DataElementResponse,
  TableResponse,
  StructureResponse,
  TableTypeResponse,
} from '@abapify/adt-contracts';
export type {
  SetGetParameterResponse,
  BadiResponse,
  TransactionMetadataResponse,
  TransactionMetadataPayload,
  TransactionAffV1,
} from '@abapify/adt-contracts';
export type {
  AuthorizationObjectResponse,
  AuthorizationObjectPayload,
  AuthorizationDefaultResponse,
  AuthorizationDefaultPayload,
  HttpServiceResponse,
  HttpServicePayload,
  KtdDocumentResponse,
  KtdDocumentPayload,
  DmeeXmlTreeContent,
  DmeeXmlTreeContentResponse,
} from '@abapify/adt-contracts';

// Transport response type - exported directly from contracts
// Note: Transport business logic has moved to @abapify/adk (AdkTransportRequest)
export type { TransportResponse as TransportGetResponse } from '@abapify/adt-contracts';

// Export services layer
export {
  TransportService,
  createTransportService,
  type Transport,
  type TransportTask,
  type CreateTransportOptions,
  type ListTransportsOptions,
  UserService,
  createUserService,
  type UserInfo,
  type CurrentUserInfo,
  SourceHistoryService,
  SourceHistoryProtocolError,
  SourceVersionTooLargeError,
  assertAdtUri,
  createSourceHistoryService,
  normalizeSourceVersionFeed,
  type BoundedSourceReader,
  type SourceHistoryProtocolErrorCode,
  type SourceVersionRef,
  type SourceVersionReference,
  adtBasePath,
  canonicalizeUriEncodingCase,
  isStrictChildOfBase,
  lastRawAdtPathSegment,
  repeatsBaseSegment,
  splitFirstSegment,
  stripTrailingSlashes,
  SetGetParametersService,
  SetGetParameterUnsupportedError,
  createSetGetParametersService,
  validateSetGetParameterCollectionHref,
  type SetGetParameterReadResult,
  type SetGetParameterUnsupportedErrorCode,
  EnhancementImplementationsService,
  EnhancementImplementationUnsupportedError,
  createEnhancementImplementationsService,
  validateEnhancementImplementationCollectionHref,
  type EnhancementImplementationReadResult,
  type EnhancementImplementationUnsupportedErrorCode,
  AuthorizationObjectsService,
  HttpServicesService,
  HttpServiceUnsupportedError,
  createHttpServicesService,
  validateHttpServiceCollectionHref,
  AuthorizationObjectUnsupportedError,
  createAuthorizationObjectsService,
  validateAuthorizationObjectCollectionHref,
  type AuthorizationObjectReadResult,
  type AuthorizationObjectUnsupportedErrorCode,
  AuthorizationDefaultsService,
  AuthorizationDefaultUnsupportedError,
  createAuthorizationDefaultsService,
  validateAuthorizationDefaultCollectionHref,
  type AuthorizationDefaultReadResult,
  type AuthorizationDefaultUnsupportedErrorCode,
  type HttpServiceReadResult,
  type HttpServiceUnsupportedErrorCode,
  TransactionsService,
  TransactionUnsupportedError,
  TransactionConsistencyError,
  createTransactionsService,
  validateTransactionCollectionHref,
  type TransactionReadResult,
  type TransactionSourceReadResult,
  type TransactionUnsupportedErrorCode,
  type TransactionConsistencyErrorCode,
  type TransactionConsistencyErrorKind,
  UsageReferencesService,
  createUsageReferencesService,
  parseUsageReferencesResult,
  filterReferencesByPackagePrefixes,
  type UsageReference,
  type UsageReferencesResult,
  type FindUsageReferencesOptions,
  KtdDocumentsService,
  KtdDocumentUnsupportedError,
  createKtdDocumentsService,
  validateKtdDocumentCollectionHref,
  hasInvalidKtdDocumentName,
  type KtdDocumentReadResult,
  type KtdDocumentUnsupportedErrorCode,
} from './services';
