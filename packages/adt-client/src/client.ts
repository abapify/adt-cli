/**
 * ADT Client V2 - Contract-Based Architecture
 *
 * Provides typed access to SAP ADT REST APIs:
 * - client.adt.*   - Typed ADT REST contracts (speci-generated)
 * - client.fetch() - Generic HTTP utility for raw requests
 *
 * Note: Business logic (transport management, etc.) has moved to @abapify/adk
 * Use AdkTransportRequest for transport operations.
 */

import {
  createAdtAdapter,
  type AdtAdapterConfig,
  type BoundedTextRetryOptions,
} from './adapter';
import {
  createAdtClient as createAdtContractClient,
  type AdtClientType,
  type HttpAdapter,
  type HttpRequestOptions,
} from '@abapify/adt-contracts';
import {
  createAuthorizationDefaultsService,
  createAuthorizationObjectsService,
  createEnhancementImplementationsService,
  createHttpServicesService,
  createKtdDocumentsService,
  createSetGetParametersService,
  createSourceHistoryService,
  createTransactionsService,
  createTransportService,
  createUsageReferencesService,
  type AuthorizationDefaultsService,
  type AuthorizationObjectsService,
  type EnhancementImplementationsService,
  type HttpServicesService,
  type KtdDocumentsService,
  type SetGetParametersService,
  type SourceHistoryService,
  type TransactionsService,
  type TransportService,
  type UsageReferencesService,
} from './services';

/**
 * Fetch options for generic HTTP requests
 */
export interface FetchOptions {
  method?: 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  body?: string;
  /**
   * Explicitly assert that this arbitrary GET/HEAD endpoint is idempotent and
   * may receive at most one bounded retry after SAP HTTP 429/503. Never use
   * for writes, actions, security-session/CSRF handshakes, or endpoints whose
   * replay safety is unknown. Omitted means raw fetch never retries implicitly.
   */
  retryTransient?: boolean;
}

/** Options for a bounded authenticated GET that returns plain text. */
export interface BoundedTextFetchOptions {
  headers?: Record<string, string>;
  /**
   * Bounded transient-retry tuning, forwarded to the adapter unchanged.
   * Retries are opt-in: when omitted, the read runs exactly one attempt.
   */
  retry?: BoundedTextRetryOptions;
}

/**
 * Create ADT client with contract-based architecture
 *
 * @example
 * // Basic usage
 * const client = createAdtClient({
 *   baseUrl: 'https://sap-system.com:8000',
 *   username: 'user',
 *   password: 'pass',
 *   client: '100'
 * });
 *
 * // Contract access
 * const session = await client.adt.core.http.sessions.getSession();
 * const transport = await client.adt.cts.transportrequests.get('TRLK900001');
 *
 * // Generic fetch utility
 * const response = await client.fetch('/sap/bc/adt/arbitrary/endpoint', {
 *   method: 'GET',
 *   headers: { Accept: 'application/xml' }
 * });
 *
 * // For business logic, use ADK:
 * // import { initializeAdk, AdkTransportRequest } from '@abapify/adk';
 * // initializeAdk(client);
 * // const transport = await AdkTransportRequest.get('TRLK900001');
 */

// Re-export AdtClientType from adt-contracts for consumers
export type { AdtClientType } from '@abapify/adt-contracts';

/**
 * Services layer - business logic orchestration
 */
interface AdtServices {
  transports: TransportService;
  sourceHistory: SourceHistoryService;
  setGetParameters: SetGetParametersService;
  authorizationObjects: AuthorizationObjectsService;
  authorizationDefaults: AuthorizationDefaultsService;
  httpServices: HttpServicesService;
  ktdDocuments: KtdDocumentsService;
  enhancementImplementations: EnhancementImplementationsService;
  transactions: TransactionsService;
  usageReferences: UsageReferencesService;
}

