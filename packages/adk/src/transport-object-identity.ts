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

function meaningfulEnhoWbtype(value: string | undefined): string | undefined {
  const wbtype = value?.trim().toUpperCase();
  return wbtype === '' || wbtype === 'ENHO' ? undefined : wbtype;
}

function meaningfulEvidenceUri(value: string | undefined): string | undefined {
  return value?.trim() ? value : undefined;
}

function provesEnhoXhhSubtype(
  wbtype: string | undefined,
  uriProvesXhh: boolean,
): boolean {
  if (wbtype === 'ENHO/XHH') return true;
  return wbtype === undefined && uriProvesXhh;
}

function hasPositiveEnhoXhhEvidence(
  original: TransportObjectIdentityEvidence,
  objectName: string,
): boolean {
  const wbtype = meaningfulEnhoWbtype(original.wbtype);
  const uri = meaningfulEvidenceUri(original.uri);
  if (wbtype === undefined && uri === undefined) return false;
  const uriProvesXhh = enhoxhhObjectNameFromUri(uri) === objectName;
  if (uri !== undefined && !uriProvesXhh) return false;
  return provesEnhoXhhSubtype(wbtype, uriProvesXhh);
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
