import type { AdtClientType } from '@abapify/adt-contracts';
import { AdtResponseTooLargeError } from '../adapter';
import {
  adtBasePath,
  canonicalizeUriEncodingCase,
  isStrictChildOfBase,
  lastRawAdtPathSegment,
  repeatsBaseSegment,
  splitFirstSegment,
} from './adt-uri-path';

export type SourceHistoryProtocolErrorCode =
  | 'SOURCE_HISTORY_URI_UNSAFE'
  | 'SOURCE_VERSION_FEED_INVALID'
  | 'SOURCE_VERSION_ID_MISSING'
  | 'SOURCE_VERSION_CONTENT_LINK_MISSING';

export class SourceHistoryProtocolError extends Error {
  constructor(
    readonly code: SourceHistoryProtocolErrorCode,
    message: string,
    readonly ordinal?: number,
  ) {
    super(message);
    this.name = 'SourceHistoryProtocolError';
  }
}

export interface SourceVersionRef {
  id: string;
  ordinal: number;
  title?: string;
  sourceUri: string;
  contentType?: string;
  etag?: string;
  updatedAt?: string;
  author?: string;
  transports: string[];
}

export type SourceVersionReference = SourceVersionRef;

export type BoundedSourceReader = (
  sourceUri: string,
  maxBytes: number,
  accept?: string,
) => Promise<string>;

/**
 * An immutable source body crossed its configured byte limit.
 * This error intentionally does not retain the source URI or any source text.
 */
export class SourceVersionTooLargeError extends Error {
  readonly code = 'SOURCE_VERSION_TOO_LARGE' as const;

  constructor(
    readonly maxBytes: number,
    readonly receivedBytes?: number,
  ) {
    super(`Source version exceeds the ${maxBytes}-byte limit.`);
    this.name = 'SourceVersionTooLargeError';
  }
}

interface AtomLink {
  href?: unknown;
  rel?: unknown;
  type?: unknown;
  title?: unknown;
  etag?: unknown;
}

interface AtomEntry {
  id?: unknown;
  title?: unknown;
  updated?: unknown;
  author?: unknown;
  link?: unknown;
  content?: unknown;
}

const ADT_PATH_PREFIX = '/sap/bc/adt/';
const TRAVERSAL_SEGMENT = /(?:^|\/)(?:\.{1,2}|%2e(?:%2e)?)(?:\/|$)/i;
const TRANSPORT_NUMBER = /^[A-Z0-9]{10}$/;

/**
 * RFC 3986 scheme prefix: a colon that precedes any `/`, `?`, or `#` makes a
 * relative href an absolute URI with a scheme (e.g. `http://evil.example` or
 * `mailto:x`). A colon after the first `/`, `?`, or `#` is an ordinary path,
 * query, or fragment character and stays allowed.
 */
const RELATIVE_URI_SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

/**
 * Raw dot-dot traversal in a relative href. Single-dot segments are valid
 * RFC 3986 current-directory notation and stay allowed here; the resolved
 * path is still fail-closed through assertAdtUri, which rejects any
 * remaining `.` or `..` segment after URL normalization.
 */
const RELATIVE_URI_DOT_DOT = /(?:^|\/)\.{2}(?:\/|$)/;

/** Raw whitespace and control characters never appear in a well-formed href. */
const RELATIVE_URI_FORBIDDEN_CHARS = /[\s\p{Cc}]/u;

function asOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function asArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

/**
 * Decode the URI path once for traversal validation. Encoded slashes do not
 * become separators for WHATWG URL parsing, but server-side routing may decode
 * them; treating `..%2F..%2F` as ordinary characters would hide traversal.
 */
