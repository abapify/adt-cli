import {
  adtBasePath,
  assertAdtUri,
  canonicalizeUriEncodingCase,
  isStrictChildOfBase,
  lastRawAdtPathSegment,
  repeatsBaseSegment,
  splitFirstSegment,
  stripTrailingSlashes,
  type SourceVersionRef,
} from '@abapify/adt-client';
import {
  classifyMetadataLoadFailure,
  errorChain,
  type ObjectSourceHistoryErrorCode,
} from './metadata-load-failure';

export { classifyMetadataLoadFailure } from './metadata-load-failure';
export type { ObjectSourceHistoryErrorCode } from './metadata-load-failure';
import type { AdkContext } from './base/context';
import { isAdkLoadedMetadataProvider } from './base/loaded-metadata';
import { getGlobalContext } from './base/global-context';
import { getEndpointForType, normalizeObjectName } from './base/registry';
import { createAdkFactory } from './factory';
import {
  AdkFunctionInclude,
  AdkFunctionModule,
} from './objects/repository/fugr';
import { resolveClassComponentOwnerName } from './objects/cts/transport-object-owner';
import { parseDmeeObjectName } from './objects/repository/dmee';
import { ddicUriSubtype } from './ddic-uri-subtype';
import {
  resolveTransportObjects,
  type ResolvedTransportObjects,
  type TransportObjectSelector,
} from './objects/cts';
import { hasDirectMetadataSnapshotEvidence } from './transport-object-identity';
import { buildEnhoObjectEntries } from './enho-object-entries';
import {
  dedupeRepositoryResolutions,
  type TransportObjectResolution,
} from './repository-resolution-dedupe';
import { compareText } from './text-compare';
import {
  deletedMetadataEntry,
  metadataSnapshotEntry,
  unavailableEntry,
} from './manifest-entry-builders';

export type TransportSourceChangeKind =
  | 'added'
  | 'modified'
  | 'deleted'
  | 'metadata-snapshot'
  | 'ambiguous'
  | 'unsupported'
  | 'failed';

export type SourceHistoryDiagnosticCode =
  | 'DELETED_SOURCE_BASE_UNAVAILABLE'
  | 'METADATA_SNAPSHOT_ACTIVE_HEAD'
  | 'OBJECT_METADATA_HTTP_ERROR'
  | 'OBJECT_METADATA_INVALID'
  | 'OBJECT_METADATA_LOAD_FAILED'
  | 'OBJECT_METADATA_NOT_FOUND'
  | 'OBJECT_METADATA_TRANSPORT_ERROR'
  | 'OBJECT_METADATA_UNAVAILABLE'
  | 'OBJECT_TYPE_UNSUPPORTED'
  | 'DOCU_SUBOBJECT_UNSUPPORTED'
  | 'DMC_MIGRATION_OBJECT_UNSUPPORTED'
  | 'WAPP_BSP_SUBOBJECT_UNSUPPORTED'
  | 'BSP_OBJECT_UNSUPPORTED'
  | 'ODATA_GATEWAY_OBJECT_UNSUPPORTED'
  | 'MIME_OBJECT_UNSUPPORTED'
  | 'OTR_TEXT_OBJECT_UNSUPPORTED'
  | 'TOBJ_MAINTENANCE_OBJECT_UNSUPPORTED'
  | 'DMEE_FORMAT_TREE_UNSUPPORTED'
  | 'VIEW_MAINTENANCE_OBJECT_UNSUPPORTED'
  | 'SAPSCRIPT_TEXT_OBJECT_UNSUPPORTED'
  | 'AUTH_GROUP_OBJECT_UNSUPPORTED'
  | 'WORKFLOW_OBJECT_UNSUPPORTED'
  | 'TRANSACTION_OBJECT_UNSUPPORTED'
  | 'AUTH_DEFAULT_OBJECT_UNSUPPORTED'
  | 'ENHO_SUBTYPE_UNSUPPORTED'
  | 'PACKAGE_BOUNDARY_UNSUPPORTED'
  | 'FUNC_SOURCE_OWNER_UNRESOLVED'
  | 'MESS_SOURCE_OWNER_UNRESOLVED'
  | 'REPS_SOURCE_OWNER_UNRESOLVED'
  | 'REPT_SOURCE_OWNER_UNRESOLVED'
  | 'REPOSITORY_OBJECT_SUBTYPE_CONFLICT'
  | 'SNOTE_CORRECTION_INSTRUCTION'
  | 'SNOTE_SAP_NOTE'
  | 'SOURCE_COMPONENT_CONFLICT'
  | 'SOURCE_COMPONENT_NOT_FOUND'
  | 'SOURCE_COMPONENT_SCOPE_DERIVED'
  | 'SOURCE_COMPONENTS_UNAVAILABLE'
  | 'SOURCE_COMPONENT_URI_UNSAFE'
  | 'SOURCE_COMPONENT_VERSIONS_UNAVAILABLE'
  | 'SOURCE_HISTORY_INTERVENING_VERSION'
  | 'SOURCE_HISTORY_ORDER_INVALID'
  | 'SOURCE_HISTORY_PROVENANCE_MISSING'
  | 'SOURCE_HISTORY_RETRIEVAL_FAILED'
  | 'SOURCE_HISTORY_SCOPE_VERSION_MISSING';

/** Structured identity evidence for one repository subtype contradiction. */
export interface RepositoryObjectSubtypeConflictDiagnosticDetails {
  /** Canonical main-type object identity, for example `R3TR/PROG/ZREPORT`. */
  readonly object: string;
  /** The two conflicting explicit subtypes in lexicographic order. */
  readonly subtypes: readonly [string, string];
}

export interface SourceHistoryDiagnostic {
  code: SourceHistoryDiagnosticCode;
  message: string;
  details?: RepositoryObjectSubtypeConflictDiagnosticDetails;
}

/** Narrow public diagnostic for contradictory repository subtype evidence. */
export interface RepositoryObjectSubtypeConflictDiagnostic extends SourceHistoryDiagnostic {
  code: 'REPOSITORY_OBJECT_SUBTYPE_CONFLICT';
  details: RepositoryObjectSubtypeConflictDiagnosticDetails;
}

/** Identify the public subtype-conflict diagnostic without trusting `message`. */
export function isRepositoryObjectSubtypeConflictDiagnostic(
  diagnostic: unknown,
): diagnostic is RepositoryObjectSubtypeConflictDiagnostic {
  if (typeof diagnostic !== 'object' || diagnostic === null) return false;
  if (
    !('code' in diagnostic) ||
    diagnostic.code !== 'REPOSITORY_OBJECT_SUBTYPE_CONFLICT' ||
    !('details' in diagnostic)
  ) {
    return false;
  }
  const details = diagnostic.details;
  if (typeof details !== 'object' || details === null) return false;
  if (
    !('object' in details) ||
    typeof details.object !== 'string' ||
    details.object.length === 0 ||
    !('subtypes' in details)
  ) {
    return false;
  }
  const subtypes = details.subtypes;
  return (
    Array.isArray(subtypes) &&
    subtypes.length === 2 &&
    typeof subtypes[0] === 'string' &&
    typeof subtypes[1] === 'string' &&
    subtypes[0] < subtypes[1]
  );
}

export type TransportSourceDiagnostic = SourceHistoryDiagnostic;

export interface ObjectSourceHistoryIdentity {
  name: string;
  type: string;
  packageName?: string;
}

export interface ListObjectSourceVersionsOptions {
  component?: string;
}

export type ObjectSourceVersionsComponent =
  | (TransportSourceManifestComponent & {
      versions: SourceVersionRef[];
      diagnostic?: never;
    })
  | (TransportSourceManifestComponent & {
      versions?: never;
      diagnostic: SourceHistoryDiagnostic;
    });

export interface ObjectSourceVersionsResult {
  object: ObjectSourceHistoryIdentity;
  components: ObjectSourceVersionsComponent[];
}

/** Stable public failure for errors that occur before a component result exists. */
export class ObjectSourceHistoryError extends Error {
  override readonly name = 'ObjectSourceHistoryError';

  constructor(
    readonly code: ObjectSourceHistoryErrorCode,
    message: string,
    readonly object: ObjectSourceHistoryIdentity,
    options?: { cause?: unknown },
  ) {
    super(message, options);
  }
}

export interface TransportSourceVersionSelection {
  changeKind: TransportSourceChangeKind;
  exact: boolean;
  base?: SourceVersionRef;
  head?: SourceVersionRef;
  diagnostic?: TransportSourceDiagnostic;
}

export interface TransportSourceManifestObject {
  pgmid: string;
  type: string;
  name: string;
  packageName?: string;
}

export interface TransportSourceManifestComponent {
  id: string;
  sourceUri?: string;
  versionsUri?: string;
}

export interface TransportSourceManifestEntry extends TransportSourceVersionSelection {
  object: TransportSourceManifestObject;
  repositoryObject?: TransportSourceManifestObject;
  component: TransportSourceManifestComponent;
  sourceTransport: string;
}

/**
 * A discovered source component proven absent at the requested scope
 * boundary. Deliberately distinct from a missing manifest entry, which only
 * means "not selected": absence evidence lets historical checkouts drop
 * files and saved selections a later transport created instead of carrying
 * them forward as unselected companions.
 */
export interface TransportSourceManifestAbsentComponent {
  object: TransportSourceManifestObject;
  /**
   * The repository owner when it differs from the CTS row — a class that
   * arrived as a method-level LIMU row reports absence on that raw row and
   * carries its R3TR CLAS owner here, mirroring manifest entries.
   */
  repositoryObject?: TransportSourceManifestObject;
  component: TransportSourceManifestComponent;
  sourceTransport: string;
  /** Why absence is proven at the scope boundary. */
  reason: 'created-after-scope';
}

export interface TransportObjectInventoryEntry {
  pgmid: string;
  type: string;
  name: string;
  wbtype?: string;
  uri?: string;
  objFunc: string;
  sourceTransport: string;
}

export type TransportInventoryResolution =
  | {
      outcome: 'resolved';
      object: TransportSourceManifestObject;
      sourceTransport: string;
      repositoryObject: TransportSourceManifestObject;
    }
  | {
      outcome: 'non-source';
      object: TransportSourceManifestObject;
      sourceTransport: string;
    }
  | {
      outcome: 'unresolved';
      object: TransportSourceManifestObject;
      sourceTransport: string;
      diagnostic: TransportSourceDiagnostic;
    };

export interface TransportSourceManifest {
  requestedTransports: string[];
  scopeTransports: string[];
  inventory: TransportObjectInventoryEntry[];
  /**
   * All CTS leaves, including those deduplicated to one repository owner.
   *
   * This intentionally covers every transport object in scope regardless of
   * the manifest selector: the selector gates which objects produce manifest
   * `entries`, but inventory/audit completeness evidence must reflect the
   * full CTS content so callers can see what was excluded or unresolved.
   */
  inventoryResolutions?: TransportInventoryResolution[];
  entries: TransportSourceManifestEntry[];
  /**
   * Components proven absent at the requested scope boundary. Omitted when
   * empty. Unlike a missing entry (which conflates "not selected" with "no
   * evidence"), each row proves the component did not exist at the boundary,
   * so callers may drop stale files and saved selections for it.
   */
  absentComponents?: TransportSourceManifestAbsentComponent[];
}

export interface BuildTransportSourceManifestOptions {
  selector?: TransportObjectSelector;
  concurrency?: number;
}

interface RuntimeLink {
  href?: unknown;
  rel?: unknown;
  type?: unknown;
}

interface DiscoveredComponent extends TransportSourceManifestComponent {
  diagnostic?: TransportSourceDiagnostic;
}

const VERSIONS_RELATION = 'http://www.sap.com/adt/relations/versions';
const DEFAULT_CONCURRENCY = 4;
const MAX_CONCURRENCY = 32;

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
const NON_SOURCE_CTS_OBJECT_KEYS = new Set([
  'R3TR/SUSK',
  'R3TR/TABU',
  'R3TR/CDAT',
  // VDAT (view maintenance data) and TDAT (customizing table contents) are
  // transported data rows; VARX is report-selection-variant runtime data.
  'R3TR/VDAT',
  'R3TR/TDAT',
  'LIMU/VARX',
  'LIMU/ADIR',
  // CORR/RELE marks the release of a transport request itself, never a
  // repository object row. CORR/MERG is the transport-merge control entry
  // created by transport merges: likewise request bookkeeping with no
  // repository source owner.
  'CORR/RELE',
  'CORR/MERG',
]);

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : undefined;
}

