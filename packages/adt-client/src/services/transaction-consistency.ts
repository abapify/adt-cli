import type { TransactionMetadataResponse } from '@abapify/adt-contracts';
import type { AdtResponseEvidence } from '../response-evidence';
import { hasWhitespaceOrControl } from './discovery-object';

const SOURCE_RELATION = 'http://www.sap.com/adt/relations/source';

export type TransactionConsistencyErrorKind =
  'missing-evidence' | 'invalid-source-link' | 'snapshot-mismatch';

export type TransactionConsistencyErrorCode =
  | 'TRAN_CONSISTENCY_CAPTURE_MISSING'
  | 'TRAN_SOURCE_RESPONSE_ETAG_MISSING'
  | 'TRAN_SOURCE_RESPONSE_ETAG_MALFORMED'
  | 'TRAN_SOURCE_LINK_MISSING'
  | 'TRAN_SOURCE_LINK_ETAG_MISSING'
  | 'TRAN_SOURCE_LINK_ETAG_MALFORMED'
  | 'TRAN_SOURCE_LINK_HREF_MISSING'
  | 'TRAN_SOURCE_LINK_HREF_UNSAFE'
  | 'TRAN_SOURCE_LINK_TARGET_MISMATCH'
  | 'TRAN_SNAPSHOT_MISMATCH';

const errorKindByCode: Record<
  TransactionConsistencyErrorCode,
  TransactionConsistencyErrorKind
> = {
  TRAN_CONSISTENCY_CAPTURE_MISSING: 'missing-evidence',
  TRAN_SOURCE_RESPONSE_ETAG_MISSING: 'missing-evidence',
  TRAN_SOURCE_RESPONSE_ETAG_MALFORMED: 'missing-evidence',
  TRAN_SOURCE_LINK_MISSING: 'missing-evidence',
  TRAN_SOURCE_LINK_ETAG_MISSING: 'missing-evidence',
  TRAN_SOURCE_LINK_ETAG_MALFORMED: 'missing-evidence',
  TRAN_SOURCE_LINK_HREF_MISSING: 'missing-evidence',
  TRAN_SOURCE_LINK_HREF_UNSAFE: 'invalid-source-link',
  TRAN_SOURCE_LINK_TARGET_MISMATCH: 'invalid-source-link',
  TRAN_SNAPSHOT_MISMATCH: 'snapshot-mismatch',
};

/** Typed fail-closed error for unverifiable or contradictory snapshots. */
export class TransactionConsistencyError extends Error {
  readonly code: TransactionConsistencyErrorCode;
  readonly kind: TransactionConsistencyErrorKind;

  constructor(params: {
    code: TransactionConsistencyErrorCode;
    message: string;
  }) {
    super(params.message);
    this.code = params.code;
    this.kind = errorKindByCode[params.code];
    this.name = 'TransactionConsistencyError';
  }
}

function consistencyFailure(
  code: TransactionConsistencyErrorCode,
  message: string,
): never {
  throw new TransactionConsistencyError({ code, message });
}

interface EntityTag {
  readonly token: string;
}

/**
 * Parse the SAP-opaque ETag token form evidenced by ADT fixtures and Eclipse.
 * Eclipse compares the raw metadata link token with the raw ETag header using
 * string equality, so RFC 7232 quote normalization would invent behavior SAP
 * does not evidence. Commas and whitespace make the token ambiguous/unusable.
 */
function parseEntityTag(value: string): EntityTag | undefined {
  if (value.length === 0) return undefined;
  if (value.includes(',')) return undefined;
  if (hasWhitespaceOrControl(value)) return undefined;
  return { token: value };
}

function requiredEntityTag(input: {
  value: string | null | undefined;
  missingCode: TransactionConsistencyErrorCode;
  malformedCode: TransactionConsistencyErrorCode;
  missingMessage: string;
  malformedMessage: string;
}): EntityTag {
  if (input.value === null || input.value === undefined) {
    consistencyFailure(input.missingCode, input.missingMessage);
  }
  if (input.value.length === 0) {
    consistencyFailure(input.missingCode, input.missingMessage);
  }
  const parsed = parseEntityTag(input.value);
  if (!parsed) {
    consistencyFailure(input.malformedCode, input.malformedMessage);
  }
  return parsed;
}

interface SourceLinkEvidence {
  href?: unknown;
  rel?: unknown;
  etag?: unknown;
}

