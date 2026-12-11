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
import type { SapRequestSemaphore } from './utils/semaphore';
import {
  DEFAULT_RETRY_AFTER_MAX_DELAY_MS,
  parseRetryAfter,
} from './retry-after';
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
  /**
   * Optional shared FIFO semaphore bounding SAP-bound logical adapter
   * operations. When omitted, this adapter introduces no queueing behavior.
   */
  sapRequestSemaphore?: SapRequestSemaphore;
  /**
   * Advanced tuning for the conservative automatic typed-read retry. The
   * retry count is fixed at one; these hooks only tune fallback delay and
   * allow deterministic sleep injection in tests/embedded runtimes.
   */
  transientReadRetry?: TransientReadRetryOptions;
}

/** Options for an authenticated GET that returns plain text. */
export interface BoundedTextRequestOptions {
  url: string;
  headers?: Record<string, string>;
  /**
   * Bounded transient-retry tuning. Retries are opt-in: when omitted, the
   * read runs exactly one attempt and never retries. Callers that want
   * bounded transient retries pass `maxAttempts` explicitly (250ms/750ms
   * backoff by default); tests inject `sleep` to stay deterministic.
   */
  retry?: BoundedTextRetryOptions;
}

/** Tunables for the automatic typed-read transient retry. */
export interface TransientReadRetryOptions {
  /** Fallback delay before the single retry in milliseconds (default: 250). */
  delayMs?: number;
  /** Sleep override for deterministic tests; must reject when aborted. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

/** Tunables for the bounded-read transient retry loop. */
export interface BoundedTextRetryOptions {
  /**
   * Total attempts including the initial request (default: 1). A value of 1
   * means no retries; transient retries only happen when the caller opts in
   * with a value greater than 1.
   */
  maxAttempts?: number;
  /** Delay before the first retry in milliseconds (default: 250). */
  delayMs?: number;
  /** Sleep override for deterministic tests; must reject when aborted. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

/** How one bounded GET attempt settles: final text, or a retry delay. */
type BoundedGetAttemptOutcome =
  { kind: 'done'; text: string } | { kind: 'retry'; delayMs: number };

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

/** HTTP statuses of an idempotent read-only GET worth one bounded retry. */
const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

/** Transport-level failure codes worth one bounded retry. */
const RETRYABLE_NETWORK_CODES = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'ECONNREFUSED',
  'EAI_AGAIN',
  'UND_ERR_SOCKET',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_CONNECT_TIMEOUT',
]);

/** Default total attempts (1): transient retries are strictly opt-in. */
const DEFAULT_RETRY_MAX_ATTEMPTS = 1;
const DEFAULT_RETRY_DELAY_MS = 250;
/** Upper bound for both exponential backoff and honored Retry-After. */
const RETRY_DELAY_CAP_MS = DEFAULT_RETRY_AFTER_MAX_DELAY_MS;
/** Error responses keep at most this much body for diagnostics. */
const ERROR_BODY_SNIPPET_BYTES = 64 * 1024;

/** True only when explicit transport metadata asserts a retry-safe read. */
function hasRetryTransientMetadata(options: HttpRequestOptions): boolean {
  const metadata = options.metadata;
  return (
    typeof metadata === 'object' &&
    metadata !== null &&
    (metadata as { retryTransient?: unknown }).retryTransient === true
  );
}

/** Whether caller-supplied headers participate in CSRF/security-session flow. */
function hasSecuritySessionHeaders(
  headers: Record<string, string> | undefined,
): boolean {
  if (!headers) return false;
  return Object.keys(headers).some((name) => {
    const lower = name.toLowerCase();
    return lower === 'x-csrf-token' || lower === 'x-sap-security-session';
  });
}

/** Whether the effective URL contains SAP's action-style mutation escape hatch. */
function hasActionQuery(url: URL): boolean {
  return Array.from(url.searchParams.keys()).some(
    (name) => name.toLowerCase() === '_action',
  );
}

