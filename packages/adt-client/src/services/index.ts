/**
 * Services Layer - Business logic orchestration
 *
 * Architecture:
 * - Contracts (client.adt.*) = granular HTTP operations
 * - Services (client.services.*) = business logic orchestration
 * - ADK = object-focused logic (client-agnostic)
 *
 * Services bridge contracts and provide higher-level operations
 * that CLI and SDK consumers need.
 */

export {
  TransportService,
  createTransportService,
  type Transport,
  type TransportTask,
  type CreateTransportOptions,
  type ListTransportsOptions,
} from './transports';

export {
  UserService,
  createUserService,
  type UserInfo,
  type CurrentUserInfo,
} from './users';

export {
  adtBasePath,
  canonicalizeUriEncodingCase,
  isStrictChildOfBase,
  lastRawAdtPathSegment,
  repeatsBaseSegment,
  splitFirstSegment,
  stripTrailingSlashes,
} from './adt-uri-path';

export {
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
} from './source-history';

export {
  SetGetParametersService,
  SetGetParameterUnsupportedError,
  createSetGetParametersService,
  validateSetGetParameterCollectionHref,
  type SetGetParameterReadResult,
  type SetGetParameterUnsupportedErrorCode,
} from './setgetparameters';

export {
  AuthorizationObjectsService,
  AuthorizationObjectUnsupportedError,
  createAuthorizationObjectsService,
  validateAuthorizationObjectCollectionHref,
  type AuthorizationObjectReadResult,
  type AuthorizationObjectUnsupportedErrorCode,
} from './suso';
export {
  AuthorizationDefaultsService,
  AuthorizationDefaultUnsupportedError,
  createAuthorizationDefaultsService,
  validateAuthorizationDefaultCollectionHref,
  type AuthorizationDefaultReadResult,
  type AuthorizationDefaultUnsupportedErrorCode,
} from './sush';
export {
  KtdDocumentsService,
  KtdDocumentUnsupportedError,
  createKtdDocumentsService,
  validateKtdDocumentCollectionHref,
  hasInvalidKtdDocumentName,
  type KtdDocumentReadResult,
  type KtdDocumentUnsupportedErrorCode,
} from './ktd';
export {
  HttpServicesService,
  HttpServiceUnsupportedError,
  createHttpServicesService,
  validateHttpServiceCollectionHref,
  type HttpServiceReadResult,
  type HttpServiceUnsupportedErrorCode,
} from './sicf';

export {
  EnhancementImplementationsService,
  EnhancementImplementationUnsupportedError,
  createEnhancementImplementationsService,
  validateEnhancementImplementationCollectionHref,
  type EnhancementImplementationReadResult,
  type EnhancementImplementationUnsupportedErrorCode,
} from './enho';

export {
  TransactionsService,
  TransactionUnsupportedError,
  createTransactionsService,
  validateTransactionCollectionHref,
  type TransactionReadResult,
  type TransactionSourceReadResult,
  type TransactionUnsupportedErrorCode,
} from './transactions';
export {
  TransactionConsistencyError,
  type TransactionConsistencyErrorCode,
  type TransactionConsistencyErrorKind,
} from './transaction-consistency';

export {
  UsageReferencesService,
  createUsageReferencesService,
  parseUsageReferencesResult,
  filterReferencesByPackagePrefixes,
  type UsageReference,
  type UsageReferencesResult,
  type FindUsageReferencesOptions,
} from './usage-references';
