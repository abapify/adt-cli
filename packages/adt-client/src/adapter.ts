/**
 * ADT HTTP Adapter with Basic Authentication
 *
 * Implements the Speci HttpAdapter interface for ADT communication.
 * Automatically handles XML parsing/building using Serializable schemas from adt-schemas.
 */

import type { AdtConnectionConfig } from './types';
import type { HttpAdapter, HttpRequestOptions } from '@abapify/adt-contracts';
import type { ResponsePlugin, ResponseContext } from './plugins/types';
import { SessionManager } from './utils/session';
import { createAdtError } from './errors';
import { activeAdtAbortSignal } from './cancellation';
import { applyAdtBeforeRequestHooks } from './before-request';
import { Agent, fetch as undiciFetch, type Dispatcher } from 'undici';

// Re-export HttpAdapter type for consumers
/**
 * Extended ADT connection config with plugins
 */
export interface AdtAdapterConfig extends AdtConnectionConfig {
  /** Response plugins for intercepting and transforming responses */
  plugins?: ResponsePlugin[];
  /**
   * Callback when session expires (SAML redirect detected)
   * Return new cookie header to retry the request, or throw to abort
   */
  onSessionExpired?: () => Promise<string>;
}

/** Options for an authenticated GET that returns plain text. */
export interface BoundedTextRequestOptions {
  url: string;
  headers?: Record<string, string>;
}

/**
 * A response exceeded an explicit byte cap before its body was retained.
 * Deliberately carries size metadata only, never response text.
 */
export class AdtResponseTooLargeError extends Error {
  readonly code = 'ADT_RESPONSE_TOO_LARGE' as const;

  constructor(
    readonly maxBytes: number,
    readonly receivedBytes?: number,
  ) {
    super(`ADT response exceeds the ${maxBytes}-byte limit.`);
    this.name = 'AdtResponseTooLargeError';
  }
}

function contentLengthExceedsLimit(
  contentLength: string | null,
  maxBytes: number,
): number | undefined {
  if (!contentLength || !/^\d+$/.test(contentLength)) return undefined;

  const parsed = Number(contentLength);
  return Number.isSafeInteger(parsed) && parsed > maxBytes ? parsed : undefined;
}

async function abortResponse(
  response: Response,
  abortController: AbortController,
): Promise<void> {
  abortController.abort();
  try {
    await response.body?.cancel();
  } catch {
    // A reader may already own the stream; its cancellation is handled there.
  }
}