/** ADT session bootstrap/use endpoints are never automatic retry candidates. */
function isAdtSessionsPath(url: URL): boolean {
  const normalized = url.pathname.replace(/\/+$/, '').toLowerCase();
  return (
    normalized === '/sap/bc/adt/core/http/sessions' ||
    normalized.startsWith('/sap/bc/adt/core/http/sessions/')
  );
}

function decodeGctsPathSegment(segment: string): string {
  try {
    return decodeURIComponent(segment).toLowerCase();
  } catch {
    return segment.toLowerCase();
  }
}

/** gCTS mutation operations that SAP exposes through non-standard GET URLs. */
function isGctsMutationGetPath(url: URL): boolean {
  const normalized = url.pathname.replace(/\/+$/, '').toLowerCase();
  const prefix = '/sap/bc/cts_abapvcs/repository/';
  if (!normalized.startsWith(prefix)) return false;
  const segments = normalized
    .slice(prefix.length)
    .split('/')
    .filter(Boolean)
    .map(decodeGctsPathSegment);
  if (segments.length < 2) return false;
  const action = segments.at(-1);
  return (
    action === 'pullbycommit' ||
    action === 'push' ||
    (action === 'switch' && segments.includes('branches'))
  );
}

/**
 * Conservative automatic-retry boundary. Metadata alone is never sufficient:
 * the HTTP method and request shape must also be inherently replayable.
 */
function isAutomaticTransientReadCandidate(
  options: HttpRequestOptions,
  url: URL,
): boolean {
  const upperMethod = options.method.toUpperCase();
  return (
    (upperMethod === 'GET' || upperMethod === 'HEAD') &&
    hasRetryTransientMetadata(options) &&
    options.body == null &&
    options.bodySchema === undefined &&
    !hasSecuritySessionHeaders(options.headers) &&
    !hasActionQuery(url) &&
    !isAdtSessionsPath(url) &&
    !isGctsMutationGetPath(url)
  );
}

/** Best-effort release of an intermediate retry response without logging it. */
async function discardIntermediateResponseBody(
  response: Response,
): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // The retry decision depends only on status/headers, never on this body.
  }
}

const SENSITIVE_RESPONSE_HEADERS = new Set([
  'set-cookie',
  'x-csrf-token',
  'authorization',
  'proxy-authorization',
]);

/** URL form safe for diagnostics: userinfo never appears in logs/errors. */
function diagnosticUrl(url: URL): string {
  if (!url.username && !url.password) return url.toString();
  const redacted = new URL(url.toString());
  redacted.username = '';
  redacted.password = '';
  return redacted.toString();
}

/** Redact userinfo from an already-materialized absolute URL for logging. */
function diagnosticUrlString(url: string): string {
  return diagnosticUrl(new URL(url));
}

/** Response headers safe for debug logs: values of credentials stay hidden. */
function responseHeadersForLog(response: Response): Record<string, string> {
  return Object.fromEntries(
    Array.from(response.headers.entries(), ([name, value]) => [
      name,
      SENSITIVE_RESPONSE_HEADERS.has(name.toLowerCase()) ? '[redacted]' : value,
    ]),
  );
}

/**
 * An attempt-scoped abort controller linked to the caller's execution signal.
 * A fresh controller per attempt keeps one aborted attempt from poisoning the
 * next retry, while execution cancellation still reaches every attempt.
 */
