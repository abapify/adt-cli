/**
 * Shared path construction for discovery-mediated object documents.
 *
 * Discovery owns the collection href. These helpers only normalize trailing
 * slashes and append exactly one lowercase encoded object-name segment; they
 * do not validate discovery evidence or invent collection routes.
 */

/** Trim trailing slashes without a scanner-hostile regular expression. */
export function trimTrailingPathSlashes(path: string): string {
  let end = path.length;
  while (end > 0 && path.codePointAt(end - 1) === 47) {
    end -= 1;
  }
  return path.slice(0, end);
}

/** Append the lowercase object name as exactly one encoded path segment. */
export function appendObjectNamePathSegment(
  collectionUri: string,
  name: string,
): string {
  const normalizedCollection = trimTrailingPathSlashes(collectionUri);
  const objectName = encodeURIComponent(name.toLowerCase());
  return `${normalizedCollection}/${objectName}`;
}
