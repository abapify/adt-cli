/**
 * Shared ADT URI-path primitives for relative-href resolution.
 *
 * The adt-client source-history feed reader and the ADK transport source
 * manifest both resolve server-relative ADT hrefs against a base collection
 * URI. These pure helpers are the common core of that resolution; keeping
 * them in one place guarantees both callers trim, split, compare, and
 * canonicalize paths byte-identically.
 */

/**
 * The bare ADT path of a base URI: query and fragment stripped, trailing
 * slashes removed. Relative hrefs merge against the path only — a base
 * query must never leak into resolution (the appended `/` would land inside
 * the query string and escape into sibling collections).
 */
export function adtBasePath(baseUri: string): string {
  return stripTrailingSlashes(baseUri.split(/[?#]/, 1)[0] ?? '');
}

/**
 * Strip trailing slashes by scanning backward from the end. A
 * regular-expression trim (`/\/+$/`) retries the match at every internal
 * slash of a pathological URI, going super-linear; this scan is linear.
 */
export function stripTrailingSlashes(path: string): string {
  let end = path.length;
  while (end > 0 && path.codePointAt(end - 1) === 47 /* '/' */) end -= 1;
  return path.slice(0, end);
}

/** The raw (still percent-encoded) last segment of an ADT path. */
export function lastRawAdtPathSegment(baseUri: string): string | undefined {
  const path = baseUri.split(/[?#]/, 1)[0] ?? '';
  const segments = path.split('/').filter((segment) => segment !== '');
  return segments.at(-1);
}

/** First path segment and the remainder after it, in a sibling-self rest. */
export function splitFirstSegment(rest: string): {
  first: string;
  remainder: string;
} {
  const boundary = rest.search(/[/?#]/);
  return boundary === -1
    ? { first: rest, remainder: '' }
    : { first: rest.slice(0, boundary), remainder: rest.slice(boundary) };
}

/** Case-insensitive decoded equality of the href's repeated segment and the base's last segment. */
export function repeatsBaseSegment(
  first: string,
  baseSegment: string,
): boolean {
  try {
    return (
      decodeURIComponent(first).toLowerCase() ===
      decodeURIComponent(baseSegment).toLowerCase()
    );
  } catch {
    return false;
  }
}

/**
 * Percent-encoding hexadecimal digits are case-insensitive in URIs. Keep the
 * rest of the URI byte-for-byte case-sensitive while comparing exact paths.
 */
export function canonicalizeUriEncodingCase(uri: string): string {
  return uri.replace(/%[0-9a-fA-F]{2}/g, (digits) => digits.toUpperCase());
}

/**
 * A resolved relative href must be a strict child of its base path: the
 * canonicalized resolved path (trailing slash stripped) starts with the
 * base path plus `/` and keeps at least one non-empty segment beneath it.
 * Degenerate hrefs (`'.'`, `'./'`, `'?x=1'`, `'#fragment'`) resolve to the
 * base resource itself and are rejected here; traversal cannot escape into
 * sibling collections.
 */
export function isStrictChildOfBase(
  resolvedPath: string,
  bareBasePath: string,
): boolean {
  if (!bareBasePath) return false;
  const canonicalResolved = canonicalizeUriEncodingCase(
    stripTrailingSlashes(resolvedPath),
  );
  const canonicalBase = canonicalizeUriEncodingCase(bareBasePath);
  if (!canonicalResolved.startsWith(`${canonicalBase}/`)) return false;
  const beneath = canonicalResolved.slice(canonicalBase.length + 1);
  return beneath.split('/').some((segment) => segment !== '');
}