function linkedAbortController(executionSignal: AbortSignal | undefined): {
  abortController: AbortController;
  dispose: () => void;
} {
  const abortController = new AbortController();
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

/**
 * An always-`AbortError`-shaped error for an aborted execution signal: a
 * custom deadline reason keeps its message (and travels as `cause`) so
 * message-based handling still matches while `name` is reliably
 * `AbortError` across arbitrary deadline reasons.
 */
function executionAbortError(signal: AbortSignal): Error {
  const reason = signal.reason;
  if (reason instanceof Error && reason.name === 'AbortError') return reason;
  const message =
    reason instanceof Error ? reason.message : 'This operation was aborted.';
  const error = new Error(message, { cause: reason });
  error.name = 'AbortError';
  return error;
}

/** Reject as soon as `signal` aborts; otherwise resolve after `ms`. */
function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  if (!signal) return new Promise((resolve) => setTimeout(resolve, ms));
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(executionAbortError(signal));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(executionAbortError(signal));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/** Resolve, validate, and default the bounded-read retry tunables. */
function resolveBoundedRetryOptions(
  retry: BoundedTextRetryOptions | undefined,
): {
  maxAttempts: number;
  delayMs: number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
} {
  const maxAttempts = retry?.maxAttempts ?? DEFAULT_RETRY_MAX_ATTEMPTS;
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1) {
    throw new RangeError('retry.maxAttempts must be a positive safe integer.');
  }
  const delayMs = retry?.delayMs ?? DEFAULT_RETRY_DELAY_MS;
  if (!Number.isInteger(delayMs) || delayMs < 0) {
    throw new RangeError('retry.delayMs must be a non-negative integer.');
  }
  return { maxAttempts, delayMs, sleep: retry?.sleep ?? abortableDelay };
}

/** The `code` of an error or of its undici-style `cause` chain head. */
function networkErrorCodeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const record = error as { code?: unknown; cause?: unknown };
  // Empty-string codes are treated as absent so a real code on the cause
  // chain head is never shadowed.
  if (typeof record.code === 'string' && record.code.length > 0) {
    return record.code;
  }
  if (typeof record.cause === 'object' && record.cause !== null) {
    const causeCode = (record.cause as { code?: unknown }).code;
    if (typeof causeCode === 'string' && causeCode.length > 0) {
      return causeCode;
    }
  }
  return undefined;
}

/**
 * Whether one thrown transport failure is a bounded-retry candidate: only
 * well-known transient socket/timeout codes (on the error or its `cause`),
 * or undici's bare `TypeError: fetch failed` marker. Everything else —
 * including an error carrying a non-retryable code — fails on that attempt.
 */
function isTransientNetworkError(error: unknown): boolean {
  if (!(error instanceof Error) || error.name === 'AbortError') return false;
  const code = networkErrorCodeOf(error);
  if (code !== undefined) return RETRYABLE_NETWORK_CODES.has(code);
  return error instanceof TypeError && /fetch failed/i.test(error.message);
}

/** Whether a response carries an honorably retryable Retry-After hint. */
function honorsRetryAfterHeader(response: Response): boolean {
  return response.status === 429 || response.status === 503;
}

/** Inputs needed to derive one bounded retry delay from a response. */
interface ResponseRetryDelayInput {
  response: Response;
  fallbackMs: number;
}

/**
 * Resolve the delay after a retryable HTTP response. Only 429 and 503 use
 * server Retry-After guidance; malformed or absent values keep the local
 * bounded fallback, with provenance preserved in the parser result.
 */
function retryDelayAfterResponse(input: ResponseRetryDelayInput): {
  delayMs: number;
  source: 'header' | 'fallback';
} {
  if (!honorsRetryAfterHeader(input.response)) {
    return {
      delayMs: Math.min(input.fallbackMs, RETRY_DELAY_CAP_MS),
      source: 'fallback',
    };
  }
  return parseRetryAfter(input.response.headers.get('retry-after'), {
    fallbackMs: input.fallbackMs,
    maxDelayMs: RETRY_DELAY_CAP_MS,
  });
}

/** Inputs for one automatic transient-read retry admission decision. */
interface AutomaticTransientRetryAssessment {
  response: Response;
  eligible: boolean;
  retryState: TransientReadRetryState;
}

/** Whether this response may consume the logical request's one retry budget. */
function shouldScheduleAutomaticTransientRetry(
  assessment: AutomaticTransientRetryAssessment,
): boolean {
  if (!assessment.eligible || assessment.retryState.used) return false;
  return honorsRetryAfterHeader(assessment.response);
}

/** Bounded exponential backoff for the retry at `retryIndex` (0-based). */
function backoffDelayMs(delayMs: number, retryIndex: number): number {
  return Math.min(delayMs * 3 ** retryIndex, RETRY_DELAY_CAP_MS);
}