function asArray(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function uniqueStable(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const normalized = value.trim().toUpperCase();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

/**
 * Some CTS entries represent transported data, object-directory bookkeeping,
 * or SAP-maintained configuration rather than repository source. Even when a
 * separate opt-in data tool can serialize table contents, these rows have no
 * repository source owner in this source-boundary manifest.
 */
function isNonSourceCtsObject(reference: {
  pgmid: string;
  type: string;
}): boolean {
  return NON_SOURCE_CTS_OBJECT_KEYS.has(
    `${reference.pgmid.trim().toUpperCase()}/${reference.type.trim().toUpperCase()}`,
  );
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
 * ADT object sub-resource roots that may follow a sibling-self marker.
 * `./<object>/source/main` repeats the object and then names a sub-resource;
 * a subpath that is itself a plain name (an object literally named `source`
 * linked as `./source/main`) is the child-subpath form instead.
 */
const ADT_SUB_RESOURCE_ROOT =
  /^(?:source|includes|fmodules|fincludes)(?:\/|$)|^versions(?:\/|[?#]|$)/i;

/**
 * Sibling-self subpath check: the remainder starts with `/` and its path
 * names a known ADT sub-resource root.
 */
function isSiblingSubpath(remainder: string): boolean {
  return (
    remainder.startsWith('/') && ADT_SUB_RESOURCE_ROOT.test(remainder.slice(1))
  );
}

/**
 * How a validated relative href merges with its bare base path.
 *
 * - `sibling`: the RFC 3986 sibling-self form (`./<lastBaseSegment>/...`
 *   naming a sub-resource) — resolved against the bare base so the repeated
 *   object segment does not double.
 * - `child`: a child-subpath href — resolved against the base collection.
 *   This also covers a `./` marker repeating the base resource with a
 *   non-sub-resource subpath: `./source/main` on an object named `source`
 *   is that object's own source, resolving to `<object>/source/main`.
 * - `unsafe`: a bare sibling marker (`./<object>`, `./<object>?x=1`) that
 *   would resolve to the object resource itself or double it.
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
  // without a real subpath it names the object itself — reject it instead
  // of letting the child reading double the object segment.
  if (!remainder.startsWith('/') || remainder === '/') {
    return { kind: 'unsafe' };
  }
  if (isSiblingSubpath(remainder)) {
    return { kind: 'sibling', tail: `${baseSegment}${remainder}` };
  }
  return { kind: 'child' };
}

function resolveAdtRelativeUri(
  href: string,
  objectUri: string,
): string | undefined {
  try {
    const safeObjectUri = assertAdtUri(objectUri);
    if (href.startsWith('/')) return assertAdtUri(href);
    if (isUnsafeRelativeHref(href)) return undefined;
    const bareBasePath = adtBasePath(safeObjectUri);
    const merge = classifyRelativeHref(href, bareBasePath);
    if (merge.kind === 'unsafe') return undefined;
    // The sibling form resolves against the bare base (the repeated segment
    // replaces the base resource); the child form resolves against the base
    // collection (trailing slash).
    const mergeBase =
      merge.kind === 'sibling' ? bareBasePath : `${bareBasePath}/`;
    const mergedHref = merge.kind === 'sibling' ? merge.tail : href;
    const resolved = new URL(mergedHref, `https://adt.invalid${mergeBase}`);
    if (!isStrictChildOfBase(resolved.pathname, bareBasePath)) {
      return undefined;
    }
    return assertAdtUri(
      `${resolved.pathname}${resolved.search}${resolved.hash}`,
    );
  } catch {
    return undefined;
  }
}

function runtimeLinks(value: Record<string, unknown>): RuntimeLink[] {
  return [...asArray(value['link']), ...asArray(value['links'])]
    .map(asRecord)
    .filter((link): link is Record<string, unknown> => Boolean(link));
}

function discoverComponent(
  value: Record<string, unknown>,
  id: string,
  objectUri: string,
): DiscoveredComponent | undefined {
  const sourceHref = nonEmptyString(value['sourceUri']);
  if (!sourceHref) return undefined;

  const sourceUri = resolveAdtRelativeUri(sourceHref, objectUri);
  const versionsHref = runtimeLinks(value)
    .filter((link) => link.rel === VERSIONS_RELATION)
    .map((link) => nonEmptyString(link.href))
    .find((href): href is string => Boolean(href));
  const versionsUri = versionsHref
    ? resolveAdtRelativeUri(versionsHref, objectUri)
    : undefined;

  if (!sourceUri) {
    return {
      id,
      diagnostic: {
        code: 'SOURCE_COMPONENT_URI_UNSAFE',
        message: 'The source component exposes an unsafe ADT URI.',
      },
    };
  }
  if (versionsHref && !versionsUri) {
    return {
      id,
      diagnostic: {
        code: 'SOURCE_COMPONENT_URI_UNSAFE',
        message: 'The source component exposes an unsafe ADT URI.',
      },
    };
  }

  return {
    id,
    sourceUri,
    ...(versionsUri ? { versionsUri } : {}),
  };
}

const TEXT_POOL_PARTS = new Set(['symbols', 'selections', 'headings']);
const SOURCE_RELATION = 'http://www.sap.com/adt/relations/source';

function componentDiagnostic(
  id: string,
  code: TransportSourceDiagnostic['code'],
  message: string,
): DiscoveredComponent {
  return { id, diagnostic: { code, message } };
}

function sourceNotFoundComponent(id: string): DiscoveredComponent {
  return componentDiagnostic(
    id,
    'SOURCE_COMPONENT_NOT_FOUND',
    'The text-pool subobject exposes no usable source link.',
  );
}

function conflictingSourceComponent(id: string): DiscoveredComponent {
  return componentDiagnostic(
    id,
    'SOURCE_COMPONENT_CONFLICT',
    'The text-pool subobject exposes conflicting source links.',
  );
}

function unsafeSourceComponent(id: string): DiscoveredComponent {
  return componentDiagnostic(
    id,
    'SOURCE_COMPONENT_URI_UNSAFE',
    'The source component exposes an unsafe ADT URI.',
  );
}

/**
 * Resolve source-link spellings before dedupe. Vendor-media and HTML links may
 * use different relative/absolute URI forms for the same immutable resource;
 * distinct resolved targets remain conflicting evidence.
 */
function resolvedTextPoolSourceTargets(
  links: readonly RuntimeLink[],
  objectUri: string,
): { targets: string[]; unsafe: boolean } {
  const targets = new Set<string>();
  let unsafe = false;
  for (const link of links) {
    if (nonEmptyString(link.rel) !== SOURCE_RELATION) continue;
    const href = nonEmptyString(link.href);
    if (!href) continue;
    const resolved = resolveAdtRelativeUri(href, objectUri);
    if (!resolved) unsafe = true;
    else targets.add(canonicalizeUriEncodingCase(resolved));
  }
  return { targets: [...targets], unsafe };
}

function versionsLinkHrefs(links: readonly RuntimeLink[]): string[] {
  return [
    ...new Set(
      links
        .filter((link) => link.rel === VERSIONS_RELATION)
        .map((link) => nonEmptyString(link.href))
        .filter((href): href is string => Boolean(href)),
    ),
  ];
}

function objectResourceUri(objectUri: string): string | undefined {
  try {
    return stripTrailingSlashes(
      canonicalizeUriEncodingCase(assertAdtUri(objectUri)),
    );
  } catch {
    return undefined;
  }
}

function textPoolSourceDiagnostic(
  id: string,
  code: TransportSourceDiagnostic['code'],
  message: string,
): DiscoveredComponent {
  return componentDiagnostic(id, code, message);
}

function textPoolComponentId(
  value: Record<string, unknown>,
): string | undefined {
  const id = nonEmptyString(value['name'])?.toLowerCase();
  return id && TEXT_POOL_PARTS.has(id) ? id : undefined;
}

function discoverTextPoolComponent(
  value: Record<string, unknown>,
  objectUri: string,
): DiscoveredComponent | undefined {
  const id = textPoolComponentId(value);
  if (!id) return undefined;

  const links = runtimeLinks(value);
  const sourceTargets = resolvedTextPoolSourceTargets(links, objectUri);
  if (sourceTargets.unsafe) return unsafeSourceComponent(id);
  if (sourceTargets.targets.length > 1) {
    return conflictingSourceComponent(id);
  }
  if (sourceTargets.targets.length !== 1) {
    return sourceNotFoundComponent(id);
  }

  const canonicalSourceUri = sourceTargets.targets[0];
  const resourceUri = objectResourceUri(objectUri);
  const expectedSourceUri = resourceUri
    ? `${resourceUri}/source/${id}`
    : undefined;
  if (!canonicalSourceUri || canonicalSourceUri !== expectedSourceUri) {
    return unsafeSourceComponent(id);
  }

  const versionsHrefs = versionsLinkHrefs(links);
  const versionsUris = [
    ...new Set(
      versionsHrefs
        .map((href) => resolveAdtRelativeUri(href, objectUri))
        .map((uri) => (uri ? canonicalizeUriEncodingCase(uri) : undefined)),
    ),
  ];
  if (versionsUris.some((uri) => uri === undefined)) {
    return unsafeSourceComponent(id);
  }
  if (versionsUris.length > 1) {
    return textPoolSourceDiagnostic(
      id,
      'SOURCE_COMPONENT_VERSIONS_UNAVAILABLE',
      'The text-pool subobject exposes conflicting versions links.',
    );
  }
  const versionsUri = versionsUris[0];
  if (versionsUri && versionsUri !== `${expectedSourceUri}/versions`) {
    return unsafeSourceComponent(id);
  }
  return {
    id,
    sourceUri: canonicalSourceUri,
    ...(versionsUri ? { versionsUri } : {}),
  };
}

function discoverIncludeComponent(
  rawInclude: unknown,
  index: number,
  objectUri: string,
): DiscoveredComponent | undefined {
  const include = asRecord(rawInclude);
  if (!include) return undefined;
  const id =
    nonEmptyString(include['includeType']) ??
    nonEmptyString(include['name']) ??
    `include-${index + 1}`;
  return discoverComponent(include, id, objectUri);
}

function discoverIncludeComponents(
  metadata: Record<string, unknown>,
  objectUri: string,
): DiscoveredComponent[] {
  return asArray(metadata['include'])
    .map((rawInclude, index) =>
      discoverIncludeComponent(rawInclude, index, objectUri),
    )
    .filter(
      (component): component is DiscoveredComponent => component !== undefined,
    );
}

function discoverTextPoolComponents(
  metadata: Record<string, unknown>,
  objectUri: string,
): DiscoveredComponent[] {
  return asArray(metadata['subobject'])
    .map((rawSubobject) => {
      const subobject = asRecord(rawSubobject);
      return subobject
        ? discoverTextPoolComponent(subobject, objectUri)
        : undefined;
    })
    .filter(
      (component): component is DiscoveredComponent => component !== undefined,
    );
}

function compareComponents(
  left: DiscoveredComponent,
  right: DiscoveredComponent,
): number {
  return (
    compareText([left.id, right.id]) ||
    compareText([left.sourceUri ?? '', right.sourceUri ?? '']) ||
    compareText([left.versionsUri ?? '', right.versionsUri ?? ''])
  );
}

function componentIdentityKey(component: DiscoveredComponent): string {
  // Encode the tuple instead of concatenating URI strings; concatenation is ambiguous.
  return JSON.stringify([
    component.id,
    component.sourceUri ?? '',
    component.versionsUri ?? '',
  ]);
}

function dedupeComponents(
  candidates: readonly DiscoveredComponent[],
): DiscoveredComponent[] {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = componentIdentityKey(candidate);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function discoverSourceComponents(
  metadata: Record<string, unknown>,
  objectUri: string,
): DiscoveredComponent[] {
  const root = discoverComponent(metadata, 'main', objectUri);
  const candidates = [
    ...(root ? [root] : []),
    ...discoverIncludeComponents(metadata, objectUri),
    ...discoverTextPoolComponents(metadata, objectUri),
  ];
  candidates.sort(compareComponents);
  return dedupeComponents(candidates);
}

/**
 * Read the loaded ADT metadata document through the typed
 * {@link AdkLoadedMetadataProvider} contract. Both the schema-driven
 * `AdkObject` hierarchy and the lightweight CDS/RAP source models implement
 * it, so discovery never reaches into per-family private state or guesses
 * envelope keys. Models without the contract expose no usable metadata.
 */
function loadedMetadata(loaded: unknown): Record<string, unknown> | undefined {
  if (!isAdkLoadedMetadataProvider(loaded)) return undefined;
  return asRecord(loaded.metadataSnapshot());
}

function packageNameFrom(
  metadata: Record<string, unknown>,
): string | undefined {
  const packageRef = asRecord(metadata['packageRef']);
  return (
    nonEmptyString(packageRef?.['name']) ??
    nonEmptyString(metadata['packageName'])
  );
}

function normalizeSourceHistoryIdentity(identity: {
  objectName: string;
  objectType: string;
}): ObjectSourceHistoryIdentity {
  const type = identity.objectType.trim().toUpperCase();
  const requestedName = identity.objectName.trim().toUpperCase();
  const name = normalizeObjectName(requestedName, type)[0] ?? requestedName;
  return { name, type };
}

interface ObjectSourceDiscovery {
  object: ObjectSourceHistoryIdentity;
  components: DiscoveredComponent[];
}

function ensureObjectLoadable(
  modelRecord: Record<string, unknown> | undefined,
  object: ObjectSourceHistoryIdentity,
): () => unknown {
  // Metadata-only discovery: prefer a dedicated loadMetadata() when the
  // model exposes one (CDS/RAP source objects). The full load() also reads
  // source/main, which is redundant here and would fail the whole discovery
  // on a source error even though only the metadata document is needed.
  const loadMetadata = modelRecord?.['loadMetadata'];
  if (typeof loadMetadata === 'function') {
    return loadMetadata as () => unknown;
  }
  const load = modelRecord?.['load'];
  if (typeof load !== 'function') {
    throw new ObjectSourceHistoryError(
      'OBJECT_TYPE_UNSUPPORTED',
      'The repository object type has no loadable ADK model.',
      object,
    );
  }
  return load as () => unknown;
}

async function loadObjectModel(
  model: unknown,
  load: () => unknown,
  object: ObjectSourceHistoryIdentity,
): Promise<void> {
  try {
    await load.call(model);
  } catch (error) {
    const { code, detail } = classifyMetadataLoadFailure(error);
    throw new ObjectSourceHistoryError(
      code,
      `SAP ADT rejected repository object metadata retrieval (${detail}).`,
      object,
      { cause: error },
    );
  }
}

/**
 * A generic PROG metadata load may fail with HTTP 404 or 400 when the CTS
 * entry omitted the PROG/I workbench subtype — the object is really an ABAP
 * include. Such failures are recoverable: the caller can retry once against
 * the program/includes endpoint before surfacing the load failure. The
 * classified ObjectSourceHistoryError keeps the raw failure as its cause,
 * so the cause chain is walked for the status. Mirroring
 * classifyMetadataLoadFailure, the first numeric status in the chain is the
 * reported HTTP outcome — a nested 400/404 under a 500 must not trigger the
 * include retry.
 */
function isMetadataLoadRecoverable(error: unknown): boolean {
  for (const level of errorChain(error)) {
    const status = (level as { status?: unknown }).status;
    if (typeof status === 'number') {
      return status === 404 || status === 400;
    }
  }
  return false;
}

function ensureObjectMetadata(
  model: unknown,
  object: ObjectSourceHistoryIdentity,
): { metadata: Record<string, unknown>; objectUri: string } {
  const modelRecord = asRecord(model);
  const metadata = loadedMetadata(model);
  if (!metadata) {
    throw new ObjectSourceHistoryError(
      'OBJECT_METADATA_UNAVAILABLE',
      'The loaded object has no usable ADT metadata identity.',
      object,
    );
  }
  const objectUri = nonEmptyString(modelRecord?.['objectUri']);
  if (!objectUri) {
    throw new ObjectSourceHistoryError(
      'OBJECT_METADATA_UNAVAILABLE',
      'The loaded object has no usable ADT metadata identity.',
      object,
    );
  }
  try {
    // The object URI itself is the discovery base, not a relative link: it
    // only needs to be a safe server-relative ADT URI.
    assertAdtUri(objectUri);
  } catch {
    throw new ObjectSourceHistoryError(
      'OBJECT_METADATA_UNAVAILABLE',
      'The loaded object has no usable ADT metadata identity.',
      object,
    );
  }
  return { metadata, objectUri };
}

/**
 * Generic main types get one recoverable retry against the subtype endpoint
 * when the CTS row omitted the workbench subtype: a bare PROG may really be
 * an ABAP include (PROG/I), and a bare TABL may really be a DDIC structure
 * (TABL/DS) — both subtypes are distinct ADT endpoints. The retry fires only
 * on HTTP 404/400 (see isMetadataLoadRecoverable) and mutates the identity's
 * type to the resolved subtype when it fires.
 */
const GENERIC_TYPE_FALLBACK_SUBTYPES: Readonly<Record<string, string>> = {
  PROG: 'PROG/I',
  TABL: 'TABL/DS',
};

/** Subtype a generic main-type load retries once, or undefined when none. */
function fallbackSubtypeFor(type: string): string | undefined {
  return GENERIC_TYPE_FALLBACK_SUBTYPES[type.trim().toUpperCase()];
}

/**
 * Load the discovery model for an identity, falling back once to the generic
 * main type's subtype model when the bare main-type load fails recoverably
 * (HTTP 404/400): the CTS entry omitted the workbench subtype. Returns the
 * loaded model and mutates the identity's type to the resolved subtype when
 * the fallback fired.
 */
async function loadDiscoveryModel(
  object: ObjectSourceHistoryIdentity,
  ctx: AdkContext,
): Promise<unknown> {
  const model = createAdkFactory(ctx).get(object.name, object.type);
  const load = ensureObjectLoadable(asRecord(model), object);
  try {
    await loadObjectModel(model, load, object);
    return model;
  } catch (error) {
    // A generic main-type metadata load may fail with 404/400 when the CTS
    // entry omitted the workbench subtype — the object is really the
    // subtype (an ABAP include for PROG, a DDIC structure for TABL). Fall
    // back once to the subtype endpoint before surfacing the load failure.
    const subtype = fallbackSubtypeFor(object.type);
    if (subtype === undefined || !isMetadataLoadRecoverable(error)) {
      throw error;
    }
    const fallbackObject: ObjectSourceHistoryIdentity = {
      name: object.name,
      type: subtype,
    };
    const fallbackModel = createAdkFactory(ctx).get(
      fallbackObject.name,
      fallbackObject.type,
    );
    const fallbackLoad = ensureObjectLoadable(
      asRecord(fallbackModel),
      fallbackObject,
    );
    await loadObjectModel(fallbackModel, fallbackLoad, fallbackObject);
    object.type = subtype;
    return fallbackModel;
  }
}

async function discoverObjectSourceHistory(
  objectName: string,
  objectType: string,
  ctx: AdkContext,
  normalizeIdentity = true,
  functionGroupName?: string,
): Promise<ObjectSourceDiscovery> {
  const object = normalizeIdentity
    ? normalizeSourceHistoryIdentity({ objectName, objectType })
    : { name: objectName, type: objectType };
  let model: unknown;
  if (
    (object.type === 'FUGR/FF' || object.type === 'FUGR/I') &&
    functionGroupName
  ) {
    try {
      model =
        object.type === 'FUGR/I'
          ? await AdkFunctionInclude.get({
              groupName: functionGroupName,
              name: object.name,
              ctx,
            })
          : await AdkFunctionModule.get(functionGroupName, object.name, ctx);
    } catch (error) {
      // The GET targets the child under its group
      // (`functions/groups/<group>/fmodules/<module>` or
      // `functions/groups/<group>/includes/<include>`), so a 404 means the
      // child itself is missing from the group — classify it as the
      // child's own metadata failure, not a group-level one.
      const { code, detail } = classifyMetadataLoadFailure(error);
      throw new ObjectSourceHistoryError(
        code,
        `SAP ADT rejected repository object metadata retrieval (${detail}).`,
        object,
        { cause: error },
      );
    }
  } else {
    model = await loadDiscoveryModel(object, ctx);
  }

  const { metadata, objectUri } = ensureObjectMetadata(model, object);

  let packageName = packageNameFrom(metadata);
  // Function-module metadata has no top-level packageRef; inherit the
  // owning function group's package so the manifest entry stays scoped.
  if (!packageName && functionGroupName) {
    const fugrModel = createAdkFactory(ctx).get(functionGroupName, 'FUGR');
    const fugrLoad = ensureObjectLoadable(asRecord(fugrModel), {
      name: functionGroupName,
      type: 'FUGR',
    });
    await loadObjectModel(fugrModel, fugrLoad, {
      name: functionGroupName,
      type: 'FUGR',
    });
    const fugrMetadata = loadedMetadata(fugrModel);
    if (fugrMetadata) {
      packageName = packageNameFrom(fugrMetadata);
    }
  }
  const normalizedObject = {
    ...object,
    ...(packageName ? { packageName } : {}),
  };
  const components = discoverSourceComponents(metadata, objectUri);
  if (components.length === 0) {
    throw new ObjectSourceHistoryError(
      'SOURCE_COMPONENTS_UNAVAILABLE',
      'The object metadata exposes no source component.',
      normalizedObject,
    );
  }

  return { object: normalizedObject, components };
}

function normalizeConcurrency(value: number | undefined): number {
  if (value === undefined) return DEFAULT_CONCURRENCY;
  if (!Number.isFinite(value)) return DEFAULT_CONCURRENCY;
  return Math.max(1, Math.min(MAX_CONCURRENCY, Math.floor(value)));
}

async function mapOrdered<T, R>(
  values: readonly T[],
  concurrency: number,
  worker: (value: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let nextIndex = 0;
  const workers = Array.from(
    { length: Math.min(concurrency, values.length) },
    async () => {
      while (nextIndex < values.length) {
        const index = nextIndex;
        nextIndex += 1;
        const value = values[index];
        if (value !== undefined) results[index] = await worker(value);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

const metadataSnapshotObjectTypes = new Set([
  'DMEE',
  'DOMA',
  'DTEL',
  'ENHO',
  'HTTP',
  'MSAG',
  'PARA',
  'SICF',
  'SKTD',
  'SRVB',
  'SUSH',
  'SUSO',
  'TRAN',
  'TTYP',
]);

const directOnlyMetadataSnapshotTypes = new Set([
  'DMEE',
  'ENHO',
  'HTTP',
  'PARA',
  'SICF',
  'SKTD',
  'SRVB',
  'SUSH',
  'SUSO',
  'TRAN',
]);

/**
 * Read-only view of the snapshot-capable object-type policy. The backing set
 * stays private so one consumer cannot change manifest or flow behavior for
 * every other consumer by mutating the exported object.
 */
export const METADATA_SNAPSHOT_OBJECT_TYPES: ReadonlySet<string> =
  Object.freeze({
    get size() {
      return metadataSnapshotObjectTypes.size;
    },
    has: (value: string) => metadataSnapshotObjectTypes.has(value),
    entries: () => metadataSnapshotObjectTypes.entries(),
    keys: () => metadataSnapshotObjectTypes.keys(),
    values: () => metadataSnapshotObjectTypes.values(),
    forEach: (
      callbackfn: (
        value: string,
        value2: string,
        set: ReadonlySet<string>,
      ) => void,
      thisArg?: unknown,
    ) => {
      metadataSnapshotObjectTypes.forEach((value) => {
        callbackfn.call(thisArg, value, value, METADATA_SNAPSHOT_OBJECT_TYPES);
      });
    },
    [Symbol.iterator]: () => metadataSnapshotObjectTypes.values(),
  });

function mainObjectType(type: string): string {
  return type.trim().toUpperCase().split('/')[0] ?? '';
}

/**
 * Metadata snapshot eligibility is object-type policy plus row evidence.
 * PARA, SICF, HTTP, SUSH, SUSO, TRAN, DMEE, and ENHO are deliberately narrower than MSAG: no indirect
 * ownership evidence is validated for them, so only a direct same-type R3TR row
 * naming the same repository object may enter the active-head snapshot path.
 * ENHO additionally requires consistent ENHO/XHH subtype evidence. Other rows
 * fail closed through the ordinary unsupported/resolution diagnostics.
 */
function isMetadataSnapshotRow(
  original: TransportObjectReference,
  repository: RepositoryObjectReference,
): boolean {
  const repositoryMainType = mainObjectType(repository.type);
  if (!METADATA_SNAPSHOT_OBJECT_TYPES.has(repositoryMainType)) return false;
  if (!directOnlyMetadataSnapshotTypes.has(repositoryMainType)) return true;
  return hasDirectMetadataSnapshotEvidence(
    original,
    repository,
    repositoryMainType,
  );
}

function packageBoundaryEntry(
  object: TransportSourceManifestObject,
  sourceTransport: string,
): TransportSourceManifestEntry {
  return unavailableEntry(
    object,
    { id: 'object' },
    sourceTransport,
    'unsupported',
    {
      code: 'PACKAGE_BOUNDARY_UNSUPPORTED',
      message:
        'Package materialization requires package-boundary semantics and is not supported by metadata-only dictionary snapshots.',
    },
  );
}

function selectedRangeDiagnostic(
  ordered: readonly SourceVersionRef[],
  newestIndex: number,
  oldestIndex: number,
  scope: ReadonlySet<string>,
): TransportSourceDiagnostic | undefined {
  for (const candidate of ordered.slice(newestIndex, oldestIndex + 1)) {
    if (
      candidate.transports.some((transport) =>
        scope.has(transport.toUpperCase()),
      )
    ) {
      continue;
    }

    return candidate.transports.length === 0
      ? {
          code: 'SOURCE_HISTORY_PROVENANCE_MISSING',
          message:
            'A source version in the selected history range has no transport provenance.',
        }
      : {
          code: 'SOURCE_HISTORY_INTERVENING_VERSION',
          message:
            'An unrelated source version occurs between in-scope versions.',
        };
  }

  return undefined;
}

/**
 * Sibling-proven scope bounds used to derive boundaries for components whose
 * immutable feed carries no version attributed to the requested scope.
 * ADT version ids are the object-level version counter, so they are
 * comparable across component feeds of one repository object; SAP keys the
 * underlying VERSNO per include though, so timestamp bounds derived from the
 * feed's `<atom:updated>` values are the primary cross-component bound and
 * the numeric ids stay the synthetic-fixture fallback.
 */
export interface DerivedScopeBoundary {
  /** Newest in-scope version id proven by a sibling component (numeric fallback path). */
  headId?: string;
  /** Oldest in-scope version id proven by a sibling component (numeric fallback path). */
  baseId?: string;
  /**
   * Newest in-scope `updatedAt` epoch millisecond, present only when every
   * exact in-scope version carried a valid ISO-8601 timestamp.
   */
  newestInScopeMs?: number;
  /**
   * Oldest in-scope `updatedAt` epoch millisecond, present only when every
   * exact in-scope version carried a valid ISO-8601 timestamp.
   */
  oldestInScopeMs?: number;
}

function numericVersionId(id: string): number | undefined {
  if (!/^\d+$/.test(id)) return undefined;
  const value = Number.parseInt(id, 10);
  return Number.isSafeInteger(value) ? value : undefined;
}

function versionUpdatedAtMs(version: SourceVersionRef): number {
  return Date.parse(version.updatedAt ?? '');
}

function versionTouchesScope(
  version: SourceVersionRef,
  scope: ReadonlySet<string>,
): boolean {
  return version.transports.some((transport) =>
    scope.has(transport.toUpperCase()),
  );
}

/**
 * Describe the sibling provenance a derivation leaned on, preferring the
 * numeric version ids and falling back to the in-scope timestamp window.
 */
function derivedScopeBoundLabel(bounds: DerivedScopeBoundary): string {
  if (bounds.headId !== undefined && bounds.baseId !== undefined) {
    return `${bounds.baseId}..${bounds.headId}`;
  }
  const oldest = new Date(bounds.oldestInScopeMs ?? 0);
  const newest = new Date(bounds.newestInScopeMs ?? 0);
  return `${oldest.toISOString()}..${newest.toISOString()}`;
}

function derivedScopeSelection(
  head: SourceVersionRef,
  base: SourceVersionRef,
  bounds: DerivedScopeBoundary,
): TransportSourceVersionSelection {
  const derivedFrom = head.transports.length
    ? ` (transports: ${head.transports.join(', ')})`
    : '';
  return {
    changeKind: 'modified',
    exact: false,
    base,
    head,
    diagnostic: {
      code: 'SOURCE_COMPONENT_SCOPE_DERIVED',
      message: `No source version is attributed to the requested transport scope; boundaries are derived from sibling in-scope versions ${derivedScopeBoundLabel(bounds)}. Head version ${head.id}${derivedFrom} is outside the requested scope.`,
    },
  };
}

/**
 * Collect sibling-proven scope bounds from exact in-scope versions across
 * one repository object's component feeds (or across co-imported sibling
 * objects): numeric version-id bounds for the timestamp-less fallback and
 * `updatedAt` timestamp bounds for the primary cross-component derivation.
 * Returns undefined when neither bound family is usable.
 */
function siblingScopeBoundsFromVersions(
  versions: readonly SourceVersionRef[],
): DerivedScopeBoundary | undefined {
  if (versions.length === 0) return undefined;
  const boundary: DerivedScopeBoundary = {};
  const numericVersions = versions.flatMap((version) => {
    const numericId = numericVersionId(version.id);
    return numericId === undefined ? [] : [{ version, numericId }];
  });
  if (numericVersions.length === versions.length) {
    let newestNumeric = -1;
    let oldestNumeric = Number.MAX_SAFE_INTEGER;
    for (const { version, numericId } of numericVersions) {
      if (numericId > newestNumeric) {
        newestNumeric = numericId;
        boundary.headId = version.id;
      }
      if (numericId < oldestNumeric) {
        oldestNumeric = numericId;
        boundary.baseId = version.id;
      }
    }
  }
  const updatedAtMs = versions.map(versionUpdatedAtMs);
  if (updatedAtMs.every(Number.isFinite)) {
    boundary.newestInScopeMs = Math.max(...updatedAtMs);
    boundary.oldestInScopeMs = Math.min(...updatedAtMs);
  }
  return boundary.headId !== undefined || boundary.newestInScopeMs !== undefined
    ? boundary
    : undefined;
}

/**
 * Derive before/after boundaries for an in-scope-unchanged component from
 * immutable history: head is the newest feed version at or below the sibling
 * head bound, base the newest version at or below the sibling base bound.
 * Timestamp bounds from `<atom:updated>` are primary — SAP keys VERSNO per
 * include, so numeric ids only stay comparable for timestamp-less synthetic
 * fixtures. Returns undefined when no bound applies or no version satisfies
 * a bound — the caller then keeps the explicit scope-missing omission
 * instead of inventing coverage.
 */
function deriveScopeSelection(
  ordered: readonly SourceVersionRef[],
  bounds: DerivedScopeBoundary,
  scope: ReadonlySet<string>,
): TransportSourceVersionSelection | undefined {
  // `ordered` is already newest-first: ordinal 0 is the newest feed entry.
  const feedTimestamps = ordered.map(versionUpdatedAtMs);
  const newestInScopeMs = bounds.newestInScopeMs;
  const oldestInScopeMs = bounds.oldestInScopeMs;
  const datedTimestamps = feedTimestamps.filter(Number.isFinite);
  const allDated = datedTimestamps.length === feedTimestamps.length;
  const someDated = datedTimestamps.length > 0;
  if (
    newestInScopeMs !== undefined &&
    oldestInScopeMs !== undefined &&
    allDated
  ) {
    const head = ordered.find(
      (version) => versionUpdatedAtMs(version) <= newestInScopeMs,
    );
    // The base must PRECEDE the scope: a version stamped exactly at the
    // oldest in-scope timestamp cannot prove it was not the in-scope edit
    // itself, so a tie stays ambiguous instead of being materialized.
    const base = ordered.find(
      (version) => versionUpdatedAtMs(version) < oldestInScopeMs,
    );
    // An untouched sibling must resolve to ONE pre-scope version on both
    // boundaries: differing ids mean a foreign (out-of-scope) transport
    // edited this component inside the sibling window — never fabricate
    // that diff.
    if (!head || !base || head.id !== base.id) return undefined;
    return derivedScopeSelection(head, base, bounds);
  }
  // A partially dated feed cannot prove either boundary ordering: an undated
  // entry may sit anywhere among its dated neighbors, and the numeric
  // fallback below is only comparable across components for fully
  // timestamp-less synthetic fixtures.
  if (
    newestInScopeMs !== undefined &&
    oldestInScopeMs !== undefined &&
    someDated
  ) {
    return undefined;
  }
  const headBound = numericVersionId(bounds.headId ?? '');
  const baseBound = numericVersionId(bounds.baseId ?? '');
  if (headBound === undefined || baseBound === undefined) return undefined;
  const numeric = ordered.map((version) => ({
    version,
    numericId: numericVersionId(version.id),
  }));
  if (numeric.some(({ numericId }) => numericId === undefined)) {
    return undefined;
  }
  const headEntry = numeric.find(
    ({ numericId }) => numericId !== undefined && numericId <= headBound,
  );
  const head = headEntry?.version;
  let base = numeric.find(
    ({ numericId }) => numericId !== undefined && numericId < baseBound,
  )?.version;
  // A companion include created at version 00001 inside the scope pins the
  // sibling base bound to 1 while a pre-existing component also sits at
  // 00001: `numericId < 1` is unsatisfiable, so the pre-scope head doubles
  // as the base instead of falsely failing the derivation. The head must
  // sit exactly at the base bound — merely being outside the transport set
  // does not prove a foreign feed version preceded the scope.
  if (
    base === undefined &&
    head !== undefined &&
    headEntry?.numericId === baseBound &&
    !versionTouchesScope(head, scope)
  ) {
    base = head;
  }
  // An untouched sibling must resolve to ONE pre-scope version on both
  // boundaries: differing ids mean a foreign (out-of-scope) transport
  // edited this component inside the sibling bounds — never fabricate
  // that diff.
  if (!head || !base || head.id !== base.id) return undefined;
  return derivedScopeSelection(head, base, bounds);
}

/** A component whose version feed was fetched and scope-selected in pass one. */
interface DeferredComponentSelection {
  publicComponent: TransportSourceManifestComponent;
  versions: SourceVersionRef[];
  selection: TransportSourceVersionSelection;
}

/**
 * Per-component manifest outcome for one deferred component. `selected`
 * emits a manifest entry; `absent` records proven absence at the requested
 * scope boundary; `unselected` keeps the silent omission for feeds that
 * prove nothing either way (a missing entry stays "not selected", never
 * "proven absent").
 */
type ComponentSelectionResolution =
  | { kind: 'selected'; selection: TransportSourceVersionSelection }
  | { kind: 'absent'; reason: 'created-after-scope' }
  | { kind: 'unselected' };

/**
 * Class-companion includes whose every immutable version was first created
 * strictly after the sibling in-scope head bound did not exist during the
 * requested scope: omitting them is exact. `main` never qualifies — a
 * headless class must keep its explicit scope-missing omission.
 */
function companionIncludeCreatedAfterScope(
  versions: readonly SourceVersionRef[],
  newestInScopeMs: number,
): boolean {
  return (
    versions.length > 0 &&
    versions.every((version) => {
      const updatedAtMs = versionUpdatedAtMs(version);
      return Number.isFinite(updatedAtMs) && updatedAtMs > newestInScopeMs;
    })
  );
}

/**
 * Resolve the manifest outcome for one deferred component. Sibling
 * components that proved in-scope boundaries (`derived`) bound a retry for
 * scope-missing components of the same repository object. An untouched
 * empty companion include of a class resolves to `unselected` (silent
 * omission, no evidence either way), and a class companion include whose
 * every version postdates the sibling in-scope head resolves to `absent`:
 * the optional include did not exist during the requested scope and carries
 * no historical source, so it is reported as proven absence instead of a
 * bogus scope-missing omission. The `main` component and non-class objects
 * keep the fail-closed `SOURCE_HISTORY_SCOPE_VERSION_MISSING` omission so
 * the flow unavailable-main companion guard stays intact, and non-empty
 * feeds that violate the derived bounds stay explicit omissions.
 */
function resolveComponentSelection(
  candidate: DeferredComponentSelection,
  repositoryType: string,
  scopeTransportNumbers: readonly string[],
  isDeleted: boolean,
  derived: DerivedScopeBoundary | undefined,
): ComponentSelectionResolution {
  if (
    derived === undefined ||
    repositoryType === 'PROG/PX' ||
    repositoryType === 'CLAS/PX' ||
    candidate.selection.diagnostic?.code !==
      'SOURCE_HISTORY_SCOPE_VERSION_MISSING'
  ) {
    return { kind: 'selected', selection: candidate.selection };
  }
  // An empty feed with proven in-scope sibling boundaries is evidence the
  // optional companion include was never edited — not a scope gap, and not
  // proof of absence either: an unversioned companion may still exist. It
  // stays a silent "not selected" omission. `main` keeps an explicit
  // omission so a headless class can never materialize.
  if (
    repositoryType === 'CLAS' &&
    candidate.publicComponent.id !== 'main' &&
    candidate.versions.length === 0
  ) {
    return { kind: 'unselected' };
  }
  if (
    repositoryType === 'CLAS' &&
    candidate.publicComponent.id !== 'main' &&
    derived.newestInScopeMs !== undefined &&
    companionIncludeCreatedAfterScope(
      candidate.versions,
      derived.newestInScopeMs,
    )
  ) {
    // Every immutable version was first created strictly after the sibling
    // in-scope head bound: the component did not exist during the requested
    // scope. This is proven absence, reported as evidence instead of a
    // silent omission so historical checkouts can drop stale companions.
    return { kind: 'absent', reason: 'created-after-scope' };
  }
  return {
    kind: 'selected',
    selection: selectTransportSourceVersions(
      candidate.versions,
      scopeTransportNumbers,
      isDeleted,
      derived,
    ),
  };
}

/**
 * Select immutable before/after references using SAP's observed feed ordinal.
 */
export function selectTransportSourceVersions( // NOSONAR - SAP feed-order selection is inherently branch-heavy; will be refactored in follow-up
  versions: readonly SourceVersionRef[],
  scopeTransportNumbers: readonly string[],
  deleted = false,
  derived?: DerivedScopeBoundary,
): TransportSourceVersionSelection {
  const scope = new Set(
    scopeTransportNumbers.map((transport) => transport.toUpperCase()),
  );
  const ordinals = versions.map((version) => version.ordinal);
  if (
    ordinals.some((ordinal) => !Number.isSafeInteger(ordinal) || ordinal < 0) ||
    new Set(ordinals).size !== ordinals.length
  ) {
    return {
      changeKind: 'ambiguous',
      exact: false,
      diagnostic: {
        code: 'SOURCE_HISTORY_ORDER_INVALID',
        message: 'Source version ordinals do not define a unique feed order.',
      },
    };
  }

  const ordered = [...versions].sort(
    (left, right) => left.ordinal - right.ordinal,
  );
  const inScope = ordered
    .map((candidate, index) => ({ candidate, index }))
    .filter(({ candidate }) => versionTouchesScope(candidate, scope));

  if (deleted) {
    if (ordered.length === 0) {
      return {
        changeKind: 'unsupported',
        exact: false,
        diagnostic: {
          code: 'DELETED_SOURCE_BASE_UNAVAILABLE',
          message:
            'The deleted component has no recoverable historical source.',
        },
      };
    }
    const oldestInScope = inScope.at(-1);
    if (!oldestInScope) {
      return {
        changeKind: 'ambiguous',
        exact: false,
        diagnostic: {
          code: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
          message:
            'No source version is attributed to the requested transport scope.',
        },
      };
    }
    const base = ordered[oldestInScope.index + 1];
    const rangeDiagnostic = selectedRangeDiagnostic(
      ordered,
      inScope[0]!.index,
      oldestInScope.index,
      scope,
    );
    if (rangeDiagnostic) {
      return {
        changeKind: 'ambiguous',
        exact: false,
        ...(base ? { base } : {}),
        diagnostic: rangeDiagnostic,
      };
    }
    return base
      ? { changeKind: 'deleted', exact: true, base }
      : {
          changeKind: 'unsupported',
          exact: false,
          diagnostic: {
            code: 'DELETED_SOURCE_BASE_UNAVAILABLE',
            message:
              'The deleted component has no recoverable historical source.',
          },
        };
  }

  if (inScope.length === 0) {
    const derivedSelection = derived
      ? deriveScopeSelection(ordered, derived, scope)
      : undefined;
    if (derivedSelection) return derivedSelection;
    return {
      changeKind: 'ambiguous',
      exact: false,
      diagnostic: {
        code: 'SOURCE_HISTORY_SCOPE_VERSION_MISSING',
        message:
          'No source version is attributed to the requested transport scope.',
      },
    };
  }

  const newest = inScope[0];
  const oldest = inScope.at(-1);
  if (!newest || !oldest) {
    throw new Error('Unreachable source-history selection state.');
  }

  const head = newest.candidate;
  const base = ordered[oldest.index + 1];
  const rangeDiagnostic = selectedRangeDiagnostic(
    ordered,
    newest.index,
    oldest.index,
    scope,
  );
  if (rangeDiagnostic) {
    return {
      changeKind: 'ambiguous',
      exact: false,
      ...(base ? { base } : {}),
      head,
      diagnostic: rangeDiagnostic,
    };
  }

  return base
    ? { changeKind: 'modified', exact: true, base, head }
    : { changeKind: 'added', exact: true, head };
}

export type TransportObjectReference =
  ResolvedTransportObjects['objects'][number];

export interface RepositoryObjectReference {
  pgmid: string;
  type: string;
  name: string;
  isDeleted: boolean;
  functionGroupName?: string;
  sourceDiscovery?: ObjectSourceDiscovery;
  resolutionDiagnostic?: TransportSourceDiagnostic;
}

/** Decode one percent-encoded URI path segment into an upper-case name. */
function decodeUriSegment(encoded: string): string | undefined {
  try {
    const name = decodeURIComponent(encoded).trim().toUpperCase();
    return name || undefined;
  } catch {
    return undefined;
  }
}

function repositoryNameFromUri(
  uri: string | undefined,
  type: string,
): string | undefined {
  if (!uri) return undefined;
  const endpoint = getEndpointForType(type);
  if (!endpoint) return undefined;
  const prefix = `/sap/bc/adt/${endpoint}/`;
  if (!uri.startsWith(prefix)) return undefined;
  // Stop at the first path separator, query marker, or fragment so query
  // parameters (e.g. `?context=...`) never leak into the decoded name.
  const encodedName = uri.slice(prefix.length).split(/[/?#]/)[0];
  if (!encodedName) return undefined;
  return decodeUriSegment(encodedName);
}

const EMBEDDED_FUNCTION_INCLUDE_URI =
  /^\/sap\/bc\/adt\/functions\/groups\/[^/]+\/(?:includes|fmodules)\/[^/]+(?:[/?#]|$)/i;

function unresolvedRepsReference(
  reference: TransportObjectReference,
  diagnostic: TransportSourceDiagnostic,
): RepositoryObjectReference {
  return {
    pgmid: reference.pgmid.trim().toUpperCase(),
    type: reference.type.trim().toUpperCase(),
    name: reference.name.trim().toUpperCase(),
    isDeleted: reference.isDeleted,
    resolutionDiagnostic: diagnostic,
  };
}

/**
 * Explicit include identity evidence is authoritative even when the include
 * metadata load fails: keep the repository identity fail-closed instead of
 * dropping back to the LIMU leaf key, where a same-named program row could
 * hide contradictory subtype evidence.
 */
function unresolvedStandaloneIncludeReference(
  reference: TransportObjectReference,
  includeName: string,
  diagnostic: TransportSourceDiagnostic,
): RepositoryObjectReference {
  return {
    pgmid: 'R3TR',
    type: 'PROG/I',
    name: includeName,
    isDeleted: reference.isDeleted,
    resolutionDiagnostic: diagnostic,
  };
}

function unresolvedRepsOwnership(
  reference: TransportObjectReference,
  message = 'The LIMU/REPS leaf does not expose enough structural evidence to identify its source owner.',
): RepositoryObjectReference {
  return unresolvedRepsReference(reference, {
    code: 'REPS_SOURCE_OWNER_UNRESOLVED',
    message,
  });
}

// Some SAP releases expose a function-module change as R3TR/FUNC rather
// than LIMU/FUNC. The two valid URI shapes are the module leaf
// (`/fmodules/<fm>`, optionally with its source path) and the bare group
// (optionally with its source path). The module leaf names both the group
// and the module; a bare group names only the group, so the FUNC row's own
// name supplies the module under that group — unless the row's name is the
// group itself (observed for namespaced rows), which keeps the group as the
// CTS identity. Anything else carries no usable ownership evidence and
// fails closed.
const FUNCTION_MODULE_URI =
  /^\/sap\/bc\/adt\/functions\/groups\/([^/]+)\/fmodules\/([^/]+)(?:\/source\/main)?\/?$/i;
const FUNCTION_GROUP_URI =
  /^\/sap\/bc\/adt\/functions\/groups\/([^/]+)(?:\/source\/main)?\/?$/i;

/** A decoded SAP repository identifier: `/NS/NAME` or a plain `NAME`. */
const SAP_IDENTIFIER = /^(?:\/[A-Z0-9_]+\/)?[A-Z0-9_]+$/;

function validSapIdentifier(name: string | undefined): name is string {
  return name !== undefined && SAP_IDENTIFIER.test(name);
}

function resolveFuncGroupReference(
  reference: TransportObjectReference,
  rawType: string,
): RepositoryObjectReference | undefined {
  if (rawType !== 'FUNC') return undefined;
  const uri = reference.uri?.trim();
  if (!uri) return undefined;
  let validatedUri: string;
  try {
    validatedUri = assertAdtUri(uri);
  } catch {
    // An explicit but unsafe FUNC URI is contradictory evidence: never fall
    // through to the group main program or a quick search with it.
    return funcGroupOwnerUnresolved(reference);
  }
  return funcOwnerFromAdtUri(reference, validatedUri);
}

/** Resolve the FUNC owner from a validated ADT URI, failing closed on any
 * shape without clean function-group/module evidence. */
function funcOwnerFromAdtUri(
  reference: TransportObjectReference,
  validatedUri: string,
): RepositoryObjectReference {
  // Query and fragment tails never contribute to ownership matching.
  const path = validatedUri.replace(/[?#].*$/, '');
  const moduleMatch = FUNCTION_MODULE_URI.exec(path);
  if (moduleMatch) return funcModuleOwnerFromUri(reference, moduleMatch);
  const groupMatch = FUNCTION_GROUP_URI.exec(path);
  if (groupMatch) return funcGroupOwnerFromUri(reference, groupMatch);
  return funcGroupOwnerUnresolved(reference);
}

function funcModuleOwnerFromUri(
  reference: TransportObjectReference,
  match: RegExpExecArray,
): RepositoryObjectReference {
  const ownerName = match[1] ? decodeUriSegment(match[1]) : undefined;
  const moduleName = match[2] ? decodeUriSegment(match[2]) : undefined;
  // The /fmodules/ URI is authoritative: a module name that contradicts the
  // CTS leaf name is never re-resolved against the group main program or a
  // quick search.
  if (
    validSapIdentifier(ownerName) &&
    validSapIdentifier(moduleName) &&
    moduleName === reference.name.trim().toUpperCase()
  ) {
    return {
      pgmid: 'R3TR',
      type: 'FUGR/FF',
      name: moduleName,
      functionGroupName: ownerName,
      isDeleted: false,
    };
  }
  return funcGroupOwnerUnresolved(reference);
}

function funcGroupOwnerFromUri(
  reference: TransportObjectReference,
  match: RegExpExecArray,
): RepositoryObjectReference {
  const ownerName = match[1] ? decodeUriSegment(match[1]) : undefined;
  if (!validSapIdentifier(ownerName)) {
    return funcGroupOwnerUnresolved(reference);
  }
  // A group-only URI cannot name the module. When the CTS row's own name
  // differs from the URI's group, the row is the module leaf: resolve it
  // under the URI's group so source discovery reads the module's history
  // instead of materializing the whole function group. A row whose name
  // equals the URI's group keeps the group as its CTS identity (observed
  // for namespaced rows whose leaf name is the group itself).
  if (reference.name.trim().toUpperCase() !== ownerName.toUpperCase()) {
    return {
      pgmid: 'R3TR',
      type: 'FUGR/FF',
      name: reference.name.trim().toUpperCase(),
      functionGroupName: ownerName,
      isDeleted: false,
    };
  }
  return {
    pgmid: 'R3TR',
    type: 'FUGR',
    name: ownerName,
    isDeleted: false,
  };
}

function funcGroupOwnerNameFromSearch(
  result: Record<string, unknown>,
  functionName: string,
): string | undefined {
  // The quick-search response may nest references under `objectReferences`
  // or `mainObject`, or expose a top-level `objectReference`.
  const container =
    asRecord(result['objectReferences']) ?? asRecord(result['mainObject']);
  const raw = container?.['objectReference'] ?? result['objectReference'];
  const matches = (Array.isArray(raw) ? raw : [raw])
    .map(asRecord)
    .filter((item): item is Record<string, unknown> => Boolean(item));
  // Match by exact function-module name, then pick the first result whose
  // URI resolves to a FUGR owner. This avoids a same-named non-FUGR object
  // masking the valid function-group result when it appears earlier.
  return matches
    .filter(
      (item) =>
        nonEmptyString(item['name'])?.toUpperCase() ===
        functionName.trim().toUpperCase(),
    )
    .map((item) => funcGroupOwnerNameFromUri(item, functionName))
    .find((name): name is string => Boolean(name));
}

/** Extract a function-group owner from a search-result URI, rejecting any
 * unsafe URI so crafted search results cannot steer source discovery. */
function funcGroupOwnerNameFromUri(
  item: Record<string, unknown>,
  functionName: string,
): string | undefined {
  const uri = nonEmptyString(item['uri'])?.trim();
  if (!uri) return undefined;
  try {
    const path = assertAdtUri(uri).replace(/[?#].*$/, '');
    const moduleMatch = FUNCTION_MODULE_URI.exec(path);
    if (moduleMatch) {
      // A `/fmodules/<module>` URI must name the requested module itself:
      // a hit whose URI points at a different module must not steer
      // ownership even if its `name` field claims a match.
      const moduleName = moduleMatch[2]
        ? decodeUriSegment(moduleMatch[2])
        : undefined;
      if (moduleName !== functionName.trim().toUpperCase()) {
        return undefined;
      }
    }
    return repositoryNameFromUri(path, 'FUGR');
  } catch {
    return undefined;
  }
}

/** CTS wbtype values that still identify a FUNC row as a function module. */
const FUNC_OWNER_WBTYPES = new Set(['', 'FUNC', 'FUGR']);

/** The fail-closed diagnostic for a FUNC row whose owner stays unresolved. */
function funcGroupOwnerUnresolved(
  reference: TransportObjectReference,
): RepositoryObjectReference {
  return unresolvedRepsReference(reference, {
    code: 'FUNC_SOURCE_OWNER_UNRESOLVED',
    message:
      'Neither the function-module URI nor the ADT quick search identifies the owning function group for the FUNC row; the function module may be deleted from its group.',
  });
}

async function resolveFuncGroupBySearch(
  reference: TransportObjectReference,
  context: AdkContext,
): Promise<RepositoryObjectReference | undefined> {
  const pgmid = reference.pgmid.trim().toUpperCase();
  const wbtype = reference.wbtype?.trim().toUpperCase().split('/')[0];
  // SAP CTS transports emit FUNC rows with a missing, empty, or `FUNC`
  // wbtype, so the search itself confirms the function-group ownership.
  const searchable =
    reference.type.trim().toUpperCase() === 'FUNC' &&
    (pgmid === 'LIMU' || pgmid === 'R3TR') &&
    (wbtype === undefined || FUNC_OWNER_WBTYPES.has(wbtype));
  if (!searchable) return undefined;
  try {
    const result =
      (await context.client.adt.repository.informationsystem.search.quickSearch(
        // Function modules sharing a name prefix can exceed the default
        // result page; a wider window keeps the owning group in the page.
        { query: reference.name, maxResults: 50 },
      )) as Record<string, unknown>;
    const ownerName = funcGroupOwnerNameFromSearch(result, reference.name);
    if (!ownerName) return funcGroupOwnerUnresolved(reference);
    return {
      pgmid: 'R3TR',
      type: 'FUGR/FF',
      name: reference.name.trim().toUpperCase(),
      functionGroupName: ownerName,
      // Deleting a single LIMU/FUNC leaf leaves its function group alive, so
      // the resolved owner must never inherit the leaf's deletion flag.
      isDeleted: false,
    };
  } catch (error) {
    const abort = abortErrorInChain(error);
    if (abort !== undefined) throw abort;
    // A transport-level failure (HTTP status or network fault) must not be
    // masked as an unresolved owner: only an answered search without a
    // matching hit resolves to the fail-closed owner diagnostic.
    if (
      errorChain(error).some(
        (level) => typeof (level as { status?: unknown }).status === 'number',
      )
    ) {
      return unresolvedRepsReference(reference, {
        code: 'OBJECT_METADATA_HTTP_ERROR',
        message:
          'The ADT quick search for the owning function group failed; FUNC ownership could not be verified against SAP ADT.',
      });
    }
    return funcGroupOwnerUnresolved(reference);
  }
}

async function resolveStandaloneIncludeReference(
  reference: TransportObjectReference,
  includeName: string,
  context: AdkContext,
): Promise<RepositoryObjectReference> {
  const object: ObjectSourceHistoryIdentity = {
    name: includeName,
    type: 'PROG/I',
  };
  let metadata: Record<string, unknown>;
  let objectUri: string;
  try {
    const model = createAdkFactory(context).get(includeName, 'PROG/I');
    const load = ensureObjectLoadable(asRecord(model), object);
    await loadObjectModel(model, load, object);
    const loaded = ensureObjectMetadata(model, object);
    metadata = loaded.metadata;
    objectUri = loaded.objectUri;
  } catch (error) {
    if (error instanceof ObjectSourceHistoryError) {
      return unresolvedStandaloneIncludeReference(reference, includeName, {
        code: error.code,
        message: error.message,
      });
    }
    throw error;
  }

  const components = discoverSourceComponents(metadata, objectUri);
  if (components.length === 0) {
    return unresolvedStandaloneIncludeReference(reference, includeName, {
      code: 'SOURCE_COMPONENTS_UNAVAILABLE',
      message: 'The standalone include metadata exposes no source component.',
    });
  }
  const packageName = packageNameFrom(metadata);
  const sourceDiscovery: ObjectSourceDiscovery = {
    object: {
      name: includeName,
      type: 'PROG/I',
      ...(packageName ? { packageName } : {}),
    },
    components,
  };
  // A standalone include is its own repository object (R3TR PROG/I), matching
  // SAP TADIR and the abapGit LCL_OBJECT_PROG serializer. The ADT
  // `contextRef` on the include resource is only an IDE syntax-check hint (an
  // include can even be shared by several main programs), so it never
  // reassigns repository ownership: the include always owns its own source.
  return {
    pgmid: 'R3TR',
    type: 'PROG/I',
    name: includeName,
    isDeleted: reference.isDeleted,
    sourceDiscovery,
  };
}

/**
 * REPS ownership evidence, probed in order. Each candidate names the
 * repository type recoverable from the leaf URI plus the wbtype values that
 * allow falling back to the leaf name when no URI evidence exists.
 */
const REPS_OWNERSHIP_CANDIDATES: ReadonlyArray<{
  repoType: 'PROG/I' | 'PROG' | 'FUGR';
  nameFallbackWbtypes: ReadonlyArray<string>;
}> = [
  { repoType: 'PROG/I', nameFallbackWbtypes: ['PROG/I', 'INCL'] },
  { repoType: 'PROG', nameFallbackWbtypes: ['PROG/P', 'PROG/M', 'PROG/S'] },
  { repoType: 'FUGR', nameFallbackWbtypes: [] },
];

/**
 * Class-owned local includes already carry explicit class-owner evidence and
 * are handled by the generic LIMU owner resolution instead.
 */
function isClassOwnedRepsLeaf(
  reference: TransportObjectReference,
  wbtype: string | undefined,
  uri: string | undefined,
): boolean {
  return (
    Boolean(resolveClassComponentOwnerName(reference)) ||
    (wbtype?.split('/')[0] === 'CLAS' &&
      repositoryNameFromUri(uri, 'CLAS') !== undefined)
  );
}

/**
 * Embedded function-group include evidence on a LIMU/REPS leaf: an explicit
 * `/functions/groups/<group>/includes/<include>` (or `/fmodules/<module>`)
 * URI, or the `FUGR/I` workbench type. Either shape diverts the leaf from
 * the generic REPS owner candidates into the dedicated resolution below;
 * a bare URI-less REPS leaf without `FUGR/I` evidence never reaches it.
 */
function isEmbeddedFunctionInclude(
  wbtype: string | undefined,
  uri: string | undefined,
): boolean {
  return (
    (uri !== undefined && EMBEDDED_FUNCTION_INCLUDE_URI.test(uri)) ||
    wbtype === 'FUGR/I'
  );
}

/**
 * Strict embedded-include URI shape: the include leaf under its group,
 * optionally with its main source path. Mirrors `FUNCTION_MODULE_URI`.
 */
const FUNCTION_INCLUDE_URI =
  /^\/sap\/bc\/adt\/functions\/groups\/([^/]+)\/includes\/([^/]+)(?:\/source\/main)?\/?$/i;

/**
 * The resolved FUGR/I child owned by its `R3TR/FUGR/<group>` parent.
 * The CTS leaf's deletion flag propagates: a deleted include must go
 * through deleted-version selection instead of being emitted as a live
 * change (the function group itself stays alive either way).
 */
function funcIncludeOwner(
  reference: TransportObjectReference,
  groupName: string,
  includeName: string,
): RepositoryObjectReference {
  return {
    pgmid: 'R3TR',
    type: 'FUGR/I',
    name: includeName,
    functionGroupName: groupName,
    isDeleted: reference.isDeleted,
  };
}

function unresolvedFuncInclude(
  reference: TransportObjectReference,
  message: string,
): RepositoryObjectReference {
  return unresolvedRepsOwnership(reference, message);
}

/**
 * Resolve an embedded-include REPS leaf to `FUGR/I` under its owning group.
 * An explicit `/includes/<include>` URI is authoritative (the include
 * segment must name the leaf itself); a group-level URI corroborates the
 * group for a `FUGR/I` leaf; without any URI the group must be corroborated
 * by quick search. Every other shape — including a `/fmodules/<module>`
 * URI on a REPS leaf — stays fail-closed with
 * `REPS_SOURCE_OWNER_UNRESOLVED`.
 */
async function resolveEmbeddedFunctionInclude(
  reference: TransportObjectReference,
  wbtype: string | undefined,
  uri: string | undefined,
  context: AdkContext,
): Promise<RepositoryObjectReference> {
  if (uri !== undefined) {
    return funcIncludeOwnerFromUri(reference, wbtype, uri);
  }
  // URI-less FUGR/I leaf: the owning group must be corroborated by quick
  // search before the leaf materializes as an embedded include.
  const leafName = reference.name.trim().toUpperCase();
  const search = await funcIncludeGroupBySearch(reference, context);
  if (search.kind === 'http-error') {
    return unresolvedRepsReference(reference, {
      code: 'OBJECT_METADATA_HTTP_ERROR',
      message: search.message,
    });
  }
  if (search.kind === 'found') {
    return funcIncludeOwner(reference, search.groupName, leafName);
  }
  return unresolvedFuncInclude(
    reference,
    'The ADT quick search does not identify an owning function group for the FUGR/I leaf.',
  );
}

/** Resolve a FUGR/I leaf from its explicit ADT URI, failing closed. */
function funcIncludeOwnerFromUri(
  reference: TransportObjectReference,
  wbtype: string | undefined,
  uri: string,
): RepositoryObjectReference {
  let validatedUri: string;
  try {
    validatedUri = assertAdtUri(uri);
  } catch {
    // An explicit but unsafe URI is contradictory evidence: never fall
    // through to a quick search with it.
    return unresolvedFuncInclude(
      reference,
      'The function-group include URI is not a safe ADT path; the owning function group cannot be verified.',
    );
  }
  // Query and fragment tails never contribute to ownership matching.
  const path = validatedUri.replace(/[?#].*$/, '');
  return (
    funcIncludeOwnerFromIncludeUri(reference, path) ??
    funcIncludeOwnerFromGroupUri(reference, wbtype, path) ??
    unresolvedFuncInclude(
      reference,
      pathIdentifiesFunctionModule(path)
        ? 'A function-module URI on a REPS leaf does not identify an embedded function-group include.'
        : 'Neither an embedded-include URI nor a corroborated function-group URI identifies the owning function group for the FUGR/I leaf.',
    )
  );
}

function pathIdentifiesFunctionModule(path: string): boolean {
  // A `/fmodules/<module>` URI on a REPS leaf never resolves to the group
  // main program or an include: function modules travel as LIMU/FUNC
  // rows, so this shape stays fail-closed.
  return FUNCTION_MODULE_URI.test(path);
}

/**
 * Resolve from an explicit `/includes/<include>` URI. The include segment
 * is authoritative and must name the leaf itself; a mismatching include
 * URI is contradictory evidence and fails closed (returns a sentinel
 * unresolved reference via the `mismatch` outcome shape below).
 */
function funcIncludeOwnerFromIncludeUri(
  reference: TransportObjectReference,
  path: string,
): RepositoryObjectReference | undefined {
  const includeMatch = FUNCTION_INCLUDE_URI.exec(path);
  if (!includeMatch) return undefined;
  const leafName = reference.name.trim().toUpperCase();
  const ownerName = includeMatch[1]
    ? decodeUriSegment(includeMatch[1])
    : undefined;
  const includeName = includeMatch[2]
    ? decodeUriSegment(includeMatch[2])
    : undefined;
  if (
    validSapIdentifier(ownerName) &&
    validSapIdentifier(includeName) &&
    includeName === leafName
  ) {
    return funcIncludeOwner(reference, ownerName, includeName);
  }
  return unresolvedFuncInclude(
    reference,
    'The function-group include URI does not name the REPS leaf under a valid function group.',
  );
}

/** Resolve from a group-level URI corroborating a `FUGR/I` leaf. */
function funcIncludeOwnerFromGroupUri(
  reference: TransportObjectReference,
  wbtype: string | undefined,
  path: string,
): RepositoryObjectReference | undefined {
  if (wbtype !== 'FUGR/I') return undefined;
  const groupMatch = FUNCTION_GROUP_URI.exec(path);
  if (!groupMatch) return undefined;
  const leafName = reference.name.trim().toUpperCase();
  const ownerName = groupMatch[1] ? decodeUriSegment(groupMatch[1]) : undefined;
  if (validSapIdentifier(ownerName) && validSapIdentifier(leafName)) {
    return funcIncludeOwner(reference, ownerName, leafName);
  }
  return undefined;
}

/**
 * Extract a function-group owner from an `/includes/<include>` search-hit
 * URI. The include segment must name the requested include itself: a hit
 * pointing at a different include must not steer ownership even if its
 * `name` field claims a match. Returns `undefined` for non-include URIs.
 */
function funcIncludeGroupFromIncludeSearchUri(
  path: string,
  includeName: string,
): string | undefined {
  const includeMatch = FUNCTION_INCLUDE_URI.exec(path);
  if (!includeMatch) return undefined;
  const found = includeMatch[2] ? decodeUriSegment(includeMatch[2]) : undefined;
  if (found !== includeName.trim().toUpperCase()) return undefined;
  const group = includeMatch[1] ? decodeUriSegment(includeMatch[1]) : undefined;
  return validSapIdentifier(group) ? group : undefined;
}

/**
 * Extract a function-group owner from a bare group-level search-hit URI.
 * A group URI alone does not identify which include it corroborates, so
 * the hit's `name` field must match the requested include before the
 * group is accepted as evidence for that include.
 */
function funcIncludeGroupFromGroupSearchUri(
  item: Record<string, unknown>,
  path: string,
  includeName: string,
): string | undefined {
  const groupMatch = FUNCTION_GROUP_URI.exec(path);
  if (!groupMatch) return undefined;
  const hitName = nonEmptyString(item['name'])?.trim().toUpperCase();
  if (hitName !== includeName.trim().toUpperCase()) return undefined;
  const group = groupMatch[1] ? decodeUriSegment(groupMatch[1]) : undefined;
  return validSapIdentifier(group) ? group : undefined;
}

/** Extract a function-group owner from one quick-search include hit. */
function funcIncludeGroupFromSearchUri(
  item: Record<string, unknown>,
  includeName: string,
): string | undefined {
  const uri = nonEmptyString(item['uri'])?.trim();
  if (!uri) return undefined;
  try {
    const path = assertAdtUri(uri).replace(/[?#].*$/, '');
    return (
      funcIncludeGroupFromIncludeSearchUri(path, includeName) ??
      funcIncludeGroupFromGroupSearchUri(item, path, includeName)
    );
  } catch {
    return undefined;
  }
}

/** Outcome of corroborating a URI-less FUGR/I leaf through quick search. */
type FuncIncludeSearch =
  | { kind: 'found'; groupName: string }
  | { kind: 'not-found' }
  | { kind: 'http-error'; message: string };

/**
 * Corroborate the owning function group of a URI-less FUGR/I leaf through
 * the ADT quick search, mirroring the LIMU/FUNC search resolution. An
 * answered search without a corroborating hit is `not-found`; a
 * transport-level failure (HTTP status or network fault) is reported
 * separately so it is never masked as missing ownership evidence.
 */
/** Normalized quick-search hit records from a search response payload. */
function quickSearchRefs(
  result: Record<string, unknown>,
): Record<string, unknown>[] {
  const container =
    asRecord(result['objectReferences']) ?? asRecord(result['mainObject']);
  const raw = container?.['objectReference'] ?? result['objectReference'];
  return (Array.isArray(raw) ? raw : [raw])
    .map(asRecord)
    .filter((item): item is Record<string, unknown> => Boolean(item));
}

/** First corroborated group among hits naming the requested include. */
function funcIncludeGroupFromHits(
  matches: Record<string, unknown>[],
  includeName: string,
): string | undefined {
  const wanted = includeName.trim().toUpperCase();
  return matches
    .filter((item) => nonEmptyString(item['name'])?.toUpperCase() === wanted)
    .map((item) => funcIncludeGroupFromSearchUri(item, includeName))
    .find((name): name is string => Boolean(name));
}

async function funcIncludeGroupBySearch(
  reference: TransportObjectReference,
  context: AdkContext,
): Promise<FuncIncludeSearch> {
  try {
    const result =
      (await context.client.adt.repository.informationsystem.search.quickSearch(
        { query: reference.name, maxResults: 50 },
      )) as Record<string, unknown>;
    const groupName = funcIncludeGroupFromHits(
      quickSearchRefs(result),
      reference.name,
    );
    return groupName === undefined
      ? { kind: 'not-found' }
      : { kind: 'found', groupName };
  } catch (error) {
    const abort = abortErrorInChain(error);
    if (abort !== undefined) throw abort;
    // A failed request (HTTP status or statusless network/transport
    // fault) is not an answered empty search: never report it as
    // missing ownership evidence.
    return {
      kind: 'http-error',
      message:
        'The ADT quick search for the owning function group failed; FUGR/I ownership could not be verified against SAP ADT.',
    };
  }
}

function repsOwnerName(
  candidate: (typeof REPS_OWNERSHIP_CANDIDATES)[number],
  leafName: string,
  wbtype: string | undefined,
  uri: string | undefined,
): string | undefined {
  return (
    repositoryNameFromUri(uri, candidate.repoType) ??
    (wbtype !== undefined && candidate.nameFallbackWbtypes.includes(wbtype)
      ? leafName
      : undefined)
  );
}

/**
 * Resolve REPS only from explicit identity evidence. In particular, a missing
 * or generic URI-less REPS leaf is never mapped to a same-named program:
 * includes share that leaf type and would otherwise query the wrong endpoint.
 */
async function resolveRepsReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
  context: AdkContext,
): Promise<RepositoryObjectReference | undefined> {
  if (pgmid !== 'LIMU' || rawType !== 'REPS') return undefined;
  const leafName = reference.name.trim().toUpperCase();
  const wbtype = reference.wbtype?.trim().toUpperCase();
  const uri = reference.uri?.trim();

  if (isClassOwnedRepsLeaf(reference, wbtype, uri)) {
    return undefined;
  }

  if (isEmbeddedFunctionInclude(wbtype, uri)) {
    return resolveEmbeddedFunctionInclude(reference, wbtype, uri, context);
  }

  for (const candidate of REPS_OWNERSHIP_CANDIDATES) {
    const ownerName = repsOwnerName(candidate, leafName, wbtype, uri);
    if (!ownerName) continue;
    if (candidate.repoType === 'PROG/I') {
      return resolveStandaloneIncludeReference(reference, ownerName, context);
    }
    return {
      pgmid: 'R3TR',
      type: wbtype === 'PROG/P' ? 'PROG/P' : candidate.repoType,
      name: ownerName,
      isDeleted: reference.isDeleted,
    };
  }

  return unresolvedRepsOwnership(reference);
}

/** The outcome of verifying one candidate MSAG owner against live SAP ADT. */
type MessOwnerVerification =
  | { kind: 'verified'; owner: string; sourceDiscovery: ObjectSourceDiscovery }
  | { kind: 'missing' };

/**
 * Strict messageclass URI shape from SAP ADT discovery: the class resource
 * itself or one message subresource, optionally query-suffixed. The
 * `/longtext` and deeper subresource spellings do not identify a message and
 * stay outside this pattern.
 */
const MESSAGE_CLASS_URI_PATTERN =
  /^\/sap\/bc\/adt\/messageclass\/([^/]+)(?:\/messages\/(\d{3}))?\/?$/i;

/** A valid SAP `T100-ARBGB` message class name, optionally `/NS/`-prefixed. */
const MESSAGE_CLASS_OWNER_PATTERN = /^(?:\/[A-Z0-9_]+\/)?[A-Z0-9_]+$/;

function isMessOwnerName(name: string): boolean {
  return (
    name.length >= 1 &&
    name.length <= 20 &&
    MESSAGE_CLASS_OWNER_PATTERN.test(name)
  );
}

function messOwnerFromUri(
  uri: string | undefined,
): { owner: string; messageNumber?: string } | undefined {
  if (!uri) return undefined;
  const trimmed = uri.trim();
  try {
    // The messageclass URI reaches the authenticated adapter only as a safe
    // server-relative ADT path: traversal, encoded traversal, fragments and
    // backslashes are rejected before the owner segment is even decoded.
    assertAdtUri(trimmed);
  } catch {
    return undefined;
  }
  const match = MESSAGE_CLASS_URI_PATTERN.exec(trimmed.replace(/[?#].*$/, ''));
  const encodedOwner = match?.[1];
  if (!encodedOwner) return undefined;
  let owner: string;
  try {
    owner = decodeURIComponent(encodedOwner).trim().toUpperCase();
  } catch {
    return undefined;
  }
  if (!isMessOwnerName(owner)) return undefined;
  return { owner, ...(match[2] ? { messageNumber: match[2] } : {}) };
}

/**
 * Parse the composite `LIMU MESS` object name (`<ARBGB><MSGNR>`). SAP stores
 * the message class in `T100-ARBGB` (1..20 chars) and the message number in
 * `T100-MSGNR` (exactly 3 digits); fixed-width E071 keys pad the class with
 * trailing spaces between the 20-character field and the number. Spaces
 * inside the class name itself are invalid and reject the parse. Parsing
 * alone never resolves ownership — the parsed class must still pass an ADT
 * existence check.
 */
function messOwnerFromCompositeName(
  name: string,
): { owner: string; messageNumber: string } | undefined {
  const match = /^((?:\/[A-Z0-9_]+\/)?[A-Z0-9_]+)\s*(\d{3})$/.exec(
    name.trim().toUpperCase(),
  );
  const owner = match?.[1];
  if (!owner || owner.length > 20) return undefined;
  return { owner, messageNumber: match[2] ?? '' };
}

/** Whether the wbtype evidence agrees with messageclass ownership. */
function messWbtypeAllowsResolution(wbtype: string | undefined): boolean {
  const normalized = wbtype?.trim().toUpperCase() || undefined;
  const mainType = normalized?.split('/')[0];
  return mainType === undefined || mainType === 'MESS' || mainType === 'MSAG';
}

function messOwnerReference(owner: string): RepositoryObjectReference {
  return {
    pgmid: 'R3TR',
    type: 'MSAG',
    name: owner,
    // A deleted message leaf does not delete its owning message class,
    // so the owner object is never treated as deleted from this evidence.
    isDeleted: false,
  };
}

/**
 * Per-build memo of ADT-verified MSAG owner checks. Rows resolved inside one
 * manifest build share one in-flight verification, so a transport with many
 * message leaves loads the message class once. A verified or missing (404)
 * outcome stays cached for the build; a rejected verification (operational
 * failure, cancellation) is evicted so later rows in the same build retry.
 * Each build gets a fresh memo, so a later build observes a newly available
 * message class or a package move instead of replaying this build's result.
 */
type MessOwnerVerificationMemo = Map<string, Promise<MessOwnerVerification>>;

function memoizedMessOwnerVerification(
  memo: MessOwnerVerificationMemo,
  context: AdkContext,
  owner: string,
): Promise<MessOwnerVerification> {
  const cached = memo.get(owner);
  if (cached) return cached;
  const pending = verifyMessOwner(context, owner).catch((error: unknown) => {
    // Evict the rejected verification so later rows in this build retry;
    // rows already awaiting `pending` still observe its outcome.
    memo.delete(owner);
    throw error;
  });
  memo.set(owner, pending);
  return pending;
}

/** The first `AbortError` node in an error cause chain, if any. */
function abortErrorInChain(
  error: unknown,
): Record<string, unknown> | undefined {
  for (const level of errorChain(error)) {
    if ((level as { name?: unknown }).name === 'AbortError') return level;
  }
  return undefined;
}

/**
 * Classify a failed MSAG owner verification. Cancellation aborts (rethrown
 * unwrapped) and operational failures (HTTP 401/403/500, transport errors)
 * propagate as the classified `ObjectSourceHistoryError`; only a provably
 * absent or mismatched message class means "owner does not exist".
 */
function messOwnerVerificationFailure(error: unknown): MessOwnerVerification {
  const abort = abortErrorInChain(error);
  if (abort !== undefined) throw abort;
  if (!(error instanceof ObjectSourceHistoryError)) throw error;
  if (
    error.code === 'OBJECT_METADATA_NOT_FOUND' ||
    error.code === 'OBJECT_METADATA_UNAVAILABLE' ||
    // A loader that rejected the response as unusable or mismatched (e.g.
    // the MSAG metadata names a different class) leaves the ownership
    // unverified — the same fail-closed outcome as a missing class —
    // while HTTP and transport failures keep propagating.
    error.code === 'OBJECT_METADATA_INVALID'
  ) {
    return { kind: 'missing' };
  }
  throw error;
}

/**
 * Derive the source discovery for a verified MSAG owner from its loaded
 * metadata document.
 */
function messOwnerDiscovery(
  owner: string,
  metadata: Record<string, unknown>,
  objectUri: string,
): ObjectSourceDiscovery {
  const packageName = packageNameFrom(metadata);
  const components = discoverSourceComponents(metadata, objectUri);
  return {
    object: {
      name: owner,
      type: 'MSAG',
      ...(packageName ? { packageName } : {}),
    },
    // A message class is a metadata-only object: when the loaded metadata
    // exposes no source component, the verified metadata document itself is
    // the discovery evidence.
    components: components.length > 0 ? components : [{ id: 'metadata' }],
  };
}

/**
 * Verify a candidate MSAG owner against live SAP ADT metadata and derive its
 * source discovery from the loaded model. Throws on cancellation and
 * operational load failures so they are never masked as "owner unresolved";
 * a 404 or unusable/mismatched MSAG document resolves to `missing`.
 */
async function verifyMessOwner(
  context: AdkContext,
  owner: string,
): Promise<MessOwnerVerification> {
  const object: ObjectSourceHistoryIdentity = { name: owner, type: 'MSAG' };
  try {
    const model = createAdkFactory(context).get(owner, 'MSAG');
    const load = ensureObjectLoadable(asRecord(model), object);
    await loadObjectModel(model, load, object);
    const loaded = ensureObjectMetadata(model, object);
    const metadataName = nonEmptyString(loaded.metadata['name']);
    if (metadataName !== undefined && metadataName.toUpperCase() !== owner) {
      return { kind: 'missing' };
    }
    return {
      kind: 'verified',
      owner,
      sourceDiscovery: messOwnerDiscovery(
        owner,
        loaded.metadata,
        loaded.objectUri,
      ),
    };
  } catch (error) {
    return messOwnerVerificationFailure(error);
  }
}

/** The fail-closed diagnostic for a LIMU/MESS row without usable evidence. */
function failClosedMessReference(
  reference: TransportObjectReference,
): RepositoryObjectReference {
  return unresolvedRepsReference(reference, {
    code: 'MESS_SOURCE_OWNER_UNRESOLVED',
    message:
      'The LIMU/MESS row does not carry verifiable ownership evidence (a messageclass URI, or a composite message name confirmed by an ADT message-class lookup) to identify its owning message class; ownership is never inferred from an unverified composite message object name.',
  });
}

/**
 * Check a composite MESS name against the URI evidence: when the leaf name
 * parses as `<owner><msgnr>`, its class must match the URI owner, and a
 * `/messages/<msg_no>` leaf must carry the same number. A name that does not
 * parse carries no contradicted claim, so the URI evidence stands alone.
 */
function messNameAgreesWithUriOwner(
  parsed: { owner: string; messageNumber: string } | undefined,
  uriOwner: { owner: string; messageNumber?: string },
): boolean {
  if (!parsed) return true;
  if (parsed.owner !== uriOwner.owner) return false;
  return (
    uriOwner.messageNumber === undefined ||
    parsed.messageNumber === uriOwner.messageNumber
  );
}

/** Resolve LIMU/MESS ownership from messageclass URI evidence. */
function resolveMessFromUriEvidence(
  reference: TransportObjectReference,
  uriOwner: { owner: string; messageNumber?: string },
): RepositoryObjectReference {
  if (!messWbtypeAllowsResolution(reference.wbtype)) {
    return failClosedMessReference(reference);
  }
  if (
    !messNameAgreesWithUriOwner(
      messOwnerFromCompositeName(reference.name),
      uriOwner,
    )
  ) {
    return failClosedMessReference(reference);
  }
  return messOwnerReference(uriOwner.owner);
}

/**
 * Resolve LIMU/MESS ownership from the composite name, corroborated by an
 * ADT message-class metadata load before it is trusted. Operational load
 * failures surface as their classified diagnostic; cancellation aborts.
 */
async function resolveMessFromVerifiedName(
  reference: TransportObjectReference,
  context: AdkContext,
  messOwnerMemo: MessOwnerVerificationMemo,
): Promise<RepositoryObjectReference> {
  if (!messWbtypeAllowsResolution(reference.wbtype)) {
    return failClosedMessReference(reference);
  }
  const candidate = messOwnerFromCompositeName(reference.name);
  if (!candidate) return failClosedMessReference(reference);
  if (typeof context.client?.adt?.messageclass?.get !== 'function') {
    return failClosedMessReference(reference);
  }
  let verified: MessOwnerVerification;
  try {
    verified = await memoizedMessOwnerVerification(
      messOwnerMemo,
      context,
      candidate.owner,
    );
  } catch (error) {
    if (error instanceof ObjectSourceHistoryError) {
      return unresolvedRepsReference(reference, {
        code: error.code,
        message: error.message,
      });
    }
    throw error;
  }
  return verified.kind === 'verified'
    ? {
        ...messOwnerReference(verified.owner),
        sourceDiscovery: verified.sourceDiscovery,
      }
    : failClosedMessReference(reference);
}

/**
 * Resolve LIMU/MESS ownership from evidence that SAP itself corroborates:
 * either a safe URI under the messageclass endpoint (with an optional
 * `/messages/<msg_no>` leaf agreeing with the composite object name), or a
 * parsed composite `<ARBGB><MSGNR>` name confirmed by an ADT message-class
 * metadata load before it is trusted. Rows without such evidence fail closed
 * as typed unsupported through the existing resolution-diagnostic mechanism:
 * verification means "may infer", absence of verification still means
 * "do not infer".
 */
async function resolveMessReference(
  reference: TransportObjectReference,
  context: AdkContext,
  messOwnerMemo: MessOwnerVerificationMemo,
): Promise<RepositoryObjectReference> {
  const uriOwner = messOwnerFromUri(reference.uri);
  if (uriOwner) return resolveMessFromUriEvidence(reference, uriOwner);
  if (nonEmptyString(reference.uri?.trim())) {
    // A URI that does not name a messageclass resource contradicts
    // messageclass ownership; it is never mined for a prefix owner.
    return failClosedMessReference(reference);
  }
  return resolveMessFromVerifiedName(reference, context, messOwnerMemo);
}

function unresolvedReptOwnership(
  reference: TransportObjectReference,
  message: string,
): RepositoryObjectReference {
  return unresolvedRepsReference(reference, {
    code: 'REPT_SOURCE_OWNER_UNRESOLVED',
    message,
  });
}

function textelementsNameFromUri(
  uri: string | undefined,
  segment: 'programs' | 'classes',
): string | undefined {
  if (!uri) return undefined;
  const trimmed = uri.trim();
  const prefix = `/sap/bc/adt/textelements/${segment}/`;
  if (!trimmed.toLowerCase().startsWith(prefix)) return undefined;
  const afterPrefix = trimmed.slice(prefix.length).split(/[?#]/, 1)[0] ?? '';
  const encodedName = afterPrefix.endsWith('/')
    ? afterPrefix.slice(0, -1)
    : afterPrefix;
  if (!encodedName || encodedName.includes('/')) return undefined;
  try {
    return decodeURIComponent(encodedName).trim().toUpperCase() || undefined;
  } catch {
    return undefined;
  }
}

function isValidTextPoolOwnerName(name: string): boolean {
  return (
    /^[A-Z0-9_$]{1,30}$/.test(name) ||
    /^\/[A-Z0-9_]{1,10}\/[A-Z0-9_$]{1,30}$/.test(name)
  );
}

/**
 * Owning class of a LIMU/REPT class-pool leaf: either the direct class name
 * (at most 30 characters) or a padded class-pool CTS name ending in `CP` —
 * the 32-character form (`<class padded to 30 chars>CP`, e.g.
 * `ZCL_FOO=======================CP`) or the short `<valid class>=+CP` form.
 * The 32-character form is cross-checked through
 * {@link resolveClassComponentOwnerName}'s bounded CTS owner field (first 30
 * characters, trailing `=` filler trimmed). Any other suffix (`CM001`,
 * `CCDEF`, trailing `=` without `CP`, arbitrary tails) is malformed
 * class-pool evidence and fails closed.
 */
function classTextPoolOwnerFromLeaf(leafName: string): string | undefined {
  // The direct form must fit ABAP's 30-character class-name limit including
  // any namespace; a longer leaf is a CTS form (e.g. a 30-char namespaced
  // class + `CP`) and must reach the CP-strip + cross-check below instead.
  if (leafName.length <= 30 && isValidTextPoolOwnerName(leafName)) {
    return leafName;
  }
  if (!leafName.endsWith('CP')) return undefined;
  const withoutCp = leafName.slice(0, -2);
  const owner = withoutCp.replace(/=+$/, '');
  const hasPadding = owner.length < withoutCp.length;
  if (!hasPadding && leafName.length !== 32) return undefined;
  if (!isValidTextPoolOwnerName(owner)) return undefined;
  if (leafName.length === 32) {
    const paddedOwner = resolveClassComponentOwnerName({
      pgmid: 'LIMU',
      type: 'CINC',
      name: leafName,
      wbtype: 'CLAS/OCN',
    });
    if (paddedOwner !== owner) return undefined;
  }
  return owner;
}

/** Evidence shared by the program and class LIMU/REPT resolvers. */
interface ReptResolutionInput {
  reference: TransportObjectReference;
  leafName: string;
  wbtype: string | undefined;
  programUriName: string | undefined;
  classUriName: string | undefined;
  fail: (message: string) => RepositoryObjectReference;
}

/**
 * Fail when a present URI is not the owner's textelements resource, or when
 * it names a different owner than the resolved leaf evidence.
 */
function reptUriFailure(
  input: ReptResolutionInput,
  uriName: string | undefined,
  expectedName: string | undefined,
  ownerLabel: 'program' | 'class',
): RepositoryObjectReference | undefined {
  const leafLabel = ownerLabel === 'class' ? 'leaf class name' : 'leaf name';
  if (input.reference.uri && uriName === undefined) {
    return input.fail(
      `The LIMU/REPT URI is not a ${ownerLabel} textelements resource for the leaf name.`,
    );
  }
  if (
    uriName !== undefined &&
    expectedName !== undefined &&
    uriName !== expectedName
  ) {
    return input.fail(
      `The LIMU/REPT ${ownerLabel} textelements URI does not match the ${leafLabel}.`,
    );
  }
  return undefined;
}

/** Fail when a present wbtype contradicts textelements URI ownership evidence. */
function reptWbtypeContradictionFailure(
  input: ReptResolutionInput,
  expectedWbtype: string,
  ownerLabel: 'program' | 'class',
): RepositoryObjectReference | undefined {
  if (input.wbtype && input.wbtype !== expectedWbtype) {
    return input.fail(
      `The LIMU/REPT wbtype contradicts ${ownerLabel} textelements URI ownership evidence.`,
    );
  }
  return undefined;
}

/** Resolve a class text pool from CLAS/PX wbtype and/or classes URI evidence. */
function resolveClassReptReference(
  input: ReptResolutionInput,
): RepositoryObjectReference {
  const { leafName, wbtype, programUriName, classUriName, fail } = input;
  if (wbtype === 'PROG/PX' || programUriName !== undefined) {
    return fail(
      'The LIMU/REPT row carries conflicting program and class text-pool ownership evidence.',
    );
  }
  const className = classTextPoolOwnerFromLeaf(leafName);
  if (className === undefined) {
    return fail(
      'The LIMU/REPT leaf name is absent, invalid, or composite; only a direct class name or a padded class-pool (*===CP) name is supported.',
    );
  }
  const wbtypeFailure = reptWbtypeContradictionFailure(
    input,
    'CLAS/PX',
    'class',
  );
  if (wbtypeFailure) return wbtypeFailure;
  const uriFailure = reptUriFailure(input, classUriName, className, 'class');
  if (uriFailure) return uriFailure;
  return { pgmid: 'R3TR', type: 'CLAS/PX', name: className, isDeleted: false };
}

/** Resolve a program text pool from PROG/PX wbtype and/or programs URI evidence. */
function resolveProgramReptReference(
  input: ReptResolutionInput,
): RepositoryObjectReference {
  const { leafName, wbtype, programUriName, fail } = input;
  if (!isValidTextPoolOwnerName(leafName)) {
    return fail(
      'The LIMU/REPT leaf name is absent, invalid, or composite; composite parsing is intentionally unsupported.',
    );
  }
  const uriFailure = reptUriFailure(input, programUriName, leafName, 'program');
  if (uriFailure) return uriFailure;
  if (wbtype !== 'PROG/PX' && programUriName === undefined) {
    return fail(
      'The LIMU/REPT row does not carry explicit same-name PROG/PX ownership evidence.',
    );
  }
  const wbtypeFailure = reptWbtypeContradictionFailure(
    input,
    'PROG/PX',
    'program',
  );
  if (wbtypeFailure) return wbtypeFailure;
  return {
    pgmid: 'R3TR',
    type: 'PROG/PX',
    name: leafName,
    isDeleted: false,
  };
}

/**
 * Resolve program and class text pools only from explicit structural
 * evidence: a `PROG/PX`/`CLAS/PX` wbtype and/or the matching
 * `/sap/bc/adt/textelements/{programs,classes}/<name>` URI. Contradictory
 * evidence fails closed; bare or deleted rows never resolve, and derived
 * ownership is never inferred from the leaf name alone.
 */
function resolveReptReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
): RepositoryObjectReference | undefined {
  if (pgmid !== 'LIMU' || rawType !== 'REPT') return undefined;
  const wbtype = reference.wbtype?.trim().toUpperCase();
  const input: ReptResolutionInput = {
    reference,
    leafName: reference.name.trim().toUpperCase(),
    wbtype,
    programUriName: textelementsNameFromUri(reference.uri, 'programs'),
    classUriName: textelementsNameFromUri(reference.uri, 'classes'),
    fail: (message: string) => unresolvedReptOwnership(reference, message),
  };
  if (reference.isDeleted) {
    return input.fail(
      'Deleted LIMU/REPT rows have no validated historical text-pool boundary semantics.',
    );
  }
  if (wbtype?.split('/')[0] === 'FUGR') {
    return input.fail(
      'The LIMU/REPT row is not owned by a program or class text pool; function-group pools are outside this slice.',
    );
  }
  if (wbtype === 'CLAS/PX' || input.classUriName !== undefined) {
    return resolveClassReptReference(input);
  }
  if (wbtype?.split('/')[0] === 'CLAS') {
    return input.fail(
      'The LIMU/REPT row is not owned by a class text pool; only a CLAS/PX wbtype or a class textelements URI carries class-pool ownership evidence.',
    );
  }
  return resolveProgramReptReference(input);
}

/** Fail closed: DOCU keys are owner documentation parts, not independent objects. */
function resolveDocuReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
): RepositoryObjectReference | undefined {
  if ((pgmid !== 'LIMU' && pgmid !== 'R3TR') || rawType !== 'DOCU') {
    return undefined;
  }
  return unresolvedRepsReference(reference, {
    code: 'DOCU_SUBOBJECT_UNSUPPORTED',
    message:
      'The DOCU row is a documentation key, not an independent repository object. No owner-independent ADT DOCU source endpoint or generic owner mapping is evidenced, and owner documentation is not exposed by the supported serializers; ownership is never inferred from the composite object name.',
  });
}

/**
 * Fail closed: SAP S/4HANA migration cockpit (DMC) rows have no evidenced
 * source boundary. Neither SAP ADT nor `SAP/abap-file-formats` exposes a REST
 * resource or serialization for migration-object rules, translation objects,
 * variables, sender/recipient containers, the CNV_MC_TPM master entry, or the
 * family's "migration settings" rows (rule, translation-object, fixed-value,
 * and control-parameter settings), so they must never fall through to the
 * generic object model.
 *
 * Verified semantics (see docs/cts-boundaries/r3tr-rule-dmc.md): R3TR RULE is
 * "DMC: Definition and Implementation of a Rule" — an LTMOM migration-cockpit
 * rule definition, transported as a definition only (no mapping values). It is
 * NOT a DDIC object and NOT an alias of R3TR DRUL (DDIC Dependency Rule,
 * discovery category druldrl), even though discovery searches for "rule" hit
 * only the drul area; aliasing RULE rows to the DRUL handler would resolve DMC
 * rows to the wrong object family.
 *
 * The family's transport-settings siblings are verified with the same two
 * independent public TADIR compilations used for RULE (SAP/project-kernseife
 * `btp/db/data/kernseife.db-ObjectTypes.csv` and
 * https://sap-tips.fjourneau.net/2025/01/11/sap-technical-object-types/ —
 * identical short texts): RULC "DMC: Migration Settings of a Rule", TROC
 * "DMC: Migration Settings of a Translation Object", FVAC "DMC: Migration
 * Settings of a Fixed Value", FVAL "DMC: Definition and Standard Variant of a
 * Fixed Value", CNPC "DMC: Migration Settings of a Control Parameter". CNPA
 * ("DMC: Definition of a control parameter") and CNPC are distinct types —
 * the definition vs the migration settings of the same control parameter.
 */
const DMC_MIGRATION_OBJECT_TYPES = new Set([
  'RULE',
  'TROB',
  'VRBL',
  'CNTN',
  'MC02',
  'RCAL',
  'COBJ',
  'SREL',
  'CNPA',
  'MC01',
  'PROJ',
  'SPRJ',
  'RULC',
  'TROC',
  'FVAC',
  'FVAL',
  'CNPC',
]);

function resolveDmcMigrationReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
): RepositoryObjectReference | undefined {
  if (pgmid !== 'R3TR' || !DMC_MIGRATION_OBJECT_TYPES.has(rawType)) {
    return undefined;
  }
  return unresolvedRepsReference(reference, {
    code: 'DMC_MIGRATION_OBJECT_UNSUPPORTED',
    message:
      'The R3TR migration cockpit row (DMC rule, translation object, variable, container, runtime/calibration object, package or project container, CNV_MC_TPM master entry, or the family rule/translation-object/fixed-value/control-parameter migration-settings rows) has no evidenced source boundary: SAP ADT exposes no REST resource and abapGit has no serializer for DMC/LTMOM migration objects, so it cannot be materialized from source history.',
  });
}

/** Fail closed: an R3TR WAPA BSP application is a classic BSP / UI5 BSP
 * application container without an ADT source-history feed. Its LIMU/WAPP
 * page subobjects keep their dedicated subobject diagnostic. */
function resolveBspApplicationReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
): RepositoryObjectReference | undefined {
  if (pgmid !== 'R3TR' || rawType !== 'WAPA') return undefined;
  return unresolvedRepsReference(reference, {
    code: 'BSP_OBJECT_UNSUPPORTED',
    message:
      'The R3TR WAPA BSP application has no evidenced source boundary: SAP ADT exposes no BSP application source-history feed, so it cannot be materialized from source history. BSP page subobjects stay on the LIMU/WAPP subobject diagnostic.',
  });
}

/** Fail closed: SAP Gateway (SEGW OData V2 and OData V4 service-group
 * publishing) artifacts have no ADT source endpoints. */
const ODATA_GATEWAY_OBJECT_TYPES = new Set([
  'IWSV',
  'IWSG',
  'IWMO',
  'IWOM',
  'IWVB',
  'IWPR',
  'G4BA',
  'G4BS',
]);

function resolveOdataGatewayReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
): RepositoryObjectReference | undefined {
  if (pgmid !== 'R3TR' || !ODATA_GATEWAY_OBJECT_TYPES.has(rawType)) {
    return undefined;
  }
  return unresolvedRepsReference(reference, {
    code: 'ODATA_GATEWAY_OBJECT_UNSUPPORTED',
    message:
      'The R3TR SAP Gateway row (OData V2 SEGW service or OData V4 service-group publishing artifact) has no evidenced source boundary: SAP ADT exposes no REST resource for Gateway model or service artifacts, so it cannot be materialized from source history.',
  });
}

/** Fail closed: an R3TR SMIM MIME repository object is a binary/asset object
 * without an ADT source-history feed. */
function resolveMimeReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
): RepositoryObjectReference | undefined {
  if (pgmid !== 'R3TR' || rawType !== 'SMIM') return undefined;
  return unresolvedRepsReference(reference, {
    code: 'MIME_OBJECT_UNSUPPORTED',
    message:
      'The R3TR SMIM MIME repository object is a binary/asset object without an ADT source-history feed, so it cannot be materialized from source history.',
  });
}

/** Fail closed: Online Text Repository concept/long-text rows have no ADT
 * source endpoints. */
function resolveOtrTextReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
): RepositoryObjectReference | undefined {
  const isOtrRow =
    (pgmid === 'R3TR' && (rawType === 'SOTR' || rawType === 'SOTS')) ||
    (pgmid === 'LIMU' && rawType === 'SOTT');
  if (!isOtrRow) return undefined;
  return unresolvedRepsReference(reference, {
    code: 'OTR_TEXT_OBJECT_UNSUPPORTED',
    message:
      'The Online Text Repository concept or long-text row has no evidenced source boundary: SAP ADT exposes no REST resource for OTR concepts or texts, so it cannot be materialized from source history.',
  });
}

/** Fail closed: an R3TR TOBJ logical transport/maintenance object definition
 * (OBJH/OBJS) has no ADT endpoint. */
function resolveTobjReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
): RepositoryObjectReference | undefined {
  if (pgmid !== 'R3TR' || rawType !== 'TOBJ') return undefined;
  return unresolvedRepsReference(reference, {
    code: 'TOBJ_MAINTENANCE_OBJECT_UNSUPPORTED',
    message:
      'The R3TR TOBJ logical transport/maintenance object definition (OBJH/OBJS) has no ADT endpoint, so it cannot be materialized from source history.',
  });
}

/** Resolve an R3TR DMEE format tree through the standard OData download.
 *
 * A valid name (four-character tree type plus tree id) resolves to the
 * active-head snapshot path with a single `xml` component and no immutable
 * source versions: the OData service has no version history, so flow
 * materializes the live tree at head exactly like the other metadata
 * snapshots. The pre-supplied source discovery is deliberate — DMEE has no
 * ADT discovery document to load identity/package evidence from. A
 * malformed name fails closed with the bounded unsupported diagnostic. */
function resolveDmeeReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
): RepositoryObjectReference | undefined {
  if (pgmid !== 'R3TR' || rawType !== 'DMEE') return undefined;
  const name = reference.name.trim().toUpperCase();
  if (!parseDmeeObjectName(name)) {
    return unresolvedRepsReference(reference, {
      code: 'DMEE_FORMAT_TREE_UNSUPPORTED',
      message:
        'The R3TR DMEE object name does not split into a four-character tree type and a tree id, so it cannot be materialized from source history.',
    });
  }
  return {
    pgmid,
    type: 'DMEE',
    name,
    isDeleted: reference.isDeleted,
    sourceDiscovery: {
      object: { name, type: 'DMEE' },
      components: [{ id: 'xml' }],
    },
  };
}

/** Fail closed: an R3TR SVIM view-maintenance object has no ADT endpoint.
 * The row stays on the repository unresolved path (it is not transport data),
 * so consumers see an explicit unsupported diagnostic instead of a silent
 * non-source classification. */
function resolveViewMaintenanceReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
): RepositoryObjectReference | undefined {
  if (pgmid !== 'R3TR' || rawType !== 'SVIM') return undefined;
  return unresolvedRepsReference(reference, {
    code: 'VIEW_MAINTENANCE_OBJECT_UNSUPPORTED',
    message:
      'The R3TR SVIM view-maintenance object has no ADT endpoint, so it cannot be materialized from source history.',
  });
}

/** Fail closed: an R3TR TEXT SAPscript text object has no ADT endpoint. */
function resolveSapscriptTextReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
): RepositoryObjectReference | undefined {
  if (pgmid !== 'R3TR' || rawType !== 'TEXT') return undefined;
  return unresolvedRepsReference(reference, {
    code: 'SAPSCRIPT_TEXT_OBJECT_UNSUPPORTED',
    message:
      'The R3TR TEXT SAPscript text object has no ADT endpoint, so it cannot be materialized from source history.',
  });
}

/** Fail closed: an R3TR SUCU authorization group has no ADT endpoint. */
function resolveAuthGroupReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
): RepositoryObjectReference | undefined {
  if (pgmid !== 'R3TR' || rawType !== 'SUCU') return undefined;
  return unresolvedRepsReference(reference, {
    code: 'AUTH_GROUP_OBJECT_UNSUPPORTED',
    message:
      'The R3TR SUCU authorization group has no ADT endpoint, so it cannot be materialized from source history.',
  });
}

/** Fail closed: an R3TR PDWS workflow object has no ADT endpoint. */
function resolveWorkflowReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
): RepositoryObjectReference | undefined {
  if (pgmid !== 'R3TR' || rawType !== 'PDWS') return undefined;
  return unresolvedRepsReference(reference, {
    code: 'WORKFLOW_OBJECT_UNSUPPORTED',
    message:
      'The R3TR PDWS workflow object has no ADT endpoint, so it cannot be materialized from source history.',
  });
}

/**
 * Fail closed: a DDIC LIMU row whose explicit URI or workbench subtype is
 * unsafe or contradicts its CTS identity is never silently re-resolved from
 * the bare leaf name — the row keeps its CTS identity with a diagnostic.
 */
function ddicLimuOwnerUnresolved(
  reference: TransportObjectReference,
  reason: string,
): RepositoryObjectReference {
  return unresolvedRepsReference(reference, {
    code: 'OBJECT_TYPE_UNSUPPORTED',
    message: `The LIMU DDIC row cannot be resolved to its repository owner: ${reason} Fail closed instead of falling back to the bare CTS name.`,
  });
}

/** The DDIC URI collection prefix per LIMU type. TABD accepts both the table
 * and the structure collection; TABT additionally accepts the technical
 * settings collection. */
const DDIC_LIMU_URI_PREFIXES = new Map<string, readonly string[]>([
  ['DOMD', ['/sap/bc/adt/ddic/domains/']],
  ['DTED', ['/sap/bc/adt/ddic/dataelements/']],
  ['TABD', ['/sap/bc/adt/ddic/tables/', '/sap/bc/adt/ddic/structures/']],
  ['TABT', ['/sap/bc/adt/ddic/tables/', '/sap/bc/adt/ddic/db/settings/']],
]);

/** The TABL subtype implied by a DDIC URI collection: tables → `TABL/DT`,
 * structures → `TABL/DS`; the technical-settings collection implies none. */

/** Workbench subtypes a LIMU DDIC row may carry. Contradictory values fail
 * closed instead of guessing. */
const DDIC_LIMU_WBTYPES = new Map<string, readonly string[]>([
  ['DOMD', ['DOMA', 'DOMD']],
  ['DTED', ['DTEL', 'DTED']],
  ['TABD', ['TABL', 'TABD', 'TABL/DT', 'TABL/DS']],
  ['TABT', ['TABL', 'TABT', 'TABL/DT']],
]);

/** The R3TR repository subtype a LIMU DDIC leaf resolves to. A specific
 * `TABL/DT`/`TABL/DS` workbench subtype wins; otherwise the URI collection
 * decides, and absent both the bare `TABL` owner is used. */
function ddicLimuRepositoryType(
  rawType: string,
  wbtype: string | undefined,
  uriPath: string | undefined,
): string {
  if (rawType === 'DOMD') return 'DOMA';
  if (rawType === 'DTED') return 'DTEL';
  if (wbtype === 'TABL/DT' || wbtype === 'TABL/DS') return wbtype;
  return (uriPath ? ddicUriSubtype(uriPath) : undefined) ?? 'TABL';
}

/** A decoded SAP DDIC identifier: a plain or `/NS/`-namespaced name whose
 * total length stays within the 30-character `DD01L`/`DD04L`/`DD02L` name
 * limit — the limit covers the namespace prefix too. */
function validDdicLeafName(normalizedName: string): boolean {
  return validSapIdentifier(normalizedName) && normalizedName.length <= 30;
}

interface DdicLimuUriEvidence {
  ok: true;
  path: string;
}
interface DdicLimuUriContradiction {
  ok: false;
  reason: string;
}

/** Validate an explicit DDIC leaf URI: it must be a safe ADT URI that
 * addresses the row type's DDIC collection and names the CTS object. */
function ddicLimuUriEvidence(
  reference: TransportObjectReference,
  rawType: string,
  normalizedName: string,
): DdicLimuUriEvidence | DdicLimuUriContradiction {
  let validatedUri: string;
  try {
    validatedUri = assertAdtUri(reference.uri?.trim() ?? '');
  } catch {
    return {
      ok: false,
      reason: 'The explicit URI is not a safe ADT resource URI.',
    };
  }
  const path = validatedUri.replace(/[?#].*$/, '');
  const prefix = DDIC_LIMU_URI_PREFIXES.get(rawType)?.find((candidate) =>
    path.startsWith(candidate),
  );
  if (!prefix) {
    return {
      ok: false,
      reason:
        'The explicit URI does not address the DDIC collection for this row type.',
    };
  }
  const uriName = decodeUriSegment(path.slice(prefix.length).split(/[/?#]/)[0]);
  if (uriName !== normalizedName) {
    return {
      ok: false,
      reason: 'The explicit URI names a different object than the CTS row.',
    };
  }
  return { ok: true, path };
}

/**
 * Resolve LIMU DDIC leaf rows (DOMD, DTED, TABD, TABT) to their R3TR
 * repository owners (DOMA, DTEL, TABL). Explicit URIs are validated with
 * `assertAdtUri` and must agree with the CTS name; contradictory or unsafe
 * evidence fails closed with a diagnostic instead of falling back to the
 * bare leaf name. Leaf rows never carry deletion evidence for their whole
 * repository owner, so `isDeleted` stays false.
 */
function resolveDdicLimuReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
): RepositoryObjectReference | undefined {
  if (pgmid !== 'LIMU' || DDIC_LIMU_URI_PREFIXES.get(rawType) === undefined) {
    return undefined;
  }
  const normalizedName = reference.name.trim().toUpperCase();
  if (!validDdicLeafName(normalizedName)) {
    return ddicLimuOwnerUnresolved(
      reference,
      'The CTS leaf name is not a valid DDIC identifier.',
    );
  }
  const wbtype = reference.wbtype?.trim().toUpperCase() || undefined;
  const allowedWbtypes = DDIC_LIMU_WBTYPES.get(rawType) ?? [];
  if (wbtype !== undefined && !allowedWbtypes.includes(wbtype)) {
    return ddicLimuOwnerUnresolved(
      reference,
      `The workbench subtype ${wbtype} contradicts the ${rawType} row.`,
    );
  }
  let uriPath: string | undefined;
  if (reference.uri?.trim()) {
    const evidence = ddicLimuUriEvidence(reference, rawType, normalizedName);
    if (!evidence.ok)
      return ddicLimuOwnerUnresolved(reference, evidence.reason);
    const uriSubtype = ddicUriSubtype(evidence.path);
    const contradicts =
      uriSubtype !== undefined &&
      wbtype !== undefined &&
      wbtype !== 'TABL' &&
      wbtype !== rawType &&
      wbtype !== uriSubtype;
    if (contradicts) {
      return ddicLimuOwnerUnresolved(
        reference,
        `The workbench subtype ${wbtype} contradicts the URI collection.`,
      );
    }
    uriPath = evidence.path;
  }
  return {
    pgmid: 'R3TR',
    type: ddicLimuRepositoryType(rawType, wbtype, uriPath),
    name: normalizedName,
    isDeleted: false,
  };
}

/**
 * Fail closed: LIMU/WAPP rows name a BSP page or UI5 repository file inside
 * an R3TR WAPA BSP application. No ADT REST resource exposes WAPA
 * applications or their page subobjects, so the subobject is typed
 * unsupported instead of guessing an owner boundary.
 */
function resolveWappSubobjectReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
): RepositoryObjectReference | undefined {
  if (pgmid !== 'LIMU' || rawType !== 'WAPP') return undefined;
  return unresolvedRepsReference(reference, {
    code: 'WAPP_BSP_SUBOBJECT_UNSUPPORTED',
    message:
      'The LIMU/WAPP row is a BSP page or UI5 repository file subobject of an R3TR WAPA BSP application. SAP ADT exposes no WAPA workbench resource for the owner application or its pages, so the subobject has no evidenced source boundary and cannot be materialized from source history.',
  });
}

async function resolveLimuReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
  context: AdkContext,
  messOwnerMemo: MessOwnerVerificationMemo,
): Promise<RepositoryObjectReference | undefined> {
  if (pgmid !== 'LIMU') return undefined;
  if (rawType === 'MESS') {
    // Await the delegation: a bare `return promise` here would let a
    // rejection pass through unattributed — the resolver's await frame must
    // appear in the rejection stack for callers to see where ownership
    // resolution failed.
    return await resolveMessReference(reference, context, messOwnerMemo);
  }
  const wbtype = reference.wbtype?.trim().toUpperCase();
  // CLAS/OC, CLAS/OSU and CLAS/OM describe CTS leaves, not separate
  // repository objects. Resolve their owner consistently with legacy imports.
  const classOwnerName = resolveClassComponentOwnerName(reference);
  const isClasWbType = wbtype?.split('/')[0] === 'CLAS';
  const ownerType = classOwnerName || isClasWbType ? 'CLAS' : wbtype;
  const ownerName =
    classOwnerName ??
    (ownerType ? repositoryNameFromUri(reference.uri, ownerType) : undefined);
  if (ownerType && ownerName) {
    return {
      pgmid: 'R3TR',
      type: ownerType,
      name: ownerName,
      // Only non-REPS leaf deletions stop here — a deleted FUNC leaves
      // its FUGR alive. A deleted REPS leaf still maps to the legacy
      // whole-program deletion of its owner, resolved below.
      isDeleted: rawType === 'REPS' && reference.isDeleted,
    };
  }
  return undefined;
}

/** Explicit R3TR workbench subtypes preserved from the CTS row. */
function explicitR3trSubtype(
  pgmid: string,
  rawTypeFull: string,
  wbtype: string | undefined,
): string | undefined {
  if (pgmid !== 'R3TR') return undefined;
  if (rawTypeFull === 'PROG' && (wbtype === 'PROG/I' || wbtype === 'PROG/P')) {
    return wbtype;
  }
  if (
    rawTypeFull === 'TABL' &&
    (wbtype === 'TABL/DT' || wbtype === 'TABL/DS')
  ) {
    return wbtype;
  }
  return undefined;
}

function fallbackReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawTypeFull: string,
): RepositoryObjectReference {
  const wbtype = reference.wbtype?.trim().toUpperCase();
  // An R3TR entry with an explicit CTS workbench subtype keeps it: PROG/I is
  // an ABAP include routed through the program/includes endpoint, PROG/P is
  // a main program whose explicit subtype must also disable the generic-PROG
  // include fallback (the discovery fallback only triggers for the bare PROG
  // type), and TABL/DT or TABL/DS route a DDIC table or structure to its
  // dedicated dictionary endpoint.
  const type = explicitR3trSubtype(pgmid, rawTypeFull, wbtype) ?? rawTypeFull;
  return {
    pgmid,
    type,
    name: reference.name.trim().toUpperCase(),
    isDeleted: reference.isDeleted,
  };
}

/** Resolve a CTS object to the repository object that owns its source. */
async function repositoryObjectReference(
  reference: TransportObjectReference,
  context: AdkContext,
  messOwnerMemo: MessOwnerVerificationMemo,
): Promise<RepositoryObjectReference> {
  const pgmid = reference.pgmid.trim().toUpperCase();
  const rawTypeFull = reference.type.trim().toUpperCase();
  const rawType = rawTypeFull.split('/')[0] ?? '';
  return (
    resolveFuncGroupReference(reference, rawType) ??
    (await resolveFuncGroupBySearch(reference, context)) ??
    (await resolveRepsReference(reference, pgmid, rawType, context)) ??
    resolveReptReference(reference, pgmid, rawType) ??
    resolveDocuReference(reference, pgmid, rawType) ??
    resolveDmcMigrationReference(reference, pgmid, rawType) ??
    resolveWappSubobjectReference(reference, pgmid, rawType) ??
    resolveBspApplicationReference(reference, pgmid, rawType) ??
    resolveOdataGatewayReference(reference, pgmid, rawType) ??
    resolveMimeReference(reference, pgmid, rawType) ??
    resolveOtrTextReference(reference, pgmid, rawType) ??
    resolveTobjReference(reference, pgmid, rawType) ??
    resolveDmeeReference(reference, pgmid, rawType) ??
    resolveViewMaintenanceReference(reference, pgmid, rawType) ??
    resolveSapscriptTextReference(reference, pgmid, rawType) ??
    resolveAuthGroupReference(reference, pgmid, rawType) ??
    resolveWorkflowReference(reference, pgmid, rawType) ??
    resolveDdicLimuReference(reference, pgmid, rawType) ??
    (await resolveLimuReference(
      reference,
      pgmid,
      rawType,
      context,
      messOwnerMemo,
    )) ??
    fallbackReference(reference, pgmid, rawTypeFull)
  );
}

function selectorValues(value: string | string[] | undefined): string[] {
  if (value === undefined) return [];
  return (Array.isArray(value) ? value : [value]).map((item) =>
    item.trim().toUpperCase(),
  );
}

function selectorDimensionMatches(
  candidates: readonly string[],
  expected: string | string[] | undefined,
): boolean {
  const values = selectorValues(expected);
  if (values.length === 0) return true;
  return values.some((value) => value === '*' || candidates.includes(value));
}

function manifestSelectorMatches(
  original: TransportObjectReference,
  repository: RepositoryObjectReference,
  selector: TransportObjectSelector | undefined,
): boolean {
  if (!selector) return true;
  const repositoryType = repository.type.trim().toUpperCase();
  const repositoryMainType = repositoryType.split('/')[0] ?? '';
  return (
    selectorDimensionMatches(
      [original.objFunc.trim().toUpperCase()],
      selector.objFunc,
    ) &&
    selectorDimensionMatches(
      [original.pgmid.trim().toUpperCase(), repository.pgmid],
      selector.pgmid,
    ) &&
    selectorDimensionMatches(
      [
        original.type.trim().toUpperCase(),
        repositoryType,
        ...(repositoryMainType && repositoryMainType !== repositoryType
          ? [repositoryMainType]
          : []),
      ],
      selector.type,
    )
  );
}

/**
 * A bare main-type row whose repository resolution carried no subtype
 * evidence may still be the generic fallback subtype (a bare TABL may really
 * be a DDIC structure, a bare PROG an ABAP include): the 404/400 discovery
 * fallback can prove it. When the selector requests exactly that subtype,
 * the row is deferred to subtype discovery instead of being dropped by the
 * pre-discovery type filter; the resolved type is verified before entries
 * are emitted (see buildObjectEntries). Only the fallback-provable subtype
 * defers — a bare TABL can never be proven to be `TABL/DT`, so that exact
 * selector keeps dropping bare rows without discovery.
 */
function manifestSelectorDefersSubtypeDiscovery(
  original: TransportObjectReference,
  repository: RepositoryObjectReference,
  selector: TransportObjectSelector | undefined,
): boolean {
  if (!selector) return false;
  const originalType = original.type.trim().toUpperCase();
  const repositoryType = repository.type.trim().toUpperCase();
  if (originalType.includes('/') || repositoryType !== originalType) {
    return false;
  }
  const subtype = fallbackSubtypeFor(originalType);
  if (
    subtype === undefined ||
    !selectorValues(selector.type).includes(subtype)
  ) {
    return false;
  }
  // Only the exact type dimension is relaxed: the other selector dimensions
  // must already match for the deferral to apply.
  return (
    selectorDimensionMatches(
      [original.objFunc.trim().toUpperCase()],
      selector.objFunc,
    ) &&
    selectorDimensionMatches(
      [original.pgmid.trim().toUpperCase(), repository.pgmid],
      selector.pgmid,
    )
  );
}

/**
 * Repository-owner identity used to carry ordinary selector evidence
 * through dedupe: an ordinary selector match clears a deferred winner's
 * subtype-proof flag only when both rows collapse into the SAME dedupe
 * bucket. The grouping mirrors `dedupeRepositoryResolutions`: PROG and
 * TABL source subtypes share one repository namespace and collapse to the
 * main type, while other same-main-type resources (e.g. `PROG/PX` text
 * pools) and all other families keep their full type; function-group
 * children never collapse. The main type keeps collapsed keys stable
 * across dedupe's bare ↔ explicit subtype reconciliation.
 */
const PROG_DEDUPE_SOURCE_TYPES = new Set(['PROG', 'PROG/P', 'PROG/I']);
const TABL_DEDUPE_SOURCE_TYPES = new Set(['TABL', 'TABL/DT', 'TABL/DS']);

function repositoryOwnerKey(repository: RepositoryObjectReference): string {
  const repositoryType = repository.type.trim().toUpperCase();
  const collapseToMainType =
    repository.functionGroupName === undefined &&
    (PROG_DEDUPE_SOURCE_TYPES.has(repositoryType) ||
      TABL_DEDUPE_SOURCE_TYPES.has(repositoryType));
  return [
    repository.pgmid.trim().toUpperCase(),
    collapseToMainType
      ? (repositoryType.split('/')[0] ?? repositoryType)
      : repositoryType,
    repository.name.trim().toUpperCase(),
  ].join('|');
}

function inventoryEntry(
  reference: TransportObjectReference,
  sourceTransport: string,
): TransportObjectInventoryEntry {
  const wbtype = reference.wbtype?.trim().toUpperCase();
  const uri = reference.uri?.trim();
  return {
    pgmid: reference.pgmid.trim().toUpperCase(),
    type: reference.type.trim().toUpperCase(),
    name: reference.name.trim().toUpperCase(),
    ...(wbtype ? { wbtype } : {}),
    ...(uri ? { uri } : {}),
    objFunc: reference.objFunc.trim().toUpperCase(),
    sourceTransport,
  };
}

/**
 * CTS exposes a program's main source as the LIMU/REPS sub-object, while ADT
 * exposes the same source history through the repository PROG resource. Keep
 * the CTS key in the public manifest, but use the ADT model identity for
 * metadata and immutable-version discovery.
 */
function sourceHistoryDiscoveryType(
  reference: RepositoryObjectReference,
): string {
  const pgmid = reference.pgmid.trim().toUpperCase();
  const type = reference.type.trim().toUpperCase().split('/')[0];
  return pgmid === 'LIMU' && type === 'REPS' ? 'PROG' : reference.type;
}

/**
 * Memoize one immutable version feed per build: the co-imported FUGR/FF
 * sibling collector and the per-object manifest builder must not fetch the
 * same feed twice over HTTP.
 */
function fetchVersionsMemoized(
  memo: Map<string, Promise<SourceVersionRef[]>> | undefined,
  versionsUri: string,
  fetcher: () => Promise<SourceVersionRef[]>,
): Promise<SourceVersionRef[]> {
  if (!memo) return fetcher();
  const cached = memo.get(versionsUri);
  if (cached) return cached;
  const promise = fetcher();
  memo.set(versionsUri, promise);
  // A rejected feed must not poison the per-build memo: a sibling
  // collector may catch a transient failure while the object builder
  // still needs the same feed — evict the entry so the next consumer
  // refetches instead of reusing the rejection.
  return promise.catch((error: unknown) => {
    if (memo.get(versionsUri) === promise) memo.delete(versionsUri);
    throw error;
  });
}

/**
 * Manifest component id for a function-group child leaf: function modules
 * keep their bare name; embedded includes use `include:<name_lower>` so
 * serializers never mistake them for modules — except the group's system
 * TOP include (`L<GROUP>TOP`), which keeps the `main` component id its
 * TOP writer expects instead of being discarded as a custom include.
 */
function leafComponentNameFor(
  repository: RepositoryObjectReference,
): string | undefined {
  if (repository.type === 'FUGR/FF') {
    return repository.name;
  }
  if (repository.type !== 'FUGR/I') {
    return undefined;
  }
  const groupName = repository.functionGroupName;
  const isSystemTop =
    groupName !== undefined &&
    repository.name.toUpperCase() === `L${groupName.toUpperCase()}TOP`;
  return isSystemTop ? 'main' : `include:${repository.name.toLowerCase()}`;
}

async function buildObjectEntries( // NOSONAR - SAP object manifest construction is branch-heavy; will be refactored in follow-up
  original: TransportObjectReference,
  repository: RepositoryObjectReference,
  sourceTransport: string,
  scopeTransportNumbers: readonly string[],
  ctx: AdkContext,
  fugrSiblingBounds?: DerivedScopeBoundary,
  versionsMemo?: Map<string, Promise<SourceVersionRef[]>>,
  selector?: TransportObjectSelector,
  deferredSubtypeDiscovery = false,
  /** Collector for components proven absent at the scope boundary; the
   * builder appends evidence rows instead of silently dropping them. */
  absentComponents: TransportSourceManifestAbsentComponent[] = [],
): Promise<TransportSourceManifestEntry[]> {
  const baseIdentity: TransportSourceManifestObject = {
    pgmid: original.pgmid,
    type: original.type,
    name: original.name,
  };
  const withRepositoryOwner = (
    entry: TransportSourceManifestEntry,
    packageName?: string,
  ): TransportSourceManifestEntry => {
    // Recomputed on every call: a generic PROG entry may fall back to a
    // PROG/I include during discovery, which mutates repository.type after
    // this function was created. A precomputed constant would then wrongly
    // report "no repository owner" and drop the repositoryObject field.
    const hasRepositoryOwner =
      repository.pgmid !== baseIdentity.pgmid ||
      repository.type !== baseIdentity.type ||
      repository.name !== baseIdentity.name;
    return hasRepositoryOwner
      ? {
          ...entry,
          repositoryObject: {
            pgmid: repository.pgmid,
            type: repository.functionGroupName ? 'FUGR' : repository.type,
            name: repository.functionGroupName ?? repository.name,
            ...(packageName ? { packageName } : {}),
          },
        }
      : entry;
  };
  let discovery: ObjectSourceDiscovery;
  if (repository.resolutionDiagnostic) {
    // A deferred exact-subtype row that cannot even resolve locally has no
    // subtype to prove: it stays excluded like every other row the exact
    // type dimension drops before discovery.
    if (deferredSubtypeDiscovery) return [];
    return [
      unavailableEntry(
        baseIdentity,
        { id: 'object' },
        sourceTransport,
        repository.resolutionDiagnostic.code ===
          'REPOSITORY_OBJECT_SUBTYPE_CONFLICT'
          ? 'ambiguous'
          : 'unsupported',
        repository.resolutionDiagnostic,
      ),
    ];
  }
  // SNOTE rows may arrive with padded or mixed-case CTS keys; normalize the
  // key before matching so a lowercase `r3tr/note` row still takes the
  // dedicated diagnostic instead of falling through to source-history
  // discovery.
  const basePgmid = baseIdentity.pgmid.trim().toUpperCase();
  const baseType = baseIdentity.type.trim().toUpperCase();
  // R3TR CINS entries are SNOTE correction instructions bundled with an
  // R3TR NOTE object. They are not ABAP repository objects: ADT exposes no
  // resource for them and abapGit has no serializer, so there is nothing to
  // discover or materialize. Report them with a dedicated diagnostic instead
  // of the generic unsupported code so completeness reports stay actionable.
  if (basePgmid === 'R3TR' && baseType === 'CINS') {
    return [
      unavailableEntry(
        baseIdentity,
        { id: 'object' },
        sourceTransport,
        'unsupported',
        {
          code: 'SNOTE_CORRECTION_INSTRUCTION',
          message:
            'The SNOTE correction instruction is not an ABAP repository object: ADT exposes no resource for it and abapGit has no serializer. It travels with its R3TR NOTE object and cannot be materialized from source history.',
        },
      ),
    ];
  }
  // R3TR NOTE entries are the SNOTE tracking metadata for SAP Notes. They
  // are not ABAP repository objects: ADT exposes no source resource for them
  // and abapGit has no serializer, so there is nothing to discover or
  // materialize. Report them with a dedicated diagnostic instead of the
  // generic unsupported code so completeness reports stay actionable.
  if (basePgmid === 'R3TR' && baseType === 'NOTE') {
    return [
      unavailableEntry(
        baseIdentity,
        { id: 'object' },
        sourceTransport,
        'unsupported',
        {
          code: 'SNOTE_SAP_NOTE',
          message:
            'The SAP Note (R3TR/NOTE) is SNOTE tracking metadata, not an ABAP source object: ADT exposes no source resource for it and abapGit has no serializer. Metadata-only note descriptors are tracked separately from source history.',
        },
      ),
    ];
  }
  const repositoryMainType = mainObjectType(repository.type);
  const snapshotEligible = isMetadataSnapshotRow(original, repository);
  try {
    discovery =
      repository.sourceDiscovery ??
      (await discoverObjectSourceHistory(
        repository.name,
        sourceHistoryDiscoveryType(repository),
        ctx,
        false,
        repository.functionGroupName,
      ));
  } catch (error) {
    if (!(error instanceof ObjectSourceHistoryError)) throw error;
    // The deferred subtype could not be proven: both the generic and the
    // subtype endpoint failed (or the object is gone). Without a resolved
    // type no entry may be emitted — the selector never asked for the bare
    // main type. The inventory-resolutions audit list still reports the row.
    if (deferredSubtypeDiscovery) return [];
    const failureIdentity: TransportSourceManifestObject = {
      ...baseIdentity,
      ...(error.object.packageName
        ? { packageName: error.object.packageName }
        : {}),
    };
    if (repositoryMainType === 'DEVC') {
      return [
        withRepositoryOwner(
          packageBoundaryEntry(failureIdentity, sourceTransport),
        ),
      ];
    }
    if (
      snapshotEligible &&
      repository.isDeleted &&
      (error.code === 'SOURCE_COMPONENTS_UNAVAILABLE' ||
        error.code === 'OBJECT_METADATA_NOT_FOUND')
    ) {
      return [
        withRepositoryOwner(
          deletedMetadataEntry(failureIdentity, sourceTransport),
          failureIdentity.packageName,
        ),
      ];
    }
    if (error.code === 'SOURCE_COMPONENTS_UNAVAILABLE') {
      if (snapshotEligible) {
        return [
          withRepositoryOwner(
            metadataSnapshotEntry(failureIdentity, sourceTransport),
            failureIdentity.packageName,
          ),
        ];
      }
    }
    return [
      withRepositoryOwner(
        unavailableEntry(
          failureIdentity,
          { id: 'object' },
          sourceTransport,
          'unsupported',
          {
            code: error.code,
            message: error.message,
          },
        ),
      ),
    ];
  }

  // When a generic main-type metadata load fell back to its subtype model
  // (PROG → PROG/I include, TABL → TABL/DS structure), preserve the resolved
  // subtype on the repository owner so the manifest entry's
  // repositoryObject.type reflects the actual ADT object. The mutation is
  // intentional: the same repository reference feeds the inventory-resolutions
  // audit list, which must report the resolved subtype too. A repository
  // that already carries a sourceDiscovery is a standalone include that owns
  // itself — its discovery object already describes that include, so its
  // owner type is already the subtype.
  if (
    repository.sourceDiscovery === undefined &&
    fallbackSubtypeFor(repository.type) === discovery.object.type
  ) {
    repository.type = discovery.object.type;
  }

  // A deferred exact-subtype selection must prove itself: compare the
  // resolved discovery type with the exact requested type before emitting
  // entries. A table that succeeded on the generic endpoint stays excluded
  // by the exact structure selector.
  if (
    deferredSubtypeDiscovery &&
    !selectorDimensionMatches(
      [discovery.object.type.trim().toUpperCase()],
      selector?.type,
    )
  ) {
    return [];
  }

  const identity: TransportSourceManifestObject = {
    ...baseIdentity,
    ...(discovery.object.packageName
      ? { packageName: discovery.object.packageName }
      : {}),
  };

  // A function module is a child of its function group. The generic
  // root-source id is only unique within one object, so use the FM name
  // as the source-map key. This rename is scoped to the transport
  // manifest (the flow source map) so the public
  // listObjectSourceVersions API keeps returning the real root id.
  // Embedded function-group includes use the unambiguous `include:<name>`
  // source-map key so serializers never mistake them for function modules
  // when a whole function group materializes from the flow source map.
  const leafComponentName = leafComponentNameFor(repository);
  const manifestComponents = leafComponentName
    ? discovery.components.map((component) =>
        component.id === 'main'
          ? { ...component, id: leafComponentName.toLowerCase() }
          : component,
      )
    : discovery.components;

  if (repositoryMainType === 'DEVC') {
    return [
      withRepositoryOwner(packageBoundaryEntry(identity, sourceTransport)),
    ];
  }

  // A source-like component without a versions relation still provides no
  // immutable boundary for these metadata-only types. Use the explicitly
  // inexact active-head snapshot rather than misclassifying the object as a
  // component-level omission; unsafe or mixed component shapes retain their
  // ordinary diagnostics below.
  if (
    snapshotEligible &&
    manifestComponents.length > 0 &&
    manifestComponents.every(
      (component) => !component.diagnostic && !component.versionsUri,
    )
  ) {
    return [
      withRepositoryOwner(
        repository.isDeleted
          ? deletedMetadataEntry(identity, sourceTransport)
          : metadataSnapshotEntry(identity, sourceTransport),
        discovery.object.packageName,
      ),
    ];
  }

  const entries: TransportSourceManifestEntry[] = [];
  const deferred: DeferredComponentSelection[] = [];
  for (const component of manifestComponents) {
    const publicComponent: TransportSourceManifestComponent = {
      id: component.id,
      ...(component.sourceUri ? { sourceUri: component.sourceUri } : {}),
      ...(component.versionsUri ? { versionsUri: component.versionsUri } : {}),
    };

    if (component.diagnostic) {
      entries.push(
        withRepositoryOwner(
          unavailableEntry(
            identity,
            publicComponent,
            sourceTransport,
            'unsupported',
            component.diagnostic,
          ),
          discovery.object.packageName,
        ),
      );
      continue;
    }

    if (!component.versionsUri) {
      entries.push(
        withRepositoryOwner(
          unavailableEntry(
            identity,
            publicComponent,
            sourceTransport,
            'unsupported',
            {
              code: 'SOURCE_COMPONENT_VERSIONS_UNAVAILABLE',
              message: 'The source component has no exact versions relation.',
            },
          ),
          discovery.object.packageName,
        ),
      );
      continue;
    }

    let versions: SourceVersionRef[];
    const versionsUri = component.versionsUri;
    try {
      versions = await fetchVersionsMemoized(versionsMemo, versionsUri, () =>
        ctx.client.services.sourceHistory.listVersions(versionsUri),
      );
    } catch {
      entries.push(
        withRepositoryOwner(
          unavailableEntry(
            identity,
            publicComponent,
            sourceTransport,
            'failed',
            {
              code: 'SOURCE_HISTORY_RETRIEVAL_FAILED',
              message: 'SAP ADT rejected source-history metadata retrieval.',
            },
          ),
          discovery.object.packageName,
        ),
      );
      continue;
    }

    const selection = selectTransportSourceVersions(
      versions,
      scopeTransportNumbers,
      repository.isDeleted,
    );
    deferred.push({ publicComponent, versions, selection });
  }

  // Sibling components that proved in-scope boundaries bound the derivation
  // for scope-missing components of the same object: ADT version ids are the
  // object-level version counter, comparable across component feeds.
  const scopeSet = new Set(
    scopeTransportNumbers.map((transport) => transport.toUpperCase()),
  );
  const inScopeVersions = deferred
    .filter(({ selection }) => selection.exact)
    .flatMap(({ versions }) =>
      versions.filter((version) => versionTouchesScope(version, scopeSet)),
    );
  const objectDerived = siblingScopeBoundsFromVersions(inScopeVersions);
  const repositoryType = repository.type.trim().toUpperCase();
  for (const candidate of deferred) {
    const resolution = resolveComponentSelection(
      candidate,
      repositoryType,
      scopeTransportNumbers,
      repository.isDeleted,
      // The co-imported FUGR/FF sibling bounds only back the group `main`
      // feed: object-level provenance wins when the group itself proved
      // in-scope versions, and non-main components keep exact provenance.
      objectDerived ??
        (candidate.publicComponent.id === 'main'
          ? fugrSiblingBounds
          : undefined),
    );
    if (resolution.kind === 'unselected') continue;
    if (resolution.kind === 'absent') {
      // Mirror the entries: the raw CTS row stays on `object` and the
      // repository owner rides `repositoryObject` when it differs, so a
      // class arriving as a method-level LIMU row carries its owner with
      // the proven-absence evidence.
      const hasRepositoryOwner =
        repository.pgmid !== identity.pgmid ||
        repository.type !== identity.type ||
        repository.name !== identity.name;
      absentComponents.push({
        object: identity,
        ...(hasRepositoryOwner
          ? {
              repositoryObject: {
                pgmid: repository.pgmid,
                type: repository.functionGroupName ? 'FUGR' : repository.type,
                name: repository.name,
                ...(discovery.object.packageName
                  ? { packageName: discovery.object.packageName }
                  : {}),
              },
            }
          : {}),
        component: candidate.publicComponent,
        sourceTransport,
        reason: resolution.reason,
      });
      continue;
    }
    entries.push(
      withRepositoryOwner(
        {
          object: identity,
          component: candidate.publicComponent,
          sourceTransport,
          ...resolution.selection,
        },
        discovery.object.packageName,
      ),
    );
  }

  return entries;
}

/**
 * List immutable source-version metadata for every discovered object component.
 * Source bodies remain lazy and are never read by this operation.
 */
export async function listObjectSourceVersions(
  objectName: string,
  objectType: string,
  options: ListObjectSourceVersionsOptions = {},
  ctx?: AdkContext,
): Promise<ObjectSourceVersionsResult> {
  const context = ctx ?? getGlobalContext();
  const discovery = await discoverObjectSourceHistory(
    objectName,
    objectType,
    context,
  );
  const requestedComponent = options.component?.trim().toUpperCase();
  const components =
    options.component !== undefined
      ? discovery.components.filter(
          (component) => component.id.toUpperCase() === requestedComponent,
        )
      : discovery.components;
  if (components.length === 0) {
    throw new ObjectSourceHistoryError(
      'SOURCE_COMPONENT_NOT_FOUND',
      'The requested source component was not exposed by object metadata.',
      discovery.object,
    );
  }

  const results: ObjectSourceVersionsComponent[] = [];
  for (const component of components) {
    const publicComponent: TransportSourceManifestComponent = {
      id: component.id,
      ...(component.sourceUri ? { sourceUri: component.sourceUri } : {}),
      ...(component.versionsUri ? { versionsUri: component.versionsUri } : {}),
    };
    if (component.diagnostic) {
      results.push({ ...publicComponent, diagnostic: component.diagnostic });
      continue;
    }
    if (!component.versionsUri) {
      results.push({
        ...publicComponent,
        diagnostic: {
          code: 'SOURCE_COMPONENT_VERSIONS_UNAVAILABLE',
          message: 'The source component has no exact versions relation.',
        },
      });
      continue;
    }
    try {
      const versions = await context.client.services.sourceHistory.listVersions(
        component.versionsUri,
      );
      results.push({ ...publicComponent, versions });
    } catch {
      results.push({
        ...publicComponent,
        diagnostic: {
          code: 'SOURCE_HISTORY_RETRIEVAL_FAILED',
          message: 'SAP ADT rejected source-history metadata retrieval.',
        },
      });
    }
  }

  return { object: discovery.object, components: results };
}

/** Dispatch one repository object to its type-specific manifest builder. */
async function buildEntriesForRepositoryObject(
  original: TransportObjectReference,
  repository: RepositoryObjectReference,
  sourceTransport: string,
  scopeTransports: readonly string[],
  context: AdkContext,
  fugrSiblingBounds?: DerivedScopeBoundary,
  versionsMemo?: Map<string, Promise<SourceVersionRef[]>>,
  selector?: TransportObjectSelector,
  deferredSubtypeDiscovery = false,
  /** Collector for components proven absent at the scope boundary; the
   * builder appends evidence rows instead of silently dropping them. */
  absentComponents: TransportSourceManifestAbsentComponent[] = [],
): Promise<TransportSourceManifestEntry[]> {
  if (mainObjectType(repository.type) === 'ENHO') {
    return buildEnhoObjectEntries(
      original,
      repository,
      sourceTransport,
      context,
    );
  }
  return buildObjectEntries(
    original,
    repository,
    sourceTransport,
    scopeTransports,
    context,
    fugrSiblingBounds,
    versionsMemo,
    selector,
    deferredSubtypeDiscovery,
    absentComponents,
  );
}

/** One co-imported `FUGR/FF`/`FUGR/I` sibling considered for group-main
 * scope provenance, with the CTS-row deletion evidence. */
type FugrSiblingEntry = {
  repository: RepositoryObjectReference;
  isDeleted: boolean;
};

/**
 * Co-imported `FUGR/FF`/`FUGR/I` siblings prove the in-scope version
 * bounds an `R3TR FUGR` group's `main` feed can derive from: CTS edits the
 * modules and embedded includes, never the group main program, so the
 * group main feed carries no in-scope version of its own. Returns one
 * boundary per function group that has both an `R3TR FUGR` owner and at
 * least one co-imported sibling; groups without siblings stay absent so
 * the owner keeps failing closed with
 * `SOURCE_HISTORY_SCOPE_VERSION_MISSING`.
 */
async function collectFugrSiblingScopeBounds(
  objects: readonly TransportObjectResolution[],
  scopeTransports: readonly string[],
  context: AdkContext,
  versionsMemo: Map<string, Promise<SourceVersionRef[]>>,
): Promise<Map<string, DerivedScopeBoundary>> {
  const scopeSet = new Set(
    scopeTransports.map((transport) => transport.toUpperCase()),
  );
  const { owners, siblingsByGroup } = partitionFugrSiblingScopeInputs(objects);
  const boundsByGroup = new Map<string, DerivedScopeBoundary>();
  for (const [group, siblings] of siblingsByGroup) {
    if (!owners.has(group)) continue;
    const inScopeVersions = await collectFugrGroupSiblingVersions(
      siblings,
      scopeTransports,
      scopeSet,
      context,
      versionsMemo,
    );
    const bounds = siblingScopeBoundsFromVersions(inScopeVersions);
    if (bounds) boundsByGroup.set(group, bounds);
  }
  return boundsByGroup;
}

/** Partition resolved objects into `R3TR FUGR` owner names and co-imported
 * `FUGR/FF`/`FUGR/I` siblings grouped by function group name. */
function partitionFugrSiblingScopeInputs(
  objects: readonly TransportObjectResolution[],
): {
  owners: Set<string>;
  siblingsByGroup: Map<string, FugrSiblingEntry[]>;
} {
  const owners = new Set<string>();
  const siblingsByGroup = new Map<string, FugrSiblingEntry[]>();
  for (const { original, repository } of objects) {
    const type = repository.type.trim().toUpperCase();
    if (type === 'FUGR') {
      owners.add(repository.name.trim().toUpperCase());
      continue;
    }
    if (
      (type !== 'FUGR/FF' && type !== 'FUGR/I') ||
      !repository.functionGroupName
    ) {
      continue;
    }
    const group = repository.functionGroupName.trim().toUpperCase();
    const siblings = siblingsByGroup.get(group) ?? [];
    // Deletion evidence comes from the CTS row itself: the FUGR/FF and
    // FUGR/I resolutions are live-object lookups and may not carry the flag.
    siblings.push({
      repository,
      isDeleted: original.isDeleted || repository.isDeleted,
    });
    siblingsByGroup.set(group, siblings);
  }
  return { owners, siblingsByGroup };
}

/** Collect exact in-scope versions proven by one function group's surviving
 * co-imported `FUGR/FF` siblings. */
async function collectFugrGroupSiblingVersions(
  siblings: readonly FugrSiblingEntry[],
  scopeTransports: readonly string[],
  scopeSet: ReadonlySet<string>,
  context: AdkContext,
  versionsMemo: Map<string, Promise<SourceVersionRef[]>>,
): Promise<SourceVersionRef[]> {
  const inScopeVersions: SourceVersionRef[] = [];
  for (const { repository: sibling, isDeleted } of siblings) {
    // A deleted function module proves nothing about the surviving
    // group's in-scope window: its feed describes a removal, not the
    // pre-scope state the group main must be derived from.
    if (isDeleted) continue;
    let discovery: ObjectSourceDiscovery;
    try {
      discovery =
        sibling.sourceDiscovery ??
        (await discoverObjectSourceHistory(
          sibling.name,
          sibling.type,
          context,
          false,
          sibling.functionGroupName,
        ));
    } catch {
      // A sibling whose own metadata is unavailable proves nothing; the
      // remaining siblings (or the fail-closed default) decide the owner.
      continue;
    }
    inScopeVersions.push(
      ...(await collectSiblingComponentVersions(
        sibling,
        discovery,
        scopeTransports,
        scopeSet,
        context,
        versionsMemo,
      )),
    );
  }
  return inScopeVersions;
}

/** Collect one sibling's component feeds that carry exact scope evidence. */
async function collectSiblingComponentVersions(
  sibling: RepositoryObjectReference,
  discovery: ObjectSourceDiscovery,
  scopeTransports: readonly string[],
  scopeSet: ReadonlySet<string>,
  context: AdkContext,
  versionsMemo: Map<string, Promise<SourceVersionRef[]>>,
): Promise<SourceVersionRef[]> {
  const collected: SourceVersionRef[] = [];
  for (const component of discovery.components) {
    if (component.diagnostic || !component.versionsUri) continue;
    const versionsUri = component.versionsUri;
    try {
      const versions = await fetchVersionsMemoized(
        versionsMemo,
        versionsUri,
        () => context.client.services.sourceHistory.listVersions(versionsUri),
      );
      // Only a sibling whose own scope selection is EXACT (proven
      // boundaries, no intervening foreign edit) may contribute its
      // in-scope versions as provenance — an inexact feed fabricates.
      const selection = selectTransportSourceVersions(
        versions,
        scopeTransports,
        false,
      );
      if (!selection.exact) continue;
      collected.push(
        ...versions.filter((version) => versionTouchesScope(version, scopeSet)),
      );
    } catch {
      // An unreadable sibling feed proves nothing; keep the fail-closed
      // default instead of masking the retrieval failure as a bound.
      continue;
    }
  }
  return collected;
}

/**
 * Resolve transport objects and produce immutable source-history references.
 * Source bodies remain lazy and are never read while building the manifest.
 */
export async function buildTransportSourceManifest(
  requestedTransports: string[],
  options: BuildTransportSourceManifestOptions = {},
  ctx?: AdkContext,
): Promise<TransportSourceManifest> {
  const context = ctx ?? getGlobalContext();
  const requested = uniqueStable(requestedTransports);
  const resolved = await resolveTransportObjects(requested, {}, context);
  const scopeTransports = uniqueStable([
    ...requested,
    ...resolved.scopeTransportNumbers,
  ]);
  const inventory = resolved.objects
    .map((reference) =>
      inventoryEntry(
        reference,
        resolved.sourceTransportMap.get(reference.key) ?? requested[0] ?? '',
      ),
    )
    .sort(
      (left, right) =>
        compareText([left.sourceTransport, right.sourceTransport]) ||
        compareText([left.pgmid, right.pgmid]) ||
        compareText([left.type, right.type]) ||
        compareText([left.name, right.name]),
    );
  // One MSAG owner-verification memo per manifest build: rows in this build
  // share lookups, while a later build re-verifies so it can observe a
  // newly available message class or a package move.
  const messOwnerMemo: MessOwnerVerificationMemo = new Map();
  const resolutions = await mapOrdered(
    resolved.objects.filter((reference) => !isNonSourceCtsObject(reference)),
    normalizeConcurrency(options.concurrency),
    async (original) => ({
      original,
      repository: await repositoryObjectReference(
        original,
        context,
        messOwnerMemo,
      ),
      sourceTransport:
        resolved.sourceTransportMap.get(original.key) ?? requested[0] ?? '',
    }),
  );
  // The selector normally drops non-matching rows before discovery. A bare
  // main-type row may still be the fallback subtype the selector asks for
  // (bare TABL → TABL/DS, bare PROG → PROG/I), so such rows are deferred to
  // discovery instead of dropped; buildObjectEntries then verifies the
  // resolved type before emitting entries. Deferred rows are tracked by CTS
  // key so the flag survives repository dedupe, which may reconcile or
  // subtype-collapse a deferred row with its siblings.
  const deferredSubtypeSelections = new Set(
    resolutions
      .filter(
        ({ original, repository }) =>
          !manifestSelectorMatches(original, repository, options.selector) &&
          manifestSelectorDefersSubtypeDiscovery(
            original,
            repository,
            options.selector,
          ),
      )
      .map(({ original }) => original.key),
  );
  const selectedResolutions = resolutions.filter(
    ({ original, repository }) =>
      deferredSubtypeSelections.has(original.key) ||
      manifestSelectorMatches(original, repository, options.selector),
  );
  const objects = dedupeRepositoryResolutions(selectedResolutions);

  // An ordinary selector match that collapsed into the same repository
  // owner is independent selector evidence: it must bypass the subtype
  // proof of a deferred winner. Dedupe's direct-owner precedence can make
  // a deferred bare row win over an ordinarily matched leaf (e.g. a
  // LIMU/TABD row matching a 'TABD' selector dimension collapsed under a
  // bare R3TR/TABL owner deferred for the exact 'TABL/DS' dimension); the
  // reconciled winner must then emit like any other selected object, while
  // a deferred owner without collapsed ordinary evidence keeps requiring
  // subtype proof.
  const ordinarySelectorMatchKeys = new Set(
    resolutions
      .filter(({ original, repository }) =>
        manifestSelectorMatches(original, repository, options.selector),
      )
      .map(({ repository }) => repositoryOwnerKey(repository)),
  );

  // One memoized version-feed cache per manifest build: the co-imported
  // FUGR/FF sibling collector and the per-object manifest builder must not
  // fetch the same feed twice over HTTP.
  const versionsMemo = new Map<string, Promise<SourceVersionRef[]>>();

  // Components proven absent at the requested scope boundary, collected
  // across every selected repository object and reported on the manifest.
  const absentComponents: TransportSourceManifestAbsentComponent[] = [];

  // Co-imported FUGR/FF function modules prove the in-scope version bounds
  // an R3TR FUGR group's main feed derives from (CTS edits the modules, not
  // the group main program). Groups without co-imported exact siblings stay
  // absent so the owner keeps failing closed.
  const fugrSiblingBounds = await collectFugrSiblingScopeBounds(
    objects,
    scopeTransports,
    context,
    versionsMemo,
  );

  const perObjectEntries = await mapOrdered(
    objects,
    normalizeConcurrency(options.concurrency),
    ({ original, repository, sourceTransport }) =>
      buildEntriesForRepositoryObject(
        original,
        repository,
        sourceTransport,
        scopeTransports,
        context,
        repository.type.trim().toUpperCase() === 'FUGR'
          ? fugrSiblingBounds.get(repository.name.trim().toUpperCase())
          : undefined,
        versionsMemo,
        options.selector,
        deferredSubtypeSelections.has(original.key) &&
          !ordinarySelectorMatchKeys.has(repositoryOwnerKey(repository)),
        absentComponents,
      ),
  );

  return {
    requestedTransports: requested,
    scopeTransports,
    inventory,
    inventoryResolutions: [
      ...resolutions.map(({ original, repository, sourceTransport }) =>
        repository.resolutionDiagnostic
          ? {
              outcome: 'unresolved' as const,
              object: {
                pgmid: original.pgmid,
                type: original.type,
                name: original.name,
              },
              sourceTransport,
              diagnostic: repository.resolutionDiagnostic,
            }
          : {
              outcome: 'resolved' as const,
              object: {
                pgmid: original.pgmid,
                type: original.type,
                name: original.name,
              },
              sourceTransport,
              repositoryObject: {
                pgmid: repository.pgmid,
                type: repository.functionGroupName ? 'FUGR' : repository.type,
                name: repository.functionGroupName ?? repository.name,
              },
            },
      ),
      ...resolved.objects.filter(isNonSourceCtsObject).map((original) => ({
        outcome: 'non-source' as const,
        object: {
          pgmid: original.pgmid,
          type: original.type,
          name: original.name,
        },
        sourceTransport:
          resolved.sourceTransportMap.get(original.key) ?? requested[0] ?? '',
      })),
    ].sort(
      (left, right) =>
        compareText([left.sourceTransport, right.sourceTransport]) ||
        compareText([left.object.pgmid, right.object.pgmid]) ||
        compareText([left.object.type, right.object.type]) ||
        compareText([left.object.name, right.object.name]),
    ),
    entries: perObjectEntries.flat(),
    // Deterministic absence order: the collector is filled by concurrent
    // object builders, so the report sorts like the inventory audit list.
    ...(absentComponents.length > 0
      ? {
          absentComponents: absentComponents.sort(
            (left, right) =>
              compareText([left.sourceTransport, right.sourceTransport]) ||
              compareText([left.object.pgmid, right.object.pgmid]) ||
              compareText([left.object.type, right.object.type]) ||
              compareText([left.object.name, right.object.name]) ||
              compareText([left.component.id, right.component.id]),
          ),
        }
      : {}),
  };
}
