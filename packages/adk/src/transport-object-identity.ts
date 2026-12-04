/** Shared case-insensitive SAP object identity comparison. */
export function sameIdentityValue(value: string, expected: string): boolean {
  return value.trim().toUpperCase() === expected.trim().toUpperCase();
}

interface TransportObjectIdentityEvidence {
  pgmid: string;
  type: string;
  name: string;
  wbtype?: string;
  uri?: string;
}

interface RepositoryObjectIdentityEvidence {
  pgmid: string;
  type: string;
  name: string;
}

function enhoxhhObjectNameFromUri(uri: string | undefined): string | undefined {
  if (!uri) return undefined;
  const prefix = '/sap/bc/adt/enhancements/enhoxhh/';
  const normalized = uri.trim().toLowerCase();
  if (!normalized.startsWith(prefix)) return undefined;
  const rest = normalized.slice(prefix.length);
  const encodedName = rest.endsWith('/') ? rest.slice(0, -1) : rest;
  if (!encodedName || encodedName.includes('/')) return undefined;
  try {
    return decodeURIComponent(encodedName).toUpperCase() || undefined;
  } catch {
    return undefined;
  }
}

function hasEnhoRowIdentity(
  original: TransportObjectIdentityEvidence,
  repository: RepositoryObjectIdentityEvidence,
): boolean {
  const expectations: readonly (readonly [string, string])[] = [
    [repository.pgmid, 'R3TR'],
    [repository.type, 'ENHO'],
    [original.pgmid, 'R3TR'],
    [original.type, 'ENHO'],
    [original.name, repository.name],
  ];
  return expectations.every(([value, expected]) =>
    sameIdentityValue(value, expected),
  );
}

function hasPositiveEnhoXhhEvidence(
  original: TransportObjectIdentityEvidence,
  objectName: string,
): boolean {
  const rawWbtype = original.wbtype?.trim().toUpperCase();
  const wbtype =
    rawWbtype === '' || rawWbtype === 'ENHO' ? undefined : rawWbtype;
  const uri = original.uri?.trim() ? original.uri : undefined;
  const uriName = enhoxhhObjectNameFromUri(uri);
  if (wbtype === undefined && uri === undefined) return false;
  const uriProvesXhh = uriName === objectName;
  if (uri !== undefined && !uriProvesXhh) return false;
  return wbtype === 'ENHO/XHH' || (wbtype === undefined && uriProvesXhh);
}

/**
 * ENHO has incompatible workbench subtypes. A direct row enters the metadata
 * snapshot path only when wbtype and/or the object URI prove the XHH BAdI
 * implementation subtype consistently; absent or contradictory evidence stays
 * unsupported instead of being guessed.
 */
export function hasDirectEnhoXhhEvidence(
  original: TransportObjectIdentityEvidence,
  repository: RepositoryObjectIdentityEvidence,
): boolean {
  return (
    hasEnhoRowIdentity(original, repository) &&
    hasPositiveEnhoXhhEvidence(original, repository.name.trim().toUpperCase())
  );
}

/**
 * Direct same-type row evidence for metadata snapshots. ENHO has a narrower
 * subtype rule; other direct-only types use repository row identity only.
 */
export function hasDirectMetadataSnapshotEvidence(
  original: TransportObjectIdentityEvidence,
  repository: RepositoryObjectIdentityEvidence,
  repositoryMainType: string,
): boolean {
  if (repositoryMainType === 'ENHO') {
    return hasDirectEnhoXhhEvidence(original, repository);
  }
  const expectations: readonly (readonly [string, string])[] = [
    [repository.pgmid, 'R3TR'],
    [repository.type, repositoryMainType],
    [original.pgmid, 'R3TR'],
    [original.type, repositoryMainType],
    [original.name, repository.name],
  ];
  return expectations.every(([value, expected]) =>
    sameIdentityValue(value, expected),
  );
}