/**
 * Read at most `limit` bytes of an HTTP error body, truncating cleanly. HTTP
 * failures must surface as AdtError diagnostics — never as
 * AdtResponseTooLargeError, which is reserved for oversized successful
 * source bodies.
 */
async function readErrorBodySnippet(
  response: Response,
  limit: number,
): Promise<string> {
  const declaredBytes = contentLengthExceedsLimit(
    response.headers.get('content-length'),
    limit,
  );
  if (declaredBytes !== undefined) {
    try {
      await response.body?.cancel();
    } catch {
      // The stream may already be consumed; cancellation is best-effort.
    }
    return '';
  }
  if (!response.body) return '';

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  try {
    while (received < limit) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const remaining = limit - received;
      const take =
        value.byteLength <= remaining ? value : value.subarray(0, remaining);
      chunks.push(take);
      received += take.byteLength;
      if (take.byteLength < value.byteLength) break;
    }
  } finally {
    // Truncated or complete, release the body without aborting the attempt:
    // a retryable status must keep its next attempt usable.
    try {
      await reader.cancel();
    } catch {
      // Stream already closed or errored; nothing further to release.
    }
    reader.releaseLock();
  }

  const combined = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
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

/** Raw response material retained after the bounded SAP network phase. */
interface SapNetworkResponse {
  contentType: string;
  rawText: string;
}

/** One logical SAP network execution with its already-materialized inputs. */
interface TransientReadRetryState {
  /** Whether the single automatic transient retry budget has been consumed. */
  used: boolean;
  /** Whether the next loop iteration must first wait for a scheduled retry. */
  pending: boolean;
  /** Scheduled delay for the pending retry in milliseconds. */
  delayMs: number;
}

interface SapNetworkExecution {
  options: HttpRequestOptions;
  url: URL;
  method: string;
  requestBody: () => string | undefined;
  executionSignal: AbortSignal | undefined;
  /**
   * Retry budget shared across SAML re-authentication recursion inside one
   * logical request. Recursion must not reset the bounded retry contract.
   */
  transientReadRetryState?: TransientReadRetryState;
}

interface SapOperationRunner {
  run<T>(operation: () => Promise<T>, signal?: AbortSignal): Promise<T>;
}

