/** Terminal HTTP error construction, logging, and session side effects. */

import type { HttpRequestOptions } from '@abapify/adt-contracts';
import { ERROR_BODY_SNIPPET_BYTES, readErrorBodySnippet } from './error-body';
import { createAdtError, type AdtError } from './errors';
import { diagnosticUrl } from './request-diagnostics';
import type { Logger } from './types';

interface ResponseErrorSession {
  clear(): void;
}

export interface ResponseErrorInput {
  response: Response;
  url: URL;
  options: HttpRequestOptions;
  headers: Record<string, string>;
  logger: Logger | undefined;
  sessionManager: ResponseErrorSession;
}

interface ResponseErrorContext extends ResponseErrorInput {
  errorBody: string;
  adtError: AdtError;
}

function addPreconditionDiagnostics(context: ResponseErrorContext): void {
  const { response, headers, url, options, logger, adtError } = context;
  if (response.status !== 412) return;
  const sentETag = headers['If-Match'] ?? '(none)';
  const diag = `[If-Match: ${sentETag}, URL: ${url.pathname}]`;
  logger?.error(
    `ETag mismatch: ${options.method} ${url.pathname} sent If-Match: ${sentETag}`,
  );
  // Append diagnostic to the error message so it surfaces in error handlers.
  Object.defineProperty(adtError, 'message', {
    value: `${adtError.message} ${diag}`,
    writable: true,
    configurable: true,
  });
}

function logResponseError(context: ResponseErrorContext): void {
  const { options, url, logger, errorBody, adtError } = context;
  logger?.error(
    `Request failed - ${adtError.message} (${options.method} ${diagnosticUrl(url)})`,
  );
  if (adtError.exception) {
    logger?.error(
      `ADT Exception: namespace=${adtError.exception.namespace}, type=${adtError.exception.type}`,
    );
  }
  if (errorBody && !adtError.exception) {
    // Log raw body only if we couldn't parse it as ADT exception.
    logger?.error(`Response body: ${errorBody}`);
  }
}

function isLockConflict(adtError: AdtError): boolean {
  return (
    adtError.exception?.type === 'ExceptionResourceNoAccess' &&
    (adtError.message.includes('currently editing') ||
      adtError.message.includes('is being edited'))
  );
}

function handleForbiddenSession(context: ResponseErrorContext): void {
  const { response, sessionManager, logger, adtError } = context;
  if (response.status !== 403) return;
  if (!isLockConflict(adtError)) {
    sessionManager.clear();
    logger?.warn('Session cleared due to 403 Forbidden response');
    return;
  }
  logger?.warn(
    'Lock conflict (403) — session preserved (object locked by another session)',
  );
}

/** Create, diagnose, log, and throw the terminal error for one response. */
export async function throwResponseError(
  input: ResponseErrorInput,
): Promise<never> {
  const errorBody = await readErrorBodySnippet(
    input.response,
    ERROR_BODY_SNIPPET_BYTES,
  );
  const adtError = createAdtError(
    input.response.status,
    input.response.statusText,
    diagnosticUrl(input.url),
    input.options.method,
    errorBody,
  );
  const context = { ...input, errorBody, adtError };
  addPreconditionDiagnostics(context);
  logResponseError(context);
  // On 403, only clear session if it looks like an auth/CSRF issue. Lock
  // conflicts are not session problems; clearing would break later writes.
  handleForbiddenSession(context);
  throw adtError;
}
