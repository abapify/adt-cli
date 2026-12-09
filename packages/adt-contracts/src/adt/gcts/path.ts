/** Safe path construction for gCTS repository and branch endpoints. */

const GCTS_REPOSITORY_BASE = '/sap/bc/cts_abapvcs/repository';
const DOT_PATH_SEGMENT = /^(?:\.|%2e){1,2}$/i;

function assertSafeSingleSegment(label: string, value: string): void {
  if (!value.trim()) {
    throw new Error(`${label} is required`);
  }
  if (value.includes('/') || value.includes('\\')) {
    throw new Error(`${label} must be exactly one URL path segment`);
  }
  if (DOT_PATH_SEGMENT.test(value)) {
    throw new Error(`${label} must not be a dot path segment`);
  }
}

/** Validate a repository id before it is used as one URL path segment. */
export function assertSafeGctsRepositoryId(rid: string): void {
  assertSafeSingleSegment('gCTS repository id', rid);
}

function assertSafeBranchSegment(segment: string): void {
  if (!segment) {
    throw new Error('gCTS branch name must not contain empty path segments');
  }
  if (DOT_PATH_SEGMENT.test(segment)) {
    throw new Error('gCTS branch name must not contain dot path segments');
  }
}

/** Validate a branch name before it is used in a URL path. */
export function assertSafeGctsBranchName(name: string): void {
  if (!name.trim()) {
    throw new Error('gCTS branch name is required');
  }
  if (name.includes('\\')) {
    throw new Error('gCTS branch name must not contain backslash');
  }
  for (const segment of name.split('/')) {
    assertSafeBranchSegment(segment);
  }
}

/** Encode a value as exactly one URL path segment after validation. */
export function encodeGctsPathSegment(label: string, value: string): string {
  assertSafeSingleSegment(label, value);
  return encodeURIComponent(value);
}

/** Encode a slash-bearing branch name while preserving branch hierarchy. */
export function encodeGctsBranchPathName(name: string): string {
  assertSafeGctsBranchName(name);
  return name.split('/').map(encodeURIComponent).join('/');
}

/** Repository document path with the repository id as exactly one segment. */
export function gctsRepositoryPath(rid: string): string {
  assertSafeGctsRepositoryId(rid);
  return `${GCTS_REPOSITORY_BASE}/${encodeURIComponent(rid)}`;
}