function hasDecodedTraversal(uri: string): boolean {
  const path = uri.split(/[?#]/, 1)[0] ?? '';
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return true;
  }
  return decoded
    .split('/')
    .some((segment) => segment === '.' || segment === '..');
}

/**
 * Validate a server-relative ADT URI before it reaches the authenticated
 * adapter. This deliberately rejects absolute and protocol-relative URLs so a
 * source-history link cannot redirect credentials to another origin.
 */
function isUnsafeAdtUri(uri: string): boolean {
  if (uri !== uri.trim()) return true;
  if (!uri.startsWith(ADT_PATH_PREFIX)) return true;
  if (uri.startsWith('//')) return true;
  if (uri.includes('#')) return true;
  if (uri.includes('\\')) return true;
  if (TRAVERSAL_SEGMENT.test(uri)) return true;
  return hasDecodedTraversal(uri);
}

export function assertAdtUri(uri: string): string {
  if (isUnsafeAdtUri(uri)) {
    throw new SourceHistoryProtocolError(
      'SOURCE_HISTORY_URI_UNSAFE',
      'Source-history URI must be a server-relative SAP ADT path.',
    );
  }
  return uri;
}

/**
 * Decode the href path once (before `?`/`#`) and reject dot-dot segments.
 * Encoded traversal (`%2e%2e`, `.%2e`, `%2e.`, `..%2f`) hides from raw
 * matching but decodes to `..`; WHATWG URL parsing does not treat encoded
 * slashes as separators, yet server-side routing may decode them.
 */
function hasDecodedDotDotTraversal(href: string): boolean {
  const path = href.split(/[?#]/, 1)[0] ?? '';
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return true;
  }
  return decoded.split('/').includes('..');
}

function isUnsafeRelativeHref(href: string): boolean {
  return (
    href.startsWith('//') ||
    href.includes('\\') ||
    RELATIVE_URI_SCHEME.test(href) ||
    RELATIVE_URI_FORBIDDEN_CHARS.test(href) ||
    RELATIVE_URI_DOT_DOT.test(href) ||
    hasDecodedDotDotTraversal(href)
  );
}

/**
 * Sibling-self subpath check against a versions feed: the subpath is
 * version-shaped — at least two non-empty path segments
 * (`<versionId>/<leaf>`), or — when the base's last segment is `versions` —
 * any subpath that is not the bare leaf keyword `content`, whose sibling
 * reading would drop the version id from the immutable
 * `<versionId>/content` shape.
 */
function isVersionsSiblingSubpath(
  remainder: string,
  baseSegment: string,
): boolean {
  const subpath = remainder.slice(1);
  const rawSubpath = subpath.split(/[?#]/, 1)[0] ?? '';
  // RFC 3986 §5.2.4 removes lone dot segments before any path comparison:
  // a `.` (or its encoded `%2e` spelling) is neither a version-shaped
  // segment nor part of a leaf keyword, so `./versions/./content`
  // classifies — and resolves — like `./versions/content`.
  const pathSubpath = rawSubpath
    .split('/')
    .filter((segment) => {
      try {
        return decodeURIComponent(segment).toLowerCase() !== '.';
      } catch {
        return true;
      }
    })
    .join('/');
  if (pathSubpath.split('/').filter((segment) => segment !== '').length >= 2) {
    return true;
  }
  try {
    const isVersionsBase =
      decodeURIComponent(baseSegment).toLowerCase() === 'versions';
    const isBareContentLeaf =
      decodeURIComponent(pathSubpath).toLowerCase() === 'content';
    return isVersionsBase && !isBareContentLeaf;
  } catch {
    return false;
  }
}

/**
 * How a validated relative href merges with its bare base path.
 *
 * - `sibling`: the RFC 3986 sibling-self form (`./<lastBaseSegment>/...`
 *   naming a version-shaped subpath) — resolved against the bare base so
 *   the repeated feed segment does not double.
 * - `child`: a child-subpath href — resolved against the base collection.
 *   This also covers a `./` marker repeating the feed segment with a
 *   non-version-shaped subpath: `./versions/content` is a plain child path
 *   whose sibling reading would drop the version id.
 * - `unsafe`: a bare sibling marker (`./versions`, `./versions?x=1`) that
 *   would resolve to the feed resource itself or double it.
 */
type RelativeMerge =
  { kind: 'sibling'; tail: string } | { kind: 'child' } | { kind: 'unsafe' };

function classifyRelativeHref(
  href: string,
  bareBasePath: string,
): RelativeMerge {
  const marker = /^(?:\.|%2e)\//i.exec(href);
  if (marker === null) return { kind: 'child' };
  const { first, remainder } = splitFirstSegment(href.slice(marker[0].length));
  const baseSegment = lastRawAdtPathSegment(bareBasePath);
  if (first === '' || baseSegment === undefined) return { kind: 'child' };
  if (!repeatsBaseSegment(first, baseSegment)) return { kind: 'child' };
  // A `./` marker repeating the base resource is self-reference notation:
  // without a real subpath it names the feed itself — reject it instead of
  // letting the child reading double the feed segment.
  if (!remainder.startsWith('/') || remainder === '/') {
    return { kind: 'unsafe' };
  }
  if (isVersionsSiblingSubpath(remainder, baseSegment)) {
    return { kind: 'sibling', tail: `${baseSegment}${remainder}` };
  }
  return { kind: 'child' };
}

function resolveRelativeAdtUri(href: string, versionsUri: string): string {
  const bareBasePath = adtBasePath(assertAdtUri(versionsUri));
  const merge = classifyRelativeHref(href, bareBasePath);
  if (merge.kind === 'unsafe') {
    throw new SourceHistoryProtocolError(
      'SOURCE_HISTORY_URI_UNSAFE',
      'Source-history link must resolve to a child of its versions feed.',
    );
  }
  // The sibling form resolves against the bare base (the repeated segment
  // replaces the base resource); the child form resolves against the base
  // collection (trailing slash).
  const mergeBase =
    merge.kind === 'sibling' ? bareBasePath : `${bareBasePath}/`;
  const mergedHref = merge.kind === 'sibling' ? merge.tail : href;
  const resolved = new URL(mergedHref, `https://adt.invalid${mergeBase}`);
  if (!isStrictChildOfBase(resolved.pathname, bareBasePath)) {
    throw new SourceHistoryProtocolError(
      'SOURCE_HISTORY_URI_UNSAFE',
      'Source-history link must resolve to a child of its versions feed.',
    );
  }
  return assertAdtUri(`${resolved.pathname}${resolved.search}${resolved.hash}`);
}

function resolveAdtUri(href: string, versionsUri: string): string {
  if (href.startsWith('/')) return assertAdtUri(href);
  if (isUnsafeRelativeHref(href)) {
    throw new SourceHistoryProtocolError(
      'SOURCE_HISTORY_URI_UNSAFE',
      'Source-history link must stay within the SAP ADT origin.',
    );
  }
  return resolveRelativeAdtUri(href, versionsUri);
}

function normalizeLinks(value: unknown): AtomLink[] {
  return asArray(value as AtomLink | AtomLink[] | undefined).filter(
    (link): link is AtomLink => Boolean(link) && typeof link === 'object',
  );
}

function isContentLink(link: AtomLink): boolean {
  const rel = asOptionalString(link.rel)?.toLowerCase();
  return Boolean(rel?.endsWith('/content') || rel === 'content');
}

function isPlainTextContentLink(link: AtomLink): boolean {
  const contentType = asOptionalString(link.type)?.toLowerCase();
  return Boolean(contentType?.startsWith('text/plain'));
}

/**
 * Some SAP source-version feeds represent the immutable source body with the
 * standard Atom `content` element rather than an Atom link. Treat it exactly
 * like a content link, but only when it is explicitly plain text.
 */
function contentElementAsLink(entry: AtomEntry): AtomLink | undefined {
  const content = entry.content;
  if (!content) return undefined;
  if (typeof content !== 'object') return undefined;
  if (Array.isArray(content)) return undefined;
  const src = asOptionalString((content as Record<string, unknown>).src);
  if (!src) return undefined;
  const type = asOptionalString((content as Record<string, unknown>).type);
  if (!type) return undefined;
  if (!type.toLowerCase().startsWith('text/plain')) return undefined;
  return { href: src, type };
}

function isTransportRel(rel: string): boolean {
  return rel.endsWith('/transport') || rel.endsWith('/transport/request');
}

function transportFromTitle(link: AtomLink): string | undefined {
  const title = asOptionalString(link.title)?.toUpperCase();
  if (!title) return undefined;
  if (TRANSPORT_NUMBER.test(title)) return title;
  return undefined;
}

function transportFromHref(link: AtomLink): string | undefined {
  const href = asOptionalString(link.href);
  if (!href) return undefined;
  const path = href.split(/[?#]/, 1)[0];
  const segments = path?.split('/').filter((segment) => segment !== '');
  const lastSegment = segments?.pop();
  if (!lastSegment) return undefined;
  try {
    const candidate = decodeURIComponent(lastSegment).toUpperCase();
    return TRANSPORT_NUMBER.test(candidate) ? candidate : undefined;
  } catch {
    return undefined;
  }
}

function transportFromLink(link: AtomLink): string | undefined {
  const rel = asOptionalString(link.rel)?.toLowerCase();
  if (!rel || !isTransportRel(rel)) return undefined;
  return transportFromTitle(link) ?? transportFromHref(link);
}

function authorName(value: unknown): string | undefined {
  const author = asArray(
    value as Record<string, unknown> | Record<string, unknown>[] | undefined,
  ).find((candidate) => Boolean(candidate) && typeof candidate === 'object');

  return asOptionalString(author?.name);
}

/**
 * Normalize the parsed Atom versions feed while preserving SAP's feed order.
 * The result contains references and provenance only; source bodies are fetched
 * separately and are never retained by this function.
 */
function assertSourceVersionPayload(payload: unknown): { feed?: unknown } {
  if (!payload || typeof payload !== 'object') {
    throw new SourceHistoryProtocolError(
      'SOURCE_VERSION_FEED_INVALID',
      'SAP ADT source-history response is not an Atom feed.',
    );
  }
  if (!('feed' in payload)) {
    throw new SourceHistoryProtocolError(
      'SOURCE_VERSION_FEED_INVALID',
      'SAP ADT source-history response is not an Atom feed.',
    );
  }
  return payload as { feed?: unknown };
}

function assertSourceVersionFeed(feed: unknown): { entry?: unknown } {
  if (!feed) throw invalidFeedError();
  if (typeof feed !== 'object') throw invalidFeedError();
  if (Array.isArray(feed)) throw invalidFeedError();
  return feed as { entry?: unknown };
}

function invalidFeedError(): SourceHistoryProtocolError {
  return new SourceHistoryProtocolError(
    'SOURCE_VERSION_FEED_INVALID',
    'SAP ADT source-history feed has an invalid root.',
  );
}

function readSourceVersionEntries(feed: { entry?: unknown }): AtomEntry[] {
  if (feed.entry === undefined) return [];
  const entries = asArray(feed.entry as AtomEntry | AtomEntry[]);
  if (entries.some((entry) => !entry || typeof entry !== 'object')) {
    throw new SourceHistoryProtocolError(
      'SOURCE_VERSION_FEED_INVALID',
      'SAP ADT source-history feed contains an invalid entry.',
    );
  }
  return entries;
}

function extractContentLink(
  entry: AtomEntry,
  ordinal: number,
): AtomLink & { href: string } {
  const links = normalizeLinks(entry.link);
  const contentLink =
    links.find(isContentLink) ??
    links.find(isPlainTextContentLink) ??
    contentElementAsLink(entry);
  const href = contentLink && asOptionalString(contentLink.href);
  if (!contentLink || !href) {
    throw new SourceHistoryProtocolError(
      'SOURCE_VERSION_CONTENT_LINK_MISSING',
      `Source-history entry ${ordinal} has no immutable content link.`,
      ordinal,
    );
  }
  return { ...contentLink, href };
}

function extractEntryTransports(links: AtomLink[]): string[] {
  return [
    ...new Set(
      links
        .map(transportFromLink)
        .filter((transport): transport is string => Boolean(transport)),
    ),
  ];
}

/**
 * Percent-encoding hexadecimal digits are case-insensitive in URIs. Ordinary
 * path characters remain case-sensitive and are intentionally not normalized.
 */
function sourceVersionRefFromEntry(
  entry: AtomEntry,
  ordinal: number,
  versionsUri: string,
): SourceVersionRef {
  const id = asOptionalString(entry.id);
  if (!id) {
    throw new SourceHistoryProtocolError(
      'SOURCE_VERSION_ID_MISSING',
      `Source-history entry ${ordinal} has no stable version id.`,
      ordinal,
    );
  }
  const contentLink = extractContentLink(entry, ordinal);
  const sourceUri = resolveAdtUri(contentLink.href, versionsUri);
  // Containment compares bare paths: a query on the versions feed must not
  // leak into the prefix and reject every resolved content link.
  const versionsPath = canonicalizeUriEncodingCase(
    adtBasePath(assertAdtUri(versionsUri)),
  );
  const containedSourceUri = canonicalizeUriEncodingCase(sourceUri);
  if (!containedSourceUri.startsWith(`${versionsPath}/`)) {
    throw new SourceHistoryProtocolError(
      'SOURCE_HISTORY_URI_UNSAFE',
      'Source-history content links must remain within their versions feed.',
      ordinal,
    );
  }
  return {
    id,
    ordinal,
    title: asOptionalString(entry.title),
    sourceUri,
    contentType: asOptionalString(contentLink.type),
    etag: asOptionalString(contentLink.etag),
    updatedAt: asOptionalString(entry.updated),
    author: authorName(entry.author),
    transports: extractEntryTransports(normalizeLinks(entry.link)),
  };
}

export function normalizeSourceVersionFeed(
  payload: unknown,
  versionsUri: string,
): SourceVersionRef[] {
  assertAdtUri(versionsUri);
  const wrapper = assertSourceVersionPayload(payload);
  const feed = assertSourceVersionFeed(wrapper.feed);
  const entries = readSourceVersionEntries(feed);
  return entries.map((entry, ordinal) =>
    sourceVersionRefFromEntry(entry, ordinal, versionsUri),
  );
}

export class SourceHistoryService {
  constructor(
    private readonly adt: AdtClientType,
    private readonly boundedSourceReader?: BoundedSourceReader,
  ) {}

  async listVersions(versionsUri: string): Promise<SourceVersionRef[]> {
    assertAdtUri(versionsUri);
    const feed = await this.adt.repository.sourceversions.list({ versionsUri });
    return normalizeSourceVersionFeed(feed, versionsUri);
  }

  readVersionSource(sourceUri: string): Promise<string> {
    try {
      assertAdtUri(sourceUri);
    } catch (error) {
      // Keep rejection semantics: callers await this contract uniformly.
      return Promise.reject(error);
    }
    return this.adt.repository.sourceversions.get({ sourceUri });
  }

  async readVersionSourceBounded(
    sourceUri: string,
    maxBytes: number,
    accept?: string,
  ): Promise<string> {
    assertAdtUri(sourceUri);
    if (!this.boundedSourceReader) {
      throw new Error('Bounded source reads are not configured.');
    }
    try {
      return await this.boundedSourceReader(sourceUri, maxBytes, accept);
    } catch (error) {
      if (error instanceof AdtResponseTooLargeError) {
        throw new SourceVersionTooLargeError(
          error.maxBytes,
          error.receivedBytes,
        );
      }
      throw error;
    }
  }
}

export function createSourceHistoryService(
  adt: AdtClientType,
  boundedSourceReader?: BoundedSourceReader,
): SourceHistoryService {
  return new SourceHistoryService(adt, boundedSourceReader);
}