// Return type explicitly defined to avoid TS7056 "exceeds maximum length" error
interface AdtClientReturn {
  adt: AdtClientType;
  services: AdtServices;
  fetch: (url: string, options?: FetchOptions) => Promise<unknown>;
  readTextBounded: (
    url: string,
    maxBytes: number,
    options?: BoundedTextFetchOptions,
  ) => Promise<string>;
  /** Clear cached ETag for a specific URL, or all ETags if no URL given */
  clearETag: (url?: string) => void;
}

export function createAdtClient(config: AdtAdapterConfig): AdtClientReturn {
  const adapter = createAdtAdapter(config);
  /**
   * Only calls crossing the typed speci client boundary receive the default
   * transient-read marker. Raw fetch below uses the original adapter and is
   * therefore never retried merely because its method is GET/HEAD. Endpoint
   * metadata is spread after the default so a contract can opt out explicitly.
   */
  const typedContractAdapter: HttpAdapter = {
    request: <TResponse = unknown>(
      options?: HttpRequestOptions,
    ): Promise<TResponse> => {
      if (!options) {
        throw new TypeError('Typed contract requests require options.');
      }
      const method = options.method.toUpperCase();
      if (method !== 'GET' && method !== 'HEAD') {
        return adapter.request<TResponse>(options);
      }
      return adapter.request<TResponse>({
        ...options,
        metadata: { retryTransient: true, ...options.metadata },
      });
    },
  };
  const adtClient = createAdtContractClient({
    baseUrl: config.baseUrl,
    adapter: typedContractAdapter,
  });

  // Create fetch function for raw HTTP access
  const fetchFn = (url: string, options?: FetchOptions): Promise<unknown> => {
    const method = options?.method || 'GET';
    const headers = options?.headers || {};
    const body = options?.body;

    const requestOptions: HttpRequestOptions = {
      method,
      url,
      headers,
      body,
      ...(options?.retryTransient === true
        ? { metadata: { retryTransient: true } }
        : {}),
    };

    return adapter.request<unknown>(requestOptions);
  };

  const readTextBounded = async (
    url: string,
    maxBytes: number,
    options?: BoundedTextFetchOptions,
  ): Promise<string> =>
    adapter.readTextBounded(
      {
        url,
        headers: options?.headers,
        retry: options?.retry,
      },
      maxBytes,
    );

  // Create services layer
  const services: AdtServices = {
    transports: createTransportService(adtClient),
    sourceHistory: createSourceHistoryService(
      adtClient,
      (sourceUri, maxBytes, accept) =>
        readTextBounded(sourceUri, maxBytes, {
          headers: { Accept: accept ?? 'text/plain' },
        }),
    ),
    setGetParameters: createSetGetParametersService(adtClient),
    authorizationObjects: createAuthorizationObjectsService(adtClient),
    authorizationDefaults: createAuthorizationDefaultsService(adtClient),
    httpServices: createHttpServicesService(adtClient),
    ktdDocuments: createKtdDocumentsService(adtClient),
    enhancementImplementations:
      createEnhancementImplementationsService(adtClient),
    transactions: createTransactionsService(adtClient),
    usageReferences: createUsageReferencesService(adtClient),
  };

  return {
    /**
     * Typed ADT REST contracts
     * Direct access to speci-generated client methods
     */
    adt: adtClient,

    /**
     * Services layer - business logic orchestration
     * Higher-level operations that combine multiple contract calls
     */
    services,

    /**
     * Generic fetch utility for arbitrary ADT endpoints
     * Useful for debugging, testing, or accessing undocumented APIs
     *
     * @param url - The ADT endpoint path (e.g., '/sap/bc/adt/core/http/sessions')
     * @param options - Request options (method, headers, body)
     * @returns Raw response
     */
    fetch: fetchFn,

    /**
     * Read an authenticated plain-text endpoint while enforcing a byte limit.
     */
    readTextBounded,

    /**
     * Clear cached ETag for a specific URL, or all ETags if no URL given.
     * Use after operations that may invalidate server-side ETags.
     */
    clearETag: (url?: string) => adapter.clearETag(url),
  };
}

export type AdtClient = ReturnType<typeof createAdtClient>;