async function readResponseTextBounded(
  response: Response,
  maxBytes: number,
  abortController: AbortController,
): Promise<string> {
  const declaredBytes = contentLengthExceedsLimit(
    response.headers.get('content-length'),
    maxBytes,
  );
  if (declaredBytes !== undefined) {
    await abortResponse(response, abortController);
    throw new AdtResponseTooLargeError(maxBytes, declaredBytes);
  }

  if (!response.body) return '';

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let receivedBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      const nextReceivedBytes = receivedBytes + value.byteLength;
      if (nextReceivedBytes > maxBytes) {
        abortController.abort();
        try {
          await reader.cancel();
        } catch {
          // Abort is already enough to stop the transport if stream cancel fails.
        }
        throw new AdtResponseTooLargeError(maxBytes, nextReceivedBytes);
      }

      chunks.push(value);
      receivedBytes = nextReceivedBytes;
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(receivedBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder().decode(combined);
}

function executionAbortController(): {
  abortController: AbortController;
  dispose: () => void;
} {
  const abortController = new AbortController();
  const executionSignal = activeAdtAbortSignal();
  if (!executionSignal) {
    return { abortController, dispose: () => undefined };
  }

  const abortFromExecution = () =>
    abortController.abort(executionSignal.reason);
  if (executionSignal.aborted) {
    abortFromExecution();
  } else {
    executionSignal.addEventListener('abort', abortFromExecution, {
      once: true,
    });
  }
  return {
    abortController,
    dispose: () =>
      executionSignal.removeEventListener('abort', abortFromExecution),
  };
}

/** Decide whether a response schema is a custom JSON parser. */
function isJsonResponseSchema(
  serializableSchema: { parse: (xml: string) => unknown } | undefined,
): serializableSchema is { parse: (xml: string) => unknown } {
  if (!serializableSchema) return false;
  // Typed XML schemas expose their raw XSD shape as `schema`; passing JSON
  // text to their parser is never valid. Custom JSON schemas intentionally
  // implement `parse(rawJson)` without that XSD shape and must still run.
  return !('schema' in serializableSchema);
}

/** Parse the response body according to its content type. */
function parseResponseBody(
  contentType: string,
  rawText: string,
  serializableSchema: { parse: (xml: string) => unknown } | undefined,
): unknown {
  // Check for JSON content (including vendor-specific types like application/vnd.sap.*+json)
  const isJson =
    contentType.includes('application/json') || contentType.includes('+json');
  if (isJson) {
    if (isJsonResponseSchema(serializableSchema)) {
      return serializableSchema.parse(rawText);
    }
    return JSON.parse(rawText);
  }
  if (serializableSchema) {
    if (contentType.includes('xml')) return serializableSchema.parse(rawText);
  }
  return rawText;
}

/**
 * Create ADT HTTP adapter with Basic or SAML Authentication and plugin support
 */
/** Extended adapter with ETag management */
export interface AdtHttpAdapter extends HttpAdapter {
  /** Clear cached ETag for a specific URL, or all ETags if no URL given */
  clearETag(url?: string): void;
  /** Read an authenticated plain-text response without exceeding maxBytes. */
  readTextBounded(
    options: BoundedTextRequestOptions,
    maxBytes: number,
  ): Promise<string>;
}

export function createAdtAdapter(config: AdtAdapterConfig): AdtHttpAdapter {
  const {
    baseUrl,
    username,
    password,
    cookieHeader,
    authorizationHeader,
    client,
    language,
    logger,
    plugins = [],
    onSessionExpired,
    headersTimeoutMs,
    connectTimeoutMs,
    insecure,
  } = config;

  const dispatcher =
    headersTimeoutMs === undefined &&
    connectTimeoutMs === undefined &&
    insecure !== true
      ? undefined
      : new Agent({
          headersTimeout: headersTimeoutMs,
          connectTimeout: connectTimeoutMs,
          // nosemgrep — opt-in --insecure flag; TLS verification is on by default
          connect: insecure ? { rejectUnauthorized: false } : undefined,
        });

  /** Merge the optional Undici dispatcher into a fetch RequestInit. */
  function withDispatcher<T extends RequestInit>(
    init: T,
  ): T & { dispatcher?: Dispatcher } {
    return dispatcher ? { ...init, dispatcher } : init;
  }

  /** Keep a configured Agent paired with the Undici fetch ABI that created it. */
  async function requestFetch(
    input: string,
    init: RequestInit & { dispatcher?: Dispatcher },
  ): Promise<Response> {
    if (!dispatcher) return globalThis.fetch(input, init);
    return (await undiciFetch(
      input,
      init as Parameters<typeof undiciFetch>[1],
    )) as unknown as Response;
  }

  /**
   * Route a session-manager request through the same paired Undici
   * fetch/dispatcher used for the final adapter request, so the
   * configured headersTimeout applies to the entire write flow
   * (CSRF handshake included), not just the last hop.
   */
  async function sessionFetch(
    input: string | URL,
    init?: RequestInit,
  ): Promise<Response> {
    return requestFetch(input.toString(), withDispatcher(init ?? {}));
  }

  /**
   * Resolve `options.url` against the configured `baseUrl` and reject
   * absolute URLs that would send credentials to a different origin.
   */
  function resolveAdtUrl(requestUrl: string): URL {
    const resolved = new URL(requestUrl, baseUrl);
    const baseOrigin = new URL(baseUrl).origin;
    if (resolved.origin !== baseOrigin) {
      throw new RangeError(
        `Refusing to fetch ${resolved.origin} — ADT requests must target the configured base origin ${baseOrigin}`,
      );
    }
    return resolved;
  }

  /** Add query parameters, SAP client and language to the request URL. */
  function appendQueryParams(url: URL, options: HttpRequestOptions): void {
    if (options.query) {
      Object.entries(options.query).forEach(([key, value]) => {
        const values = Array.isArray(value) ? value : [value];
        values.forEach((entry) => {
          if (entry !== undefined) {
            url.searchParams.append(key, String(entry));
          }
        });
      });
    }

    // Add SAP client and language if provided
    if (client) {
      url.searchParams.append('sap-client', client);
    }
    if (language) {
      url.searchParams.append('sap-language', language);
    }
  }

  function snapshotQuery(
    query: HttpRequestOptions['query'],
  ): HttpRequestOptions['query'] {
    if (!query) return query;
    return Object.fromEntries(
      Object.entries(query).map(([key, value]) => [
        key,
        Array.isArray(value) ? [...value] : value,
      ]),
    );
  }

  function materializeRequestOptions(options: HttpRequestOptions): {
    url: URL;
    method: string;
    hookOptions: HttpRequestOptions;
  } {
    const url = resolveAdtUrl(options.url);
    appendQueryParams(url, options);
    const method = options.method;
    return {
      url,
      method,
      hookOptions: {
        ...options,
        method,
        url: url.toString(),
        query: snapshotQuery(options.query),
        headers: options.headers ? { ...options.headers } : undefined,
      },
    };
  }

  /** Body schema when it is Serializable (has a build method from adt-schemas). */
  function bodySchemaOf(
    options: HttpRequestOptions,
  ): { build: (data: unknown) => string } | undefined {
    if (options.bodySchema && typeof options.bodySchema === 'object') {
      if (
        'build' in options.bodySchema &&
        typeof options.bodySchema.build === 'function'
      ) {
        return options.bodySchema as { build: (data: unknown) => string };
      }
    }
    return undefined;
  }

  /**
   * Extract response schema from responses object (passed by speci).
   * Schemas from adt-schemas have parse() method (Serializable interface).
   */
  function responseSchemaOf(
    options: HttpRequestOptions,
  ): { parse: (xml: string) => unknown } | undefined {
    if (!options.responses) return undefined;
    const schema200 = options.responses[200];
    logger?.debug('Schema detection:', {
      hasSchema: !!schema200,
      type: typeof schema200,
      keys:
        schema200 && typeof schema200 === 'object'
          ? Object.keys(schema200)
          : [],
    });
    if (
      schema200 &&
      typeof schema200 === 'object' &&
      'parse' in schema200 &&
      typeof schema200.parse === 'function'
    ) {
      return schema200 as { parse: (xml: string) => unknown };
    }
    return undefined;
  }

  /** Debug-log the request shape before body serialization. */
  function logPreBodyDebug(
    options: HttpRequestOptions,
    bodySerializableSchema: { build: (data: unknown) => string } | undefined,
  ): void {
    logger?.debug('Request URL: ' + options.url);
    logger?.debug('Request method: ' + options.method);
    logger?.debug(
      'options.body: ' +
        (options.body
          ? JSON.stringify(options.body).substring(0, 500)
          : 'UNDEFINED'),
    );
    logger?.debug(
      'options.bodySchema: ' + (options.bodySchema ? 'present' : 'undefined'),
    );
    logger?.debug(
      'bodySerializableSchema: ' +
        (bodySerializableSchema ? 'present' : 'undefined'),
    );
  }

  /** Build the request body using the schema if available. */
  function buildRequestBody(
    body: unknown,
    bodySerializableSchema: { build: (data: unknown) => string } | undefined,
  ): string | undefined {
    logger?.debug('Body type: ' + typeof body);
    logger?.debug(
      'Body value: ' +
        (body ? JSON.stringify(body).substring(0, 500) : 'UNDEFINED/NULL'),
    );
    if (body === undefined || body === null) return undefined;

    if (typeof body === 'string') {
      logger?.debug('Body: using raw string');
      logger?.debug('Body content (first 200 chars):', body.substring(0, 200));
      return body;
    }

    if (bodySerializableSchema) {
      // Use Serializable schema's build method (from adt-schemas)
      try {
        logger?.debug(
          'Calling bodySerializableSchema.build with body: ' +
            JSON.stringify(body).substring(0, 300),
        );
        const requestBody = bodySerializableSchema.build(body);
        logger?.debug('Body: serialized using Serializable.build()');
        logger?.debug('Body output type: ' + typeof requestBody);
        logger?.debug('Body output length: ' + requestBody?.length);
        logger?.debug(
          'Body content (first 500 chars): ' + requestBody?.substring(0, 500),
        );
        return requestBody;
      } catch (buildError) {
        logger?.error(
          'Schema build() threw error: ' +
            (buildError instanceof Error
              ? buildError.message
              : String(buildError)),
        );
        logger?.error(
          'Stack: ' + (buildError instanceof Error ? buildError.stack : 'N/A'),
        );
        throw buildError;
      }
    }

    logger?.debug('Body: serialized as JSON');
    return JSON.stringify(body);
  }

  /** Build and throw the structured ADT error for a failed response. */
  async function throwResponseError(
    response: Response,
    url: URL,
    options: HttpRequestOptions,
    headers: Record<string, string>,
  ): Promise<never> {
    const errorBody = await response.text();

    // Create structured ADT error with parsed exception details
    const adtError = createAdtError(
      response.status,
      response.statusText,
      url.toString(),
      options.method,
      errorBody,
    );

    // For 412 Precondition Failed, include ETag diagnostic info in error
    if (response.status === 412) {
      const sentETag = headers['If-Match'] ?? '(none)';
      const diag = `[If-Match: ${sentETag}, URL: ${url.pathname}]`;
      logger?.error(
        `ETag mismatch: ${options.method} ${url.pathname} sent If-Match: ${sentETag}`,
      );
      // Append diagnostic to the error message so it surfaces in error handlers
      Object.defineProperty(adtError, 'message', {
        value: `${adtError.message} ${diag}`,
        writable: true,
        configurable: true,
      });
    }

    logger?.error(
      `Request failed - ${adtError.message} (${options.method} ${url.toString()})`,
    );
    if (adtError.exception) {
      logger?.error(
        `ADT Exception: namespace=${adtError.exception.namespace}, type=${adtError.exception.type}`,
      );
    }
    if (errorBody && !adtError.exception) {
      // Log raw body only if we couldn't parse it as ADT exception
      logger?.error(`Response body: ${errorBody}`);
    }

    // On 403, only clear session if it looks like an auth/CSRF issue.
    // Lock conflicts ("currently editing") are NOT session problems —
    // clearing the session would destroy the security session context
    // and break all subsequent lock/unlock operations.
    if (response.status === 403) {
      const isLockConflict =
        adtError.exception?.type === 'ExceptionResourceNoAccess' &&
        (adtError.message.includes('currently editing') ||
          adtError.message.includes('is being edited'));
      if (!isLockConflict) {
        sessionManager.clear();
        logger?.warn('Session cleared due to 403 Forbidden response');
      } else {
        logger?.warn(
          'Lock conflict (403) — session preserved (object locked by another session)',
        );
      }
    }
    throw adtError;
  }

  /**
   * Handle a SAML redirect (expired session cookie): clear the session,
   * optionally re-authenticate and retry through `retry`.
   */
  async function handleSamlRedirect<TResponse>(
    retry: () => Promise<TResponse>,
  ): Promise<TResponse> {
    sessionManager.clear();
    logger?.warn('SAML redirect detected - session expired');

    // If callback provided, try to re-authenticate and retry the request
    if (onSessionExpired) {
      logger?.info('Attempting automatic re-authentication...');
      try {
        const newCookie = await onSessionExpired();
        sessionManager.injectCookie(newCookie);
        logger?.info('Re-authentication successful, retrying request...');
        // Retry the request with new cookie
        return await retry();
      } catch (refreshError) {
        logger?.error('Re-authentication failed');
        throw new Error('Session expired - re-authentication failed', {
          cause: refreshError,
        });
      }
    }

    throw new Error('Session expired - SAML re-authentication required');
  }

  /** Run response plugins in sequence; each may replace the parsed data. */
  async function applyPlugins(
    data: unknown,
    rawText: string,
    url: URL,
    options: HttpRequestOptions,
    contentType: string,
  ): Promise<unknown> {
    if (plugins.length === 0) return data;

    let current = data;
    const context: ResponseContext = {
      rawText,
      parsedData: current,
      url: url.toString(),
      method: options.method,
      contentType,
    };

    // Run plugins in sequence
    for (const plugin of plugins) {
      const result = await plugin.process(context);
      // Plugin can modify the data
      if (result !== undefined) {
        current = result;
        context.parsedData = result;
      }
    }
    return current;
  }

  // Determine auth method
  const isSamlAuth = !!cookieHeader;

  // Build Authorization header:
  // 1. Explicit authorizationHeader (e.g., "Bearer <token>" for OAuth)
  // 2. Basic Auth header (username/password) when not using SAML
  const basicCredentials = `${username}:${password}`;
  const authHeader =
    authorizationHeader ??
    (isSamlAuth
      ? undefined
      : `Basic ${Buffer.from(basicCredentials).toString('base64')}`);

  // Create session manager for stateful sessions
  const sessionManager = new SessionManager(logger, sessionFetch);

  // Inject SAML cookie if provided
  if (cookieHeader) {
    sessionManager.injectCookie(cookieHeader);
  }

  return {
    async request<TResponse = unknown>(
      options: HttpRequestOptions,
    ): Promise<TResponse> {
      const { url, method, hookOptions } = materializeRequestOptions(options);
      await applyAdtBeforeRequestHooks(hookOptions);
      const executionSignal = activeAdtAbortSignal();
      executionSignal?.throwIfAborted();
      logger?.debug('=== ADAPTER REQUEST START ===');
      logger?.debug('options.url:', options.url);
      logger?.debug('options.method:', method);
      logger?.debug('options.body:', options.body ? 'present' : 'undefined');
      logger?.debug(
        'options.bodySchema:',
        options.bodySchema ? 'present' : 'undefined',
      );

      // For write operations, ensure CSRF token is initialized
      // Uses the 3-step Eclipse ADT security session flow:
      // create session → fetch CSRF → delete session
      const needsCsrf = ['POST', 'PUT', 'DELETE', 'PATCH'].includes(
        method.toUpperCase(),
      );
      if (needsCsrf && !sessionManager.hasCsrfToken()) {
        logger?.debug(
          'Adapter: Initializing CSRF token before write operation',
        );
        await sessionManager.initializeCsrf(baseUrl, {
          authHeader, // undefined for cookie auth — SessionManager uses stored cookies
          client,
          language,
          signal: executionSignal,
        });
      }

      // Prepare headers (pass URL for ETag lookup on PUT/PATCH)
      const headers: Record<string, string> = {
        'X-sap-adt-sessiontype': sessionManager.getSessionTypeHeader(),
        ...sessionManager.getRequestHeaders(method, url.pathname),
        ...options.headers,
      };

      // Add Authorization header only for Basic Auth
      if (authHeader) {
        headers.Authorization = authHeader;
      }
      logger?.debug(
        `Adapter auth: mode=${isSamlAuth ? 'cookie' : 'basic'}, ` +
          `authorizationHeader=${authorizationHeader ? 'present' : 'none'}, ` +
          `basicCredentials=${basicCredentials ? 'present' : 'none'}, ` +
          `authHeader=${authHeader ? 'set' : 'unset'}, ` +
          `cookieHeader=${cookieHeader ? 'present' : 'none'}`,
      );

      // Get schemas from speci's standard fields
      const bodySerializableSchema = bodySchemaOf(options);
      const serializableSchema = responseSchemaOf(options);

      // Build request body using schema if available
      logPreBodyDebug(options, bodySerializableSchema);
      const requestBody = buildRequestBody(
        options.body,
        bodySerializableSchema,
      );

      // Make request
      logger?.debug(`HTTP ${method} ${url.toString()}`);
      {
        const headerNames = Object.keys(headers).sort((a, b) =>
          a.localeCompare(b),
        );
        logger?.debug(
          'Request headers (names only): ' + JSON.stringify(headerNames),
        );
      }
      const response = await requestFetch(
        url.toString(),
        withDispatcher({
          method,
          headers,
          body: requestBody,
          signal: executionSignal,
        }),
      );

      // Process response for session management (cookies, CSRF, ETags)
      sessionManager.processResponse(response, url.pathname);
      logger?.debug(`Response: ${response.status} ${response.statusText}`);
      logger?.debug(
        'Response headers: ' +
          JSON.stringify(
            Object.fromEntries(response.headers.entries()),
            null,
            2,
          ),
      );

      // Check for HTTP errors
      if (!response.ok) {
        await throwResponseError(response, url, options, headers);
      }

      // Parse response
      const contentType = response.headers.get('content-type') || '';
      const rawText = await response.text();

      // Detect SAML redirect (server returns 200 OK with HTML containing SAMLRequest form)
      // This happens when the session cookie has expired
      if (
        contentType.includes('text/html') &&
        rawText.includes('SAMLRequest')
      ) {
        return handleSamlRedirect(() => this.request<TResponse>(options));
      }

      const data = parseResponseBody(contentType, rawText, serializableSchema);

      // Apply plugins if any
      return (await applyPlugins(
        data,
        rawText,
        url,
        options,
        contentType,
      )) as TResponse;
    },

    clearETag(url?: string) {
      sessionManager.clearETag(url);
    },

    async readTextBounded(
      options: BoundedTextRequestOptions,
      maxBytes: number,
    ): Promise<string> {
      if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
        throw new RangeError('maxBytes must be a non-negative safe integer.');
      }

      const url = resolveAdtUrl(options.url);
      if (client) url.searchParams.append('sap-client', client);
      if (language) url.searchParams.append('sap-language', language);

      const headers: Record<string, string> = {
        'X-sap-adt-sessiontype': sessionManager.getSessionTypeHeader(),
        ...sessionManager.getRequestHeaders('GET', url.pathname),
        ...options.headers,
      };
      if (authHeader) headers.Authorization = authHeader;

      const { abortController, dispose } = executionAbortController();
      try {
        const response = await requestFetch(
          url.toString(), // nosemgrep — origin validated by resolveAdtUrl above
          withDispatcher({
            method: 'GET',
            headers,
            signal: abortController.signal,
          }),
        );
        sessionManager.processResponse(response, url.pathname);

        const text = await readResponseTextBounded(
          response,
          maxBytes,
          abortController,
        );

        if (!response.ok) {
          throw createAdtError(
            response.status,
            response.statusText,
            url.toString(),
            'GET',
            text,
          );
        }

        return text;
      } finally {
        dispose();
      }
    },
  };
}
export type { HttpAdapter } from '@abapify/adt-contracts';
