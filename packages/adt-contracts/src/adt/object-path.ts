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

/** Error raised when an object name cannot become one URI path segment. */
export class ObjectPathEncodingError extends TypeError {
  constructor(
    message: string,
    readonly codeUnitIndex: number,
  ) {
    super(message);
    this.name = 'ObjectPathEncodingError';
  }
}

function isHighSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xd800 && codeUnit <= 0xdbff;
}

function isLowSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xdc00 && codeUnit <= 0xdfff;
}

/**
 * Reject unpaired surrogates before encodeURIComponent can throw its raw,
 * implementation-specific URIError. Valid astral characters are represented by
 * a high surrogate immediately followed by a low surrogate and remain valid.
 */
function unpairedSurrogateIndex(name: string): number | undefined {
  for (let index = 0; index < name.length; index += 1) {
    const codeUnit = name.charCodeAt(index);
    if (isHighSurrogate(codeUnit)) {
      const next = name.charCodeAt(index + 1);
      if (index + 1 < name.length && isLowSurrogate(next)) {
        index += 1;
        continue;
      }
      return index;
    }
    if (isLowSurrogate(codeUnit)) return index;
  }
  return undefined;
}

/** Whether a runtime object name contains malformed UTF-16. */
export function hasUnpairedSurrogate(name: string): boolean {
  return unpairedSurrogateIndex(name) !== undefined;
}

function assertWellFormedObjectName(name: string): void {
  const index = unpairedSurrogateIndex(name);
  if (index === undefined) return;
  const codeUnit = name.charCodeAt(index);
  const surrogateKind = isHighSurrogate(codeUnit) ? 'high' : 'low';
  throw new ObjectPathEncodingError(
    `Object name contains an unpaired ${surrogateKind} surrogate at code unit index ${index} and cannot be encoded as a URI path segment`,
    index,
  );
}

/** Append the lowercase object name as exactly one encoded path segment. */
export function appendObjectNamePathSegment(
  collectionUri: string,
  name: string,
): string {
  const normalizedCollection = trimTrailingPathSlashes(collectionUri);
  assertWellFormedObjectName(name);
  const lowercaseName = name.toLowerCase();
  const objectName = encodeURIComponent(lowercaseName);
  return `${normalizedCollection}/${objectName}`;
}
