/** Path construction for transport request documents. */

const TRANSPORT_REQUESTS_PATH = '/sap/bc/adt/cts/transportrequests';

/**
 * Append a transport identifier as exactly one URI path segment.
 *
 * `encodeURIComponent` does not encode dots, and URL resolution normalizes
 * exact `.`/`..` segments even when callers intended them as data. Reject
 * those two segment values before encoding the rest.
 */
export function transportRequestPath(trkorr: string): string {
  if (!trkorr.trim()) {
    throw new Error('Transport identifier is required');
  }
  if (trkorr === '.' || trkorr === '..') {
    throw new Error('Transport identifier must not be a dot path segment');
  }
  return `${TRANSPORT_REQUESTS_PATH}/${encodeURIComponent(trkorr)}`;
}