function metadataLinks(response: TransactionMetadataResponse): unknown[] {
  if (typeof response !== 'object' || response === null) return [];
  const blueSource = (response as { blueSource?: unknown }).blueSource;
  if (typeof blueSource !== 'object' || blueSource === null) return [];
  const links = (blueSource as { link?: unknown }).link;
  return Array.isArray(links) ? links : [];
}

function firstExactSourceLink(
  response: TransactionMetadataResponse,
): SourceLinkEvidence | undefined {
  return metadataLinks(response).find((link): link is SourceLinkEvidence => {
    if (typeof link !== 'object' || link === null) return false;
    return (link as SourceLinkEvidence).rel === SOURCE_RELATION;
  });
}

function decodePathSegment(segment: string): string | undefined {
  try {
    const decoded = decodeURIComponent(segment);
    if (decoded === '.' || decoded === '..') return undefined;
    if (decoded.includes('\\')) return undefined;
    if (decoded.includes('?') || decoded.includes('#')) return undefined;
    return hasWhitespaceOrControl(decoded) ? undefined : decoded;
  } catch {
    return undefined;
  }
}

function decodePathSegments(segments: string[]): string[] | undefined {
  const decoded = segments.map(decodePathSegment);
  return decoded.every((segment) => segment !== undefined)
    ? (decoded as string[])
    : undefined;
}

function decodedObjectSegments(objectUri: string): string[] | undefined {
  const withoutLeadingSlash = objectUri.startsWith('/')
    ? objectUri.slice(1)
    : objectUri;
  return decodePathSegments(withoutLeadingSlash.split('/'));
}

function hasUnsafeHrefShape(href: string): boolean {
  if (href.length === 0 || href !== href.trim()) return true;
  if (hasWhitespaceOrControl(href)) return true;
  if (href.startsWith('//')) return true;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return true;
  return href.includes('?') || href.includes('#') || href.includes('\\');
}

function sameDecodedSegment(
  left: string | undefined,
  right: string | undefined,
): boolean {
  return (
    left !== undefined &&
    right !== undefined &&
    left.toLowerCase() === right.toLowerCase()
  );
}

interface ObjectPathParts {
  readonly segments: string[];
  readonly objectSegment: string;
}

function objectPathParts(objectUri: string): ObjectPathParts | undefined {
  const segments = decodedObjectSegments(objectUri);
  const objectSegment = segments?.at(-1);
  if (!segments || !objectSegment) return undefined;
  return { segments, objectSegment };
}

function decodeHrefPath(path: string): string[] | undefined {
  const withoutLeadingSlash = path.startsWith('/') ? path.slice(1) : path;
  const rawSegments = withoutLeadingSlash.split('/');
  if (rawSegments.at(-1)?.length === 0) return undefined;
  return decodePathSegments(rawSegments);
}

function decodedRelativeHrefSegments(href: string): string[] | undefined {
  const relativeHref = href.startsWith('./') ? href.slice(2) : href;
  if (relativeHref.length === 0 || relativeHref.startsWith('/')) {
    return undefined;
  }
  return decodeHrefPath(relativeHref);
}

function resolveRelativeHrefSegments(input: {
  href: string;
  objectParts: ObjectPathParts;
}): string[] | undefined {
  const decodedRelative = decodedRelativeHrefSegments(input.href);
  if (!decodedRelative) return undefined;

  // Exact `./source/main` is deterministically object-relative, including
  // percent-encoded equivalents. Without this rule a transaction literally
  // named SOURCE would be mistaken for the collection-relative object segment.
  const exactObjectRelativeSource =
    decodedRelative.length === 2 &&
    decodedRelative[0] === 'source' &&
    decodedRelative[1] === 'main';
  const collectionRelative =
    !exactObjectRelativeSource &&
    input.href.startsWith('./') &&
    sameDecodedSegment(decodedRelative[0], input.objectParts.objectSegment);
  const base = collectionRelative
    ? input.objectParts.segments.slice(0, -1)
    : input.objectParts.segments;
  return [...base, ...decodedRelative];
}

function resolveHrefSegments(input: {
  href: string;
  objectUri: string;
}): string[] | undefined {
  const objectParts = objectPathParts(input.objectUri);
  if (!objectParts) return undefined;
  if (input.href.startsWith('/')) return decodeHrefPath(input.href);
  return resolveRelativeHrefSegments({ href: input.href, objectParts });
}

function expectedSourceSegments(objectUri: string): string[] | undefined {
  const objectSegments = decodedObjectSegments(objectUri);
  return objectSegments ? [...objectSegments, 'source', 'main'] : undefined;
}

