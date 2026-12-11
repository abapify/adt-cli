/**
 * Pure safety policy for the narrow automatic transient-read retry.
 *
 * Metadata alone is never sufficient evidence of idempotency. This module
 * owns the transport-shape and URL exclusions so the adapter executes the
 * policy but does not define it inline.
 */

import type { HttpRequestOptions } from '@abapify/adt-contracts';
import { stripTrailingSlashes } from './services/adt-uri-path';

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
  const normalized = stripTrailingSlashes(url.pathname).toLowerCase();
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
  const normalized = stripTrailingSlashes(url.pathname).toLowerCase();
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
 * Conservative automatic-retry boundary. The adapter may honor explicit
 * metadata only when the HTTP method and request shape are inherently
 * replayable and none of the mutation/session-shaped exclusions apply.
 */
function hasReplayableRequestShape(options: HttpRequestOptions): boolean {
  const upperMethod = options.method.toUpperCase();
  return (
    (upperMethod === 'GET' || upperMethod === 'HEAD') &&
    options.body == null &&
    options.bodySchema === undefined
  );
}

function hasMutationOrSessionShape(
  options: HttpRequestOptions,
  url: URL,
): boolean {
  return (
    hasSecuritySessionHeaders(options.headers) ||
    hasActionQuery(url) ||
    isAdtSessionsPath(url) ||
    isGctsMutationGetPath(url)
  );
}

export function isAutomaticTransientReadCandidate(
  options: HttpRequestOptions,
  url: URL,
): boolean {
  return (
    hasRetryTransientMetadata(options) &&
    hasReplayableRequestShape(options) &&
    !hasMutationOrSessionShape(options, url)
  );
}