const directSapOperationRunner: SapOperationRunner = {
  async run<T>(operation: () => Promise<T>): Promise<T> {
    return operation();
  },
};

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
    sapRequestSemaphore,
    transientReadRetry,
  } = config;

  const transientReadRetryDelayMs =
    transientReadRetry?.delayMs ?? DEFAULT_RETRY_DELAY_MS;
  if (
    !Number.isInteger(transientReadRetryDelayMs) ||
    transientReadRetryDelayMs < 0
  ) {
    throw new RangeError(
      'transientReadRetry.delayMs must be a non-negative integer.',
    );
  }
  const transientReadRetrySleep = transientReadRetry?.sleep ?? abortableDelay;

  const sapOperationRunner: SapOperationRunner =
    sapRequestSemaphore ?? directSapOperationRunner;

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
    logger?.debug('Request URL: ' + diagnosticUrlString(options.url));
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

  /** Materialize the local schema/log/body portion of one request. */
  function materializeRequestBody(
    options: HttpRequestOptions,
  ): string | undefined {
    const bodySerializableSchema = bodySchemaOf(options);
    logPreBodyDebug(options, bodySerializableSchema);
    return buildRequestBody(options.body, bodySerializableSchema);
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
      diagnosticUrl(url),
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
      `Request failed - ${adtError.message} (${options.method} ${diagnosticUrl(url)})`,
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
  async function handleSamlRedirect(
    retry: () => Promise<SapNetworkResponse>,
  ): Promise<SapNetworkResponse> {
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
  const sessionManager = new SessionManager(logger, sessionFetch, {
    inlineFailureCleanup: sapRequestSemaphore !== undefined,
  });

  // Inject SAML cookie if provided
  if (cookieHeader) {
    sessionManager.injectCookie(cookieHeader);
  }

  /**
   * Run one bounded GET attempt. Resolves with the decoded text when the
   * response is OK, or with the delay to wait before the next attempt when
   * the failure is retryable; throws when the attempt settles (final HTTP
   * error, cancellation, or a non-retryable transport failure).
   */
  async function attemptBoundedGet(
    options: BoundedTextRequestOptions,
    url: URL,
    executionSignal: AbortSignal | undefined,
    maxBytes: number,
    attempt: number,
    maxAttempts: number,
    delayMs: number,
  ): Promise<BoundedGetAttemptOutcome> {
    // Rebuild headers per attempt so session state updated by a previous
    // attempt's response processing (e.g. rotated cookies) is picked up.
    const headers: Record<string, string> = {
      'X-sap-adt-sessiontype': sessionManager.getSessionTypeHeader(),
      ...sessionManager.getRequestHeaders('GET', url.pathname),
      ...options.headers,
    };
    if (authHeader) headers.Authorization = authHeader;

    const { abortController, dispose } = linkedAbortController(executionSignal);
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

      if (!response.ok) {
        // Error bodies are best-effort diagnostics: a body read failure
        // must not bypass the received status's retry policy (a terminal
        // 404 stays terminal even when its body read fails).
        let snippet = '';
        try {
          snippet = await readErrorBodySnippet(
            response,
            Math.min(maxBytes, ERROR_BODY_SNIPPET_BYTES),
          );
        } catch {
          snippet = '';
        }
        // An abort that lands before the HTTP error is thrown wins:
        // cancellation must surface as cancellation, never as an SAP
        // HTTP failure.
        if (executionSignal?.aborted) {
          throw executionAbortError(executionSignal);
        }
        if (
          attempt >= maxAttempts ||
          !RETRYABLE_HTTP_STATUSES.has(response.status)
        ) {
          throw createAdtError(
            response.status,
            response.statusText,
            diagnosticUrl(url),
            'GET',
            snippet,
          );
        }
        return {
          kind: 'retry',
          delayMs: retryDelayAfterResponse({
            response,
            fallbackMs: backoffDelayMs(delayMs, attempt - 1),
          }).delayMs,
        };
      }

      return {
        kind: 'done',
        text: await readResponseTextBounded(
          response,
          maxBytes,
          abortController,
        ),
      };
    } catch (error) {
      // Cancellation always surfaces as cancellation.
      if (executionSignal?.aborted) {
        throw executionAbortError(executionSignal);
      }
      if (
        attempt >= maxAttempts ||
        abortController.signal.aborted ||
        !isTransientNetworkError(error)
      ) {
        throw error;
      }
      return { kind: 'retry', delayMs: backoffDelayMs(delayMs, attempt - 1) };
    } finally {
      dispose();
    }
  }

  function logNetworkRequestStart(
    options: HttpRequestOptions,
    method: string,
  ): void {
    logger?.debug('=== ADAPTER REQUEST START ===');
    logger?.debug('options.url:', diagnosticUrlString(options.url));
    logger?.debug('options.method:', method);
    logger?.debug('options.body:', options.body ? 'present' : 'undefined');
    logger?.debug(
      'options.bodySchema:',
      options.bodySchema ? 'present' : 'undefined',
    );
  }

  /** Initialize the security-session CSRF handshake for one write attempt. */
  async function initializeCsrfForWrite(
    method: string,
    executionSignal: AbortSignal | undefined,
  ): Promise<void> {
    const needsCsrf = ['POST', 'PUT', 'DELETE', 'PATCH'].includes(
      method.toUpperCase(),
    );
    if (needsCsrf && !sessionManager.hasCsrfToken()) {
      logger?.debug('Adapter: Initializing CSRF token before write operation');
      await sessionManager.initializeCsrf(baseUrl, {
        authHeader, // undefined for cookie auth — SessionManager uses stored cookies
        client,
        language,
        signal: executionSignal,
      });
    }
  }

  /** Build headers per network attempt, including ETag/session state. */
  function buildNetworkHeaders(
    method: string,
    url: URL,
    options: HttpRequestOptions,
  ): Record<string, string> {
    const headers: Record<string, string> = {
      'X-sap-adt-sessiontype': sessionManager.getSessionTypeHeader(),
      ...sessionManager.getRequestHeaders(method, url.pathname),
      ...options.headers,
    };
    if (authHeader) headers.Authorization = authHeader;
    return headers;
  }

  function logNetworkRequest(
    method: string,
    url: URL,
    headers: Record<string, string>,
  ): void {
    logger?.debug(
      `Adapter auth: mode=${isSamlAuth ? 'cookie' : 'basic'}, ` +
        `authorizationHeader=${authorizationHeader ? 'present' : 'none'}, ` +
        `basicCredentials=${basicCredentials ? 'present' : 'none'}, ` +
        `authHeader=${authHeader ? 'set' : 'unset'}, ` +
        `cookieHeader=${cookieHeader ? 'present' : 'none'}`,
    );
    logger?.debug(`HTTP ${method} ${diagnosticUrl(url)}`);
    const headerNames = Object.keys(headers).sort((a, b) => a.localeCompare(b));
    logger?.debug(
      'Request headers (names only): ' + JSON.stringify(headerNames),
    );
  }

  /** Dispatch one network attempt and retain SAP session/ETag response state. */
  async function dispatchNetworkRequest(
    execution: SapNetworkExecution,
    headers: Record<string, string>,
  ): Promise<Response> {
    const { url, method, executionSignal } = execution;
    const response = await requestFetch(
      url.toString(),
      withDispatcher({
        method,
        headers,
        body: execution.requestBody(),
        signal: executionSignal,
      }),
    );

    sessionManager.processResponse(response, url.pathname);
    logger?.debug(`Response: ${response.status} ${response.statusText}`);
    logger?.debug(
      'Response headers: ' +
        JSON.stringify(responseHeadersForLog(response), null, 2),
    );
    return response;
  }

  /**
   * Execute the SAP-bound network phase of one logical request. SAML retry
   * recursively re-enters this inner function only; it must never re-enter the
   * public wrapper because the semaphore slot is already held by the outer
   * network phase.
   */
  async function executeRequestNetwork({
    options,
    url,
    method,
    requestBody,
    executionSignal,
    transientReadRetryState,
  }: SapNetworkExecution): Promise<SapNetworkResponse> {
    logNetworkRequestStart(options, method);

    // The write handshake is deliberately inside the outer logical operation's
    // slot; SessionManager itself does not acquire the semaphore independently.
    await initializeCsrfForWrite(method, executionSignal);

    const mayRetryTransientRead = isAutomaticTransientReadCandidate(
      options,
      url,
    );
    const retryState = transientReadRetryState ?? {
      used: false,
      pending: false,
      delayMs: 0,
    };

    while (true) {
      if (executionSignal?.aborted) {
        throw executionAbortError(executionSignal);
      }
      if (retryState.pending) {
        retryState.pending = false;
        // The delay is part of this logical network operation. Cancellation
        // must reject the sleep rather than race a second SAP attempt.
        await transientReadRetrySleep(retryState.delayMs, executionSignal);
        // Hooks are per-network-attempt guards, so the retry cannot bypass
        // them even though the public adapter wrapper is not re-entered.
        await applyAdtBeforeRequestHooks(options);
        if (executionSignal?.aborted) {
          throw executionAbortError(executionSignal);
        }
      }

      const headers = buildNetworkHeaders(method, url, options);
      logNetworkRequest(method, url, headers);
      const response = await dispatchNetworkRequest(
        { options, url, method, requestBody, executionSignal },
        headers,
      );

      // HTTP error body consumption remains inside the network slot. An
      // eligible 429/503 is the one narrow automatic retry path; all other
      // statuses keep the existing terminal error behavior.
      if (!response.ok) {
        if (
          shouldScheduleAutomaticTransientRetry({
            response,
            eligible: mayRetryTransientRead,
            retryState,
          })
        ) {
          retryState.used = true;
          retryState.pending = true;
          const retryDelay = retryDelayAfterResponse({
            response,
            fallbackMs: transientReadRetryDelayMs,
          });
          retryState.delayMs = retryDelay.delayMs;
          logger?.debug('Transient typed read retry scheduled', {
            status: response.status,
            delayMs: retryDelay.delayMs,
            retryAfterSource: retryDelay.source,
          });
          await discardIntermediateResponseBody(response);
          continue;
        }
        await throwResponseError(response, url, options, headers);
      }

      const contentType = response.headers.get('content-type') || '';
      const rawText = await response.text();

      // Detect SAML redirect (server returns 200 OK with HTML containing
      // SAMLRequest form). The retry remains inside this network phase.
      if (
        contentType.includes('text/html') &&
        rawText.includes('SAMLRequest')
      ) {
        return handleSamlRedirect(async () => {
          // Guards remain pre-dispatch for the retried network attempt as well.
          // The outer logical operation already holds the semaphore slot.
          await applyAdtBeforeRequestHooks(options);
          return await executeRequestNetwork({
            options,
            url,
            method,
            requestBody,
            executionSignal,
            transientReadRetryState: retryState,
          });
        });
      }

      return { contentType, rawText };
    }
  }

  async function runRequestNetwork(
    execution: SapNetworkExecution,
  ): Promise<SapNetworkResponse> {
    const networkOperation = () => executeRequestNetwork(execution);
    return await sapOperationRunner.run(
      networkOperation,
      execution.executionSignal,
    );
  }

  return {
    async request<TResponse = unknown>(
      options: HttpRequestOptions,
    ): Promise<TResponse> {
      const { url, method, hookOptions } = materializeRequestOptions(options);
      await applyAdtBeforeRequestHooks(hookOptions);
      const executionSignal = activeAdtAbortSignal();
      executionSignal?.throwIfAborted();

      // With a configured semaphore, local schema serialization/inspection
      // happens before queueing so local failures never consume SAP slots.
      // Without one, defer it until after the CSRF handshake inside the
      // network phase, preserving the direct adapter's historical ordering.
      const serializedBody = sapRequestSemaphore
        ? materializeRequestBody(hookOptions)
        : undefined;
      const serializableSchema = responseSchemaOf(hookOptions);
      const requestBody = () =>
        sapRequestSemaphore
          ? serializedBody
          : materializeRequestBody(hookOptions);

      const { contentType, rawText } = await runRequestNetwork({
        options: hookOptions,
        url,
        method,
        requestBody,
        executionSignal,
      });

      const data = parseResponseBody(contentType, rawText, serializableSchema);

      // Apply plugins after the SAP network slot has been released.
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

      const executionSignal = activeAdtAbortSignal();
      const { maxAttempts, delayMs, sleep } = resolveBoundedRetryOptions(
        options.retry,
      );
      const readAttempts = async (): Promise<string> => {
        let retryDelayMs = 0;

        // Immutable source versions are read with an idempotent GET, so when
        // the caller opts in to retries (maxAttempts > 1), a single transient
        // status or socket blip must not abort the read. The default is one
        // attempt: no implicit retries. Backoff and every attempt form one
        // logical semaphore-bounded operation.
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          // Cancellation wins before any new network work, matching request().
          if (executionSignal?.aborted) {
            throw executionAbortError(executionSignal);
          }
          if (attempt > 1) {
            await sleep(retryDelayMs, executionSignal);
          }
          const outcome = await attemptBoundedGet(
            options,
            url,
            executionSignal,
            maxBytes,
            attempt,
            maxAttempts,
            delayMs,
          );
          if (outcome.kind === 'done') return outcome.text;
          retryDelayMs = outcome.delayMs;
        }
        /* Every settled attempt above returns or throws; the loop cannot end. */
        throw new Error('Bounded read retry loop did not settle.');
      };

      return await sapOperationRunner.run(readAttempts, executionSignal);
    },
  };
}
export type { HttpAdapter } from '@abapify/adt-contracts';