function pathSegmentsMatch(input: {
  actual: string[];
  expected: string[];
  objectIndex: number;
}): boolean {
  if (input.actual.length !== input.expected.length) return false;
  return input.expected.every((expectedSegment, index) => {
    const actualSegment = input.actual[index];
    if (index === input.objectIndex) {
      return sameDecodedSegment(actualSegment, expectedSegment);
    }
    return actualSegment === expectedSegment;
  });
}

function requiredHrefString(href: unknown): string {
  if (typeof href !== 'string' || href.length === 0) {
    consistencyFailure(
      'TRAN_SOURCE_LINK_HREF_MISSING',
      'Transaction source relation link does not carry href evidence.',
    );
  }
  if (hasUnsafeHrefShape(href)) {
    consistencyFailure(
      'TRAN_SOURCE_LINK_HREF_UNSAFE',
      'Transaction source relation href is malformed or unsafe.',
    );
  }
  return href;
}

function validateSourceHref(input: { href: unknown; objectUri: string }): void {
  const href = requiredHrefString(input.href);
  const actual = resolveHrefSegments({
    href,
    objectUri: input.objectUri,
  });
  const expected = expectedSourceSegments(input.objectUri);
  const objectIndex = (decodedObjectSegments(input.objectUri)?.length ?? 1) - 1;
  if (!actual || !expected) {
    consistencyFailure(
      'TRAN_SOURCE_LINK_HREF_UNSAFE',
      'Transaction source relation href is malformed or unsafe.',
    );
  }
  if (!pathSegmentsMatch({ actual, expected, objectIndex })) {
    consistencyFailure(
      'TRAN_SOURCE_LINK_TARGET_MISMATCH',
      'Transaction source relation href does not resolve to the expected source resource.',
    );
  }
}

function capturedEvidence(
  evidence: AdtResponseEvidence | undefined,
): AdtResponseEvidence {
  if (!evidence) {
    consistencyFailure(
      'TRAN_CONSISTENCY_CAPTURE_MISSING',
      'Transaction snapshot consistency evidence is unavailable because the terminal source response was not captured.',
    );
  }
  return evidence;
}

function firstSourceLinkOrFail(
  response: TransactionMetadataResponse,
): SourceLinkEvidence {
  const link = firstExactSourceLink(response);
  if (!link) {
    consistencyFailure(
      'TRAN_SOURCE_LINK_MISSING',
      'Transaction metadata does not contain an exact source relation link.',
    );
  }
  return link;
}

function linkEntityTag(link: SourceLinkEvidence): EntityTag {
  const value = typeof link.etag === 'string' ? link.etag : undefined;
  return requiredEntityTag({
    value,
    missingCode: 'TRAN_SOURCE_LINK_ETAG_MISSING',
    malformedCode: 'TRAN_SOURCE_LINK_ETAG_MALFORMED',
    missingMessage:
      'Transaction source relation link does not carry ETag evidence.',
    malformedMessage:
      'Transaction source relation link carries malformed ETag evidence.',
  });
}

function responseEntityTag(evidence: AdtResponseEvidence): EntityTag {
  return requiredEntityTag({
    value: evidence.etag,
    missingCode: 'TRAN_SOURCE_RESPONSE_ETAG_MISSING',
    malformedCode: 'TRAN_SOURCE_RESPONSE_ETAG_MALFORMED',
    missingMessage: 'Transaction source response does not carry ETag evidence.',
    malformedMessage:
      'Transaction source response carries malformed ETag evidence.',
  });
}

function sameEntityTag(left: EntityTag, right: EntityTag): boolean {
  return left.token === right.token;
}

/**
 * Verify the narrow Eclipse-evidenced transaction snapshot consistency token.
 * Equal entity-tags are evidence only; independent GETs cannot prove true
 * transactional atomicity or exclude every ABA race.
 */
export function verifyTransactionSnapshotConsistency(input: {
  response: TransactionMetadataResponse;
  objectUri: string;
  sourceEvidence: AdtResponseEvidence | undefined;
}): void {
  const sourceEvidence = capturedEvidence(input.sourceEvidence);
  const link = firstSourceLinkOrFail(input.response);
  const linkTag = linkEntityTag(link);
  validateSourceHref({ href: link.href, objectUri: input.objectUri });
  const sourceTag = responseEntityTag(sourceEvidence);
  if (!sameEntityTag(linkTag, sourceTag)) {
    consistencyFailure(
      'TRAN_SNAPSHOT_MISMATCH',
      'Transaction metadata and source snapshots carry different ETag evidence.',
    );
  }
}
