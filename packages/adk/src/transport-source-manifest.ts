import { assertAdtUri, type SourceVersionRef } from '@abapify/adt-client';
import type { AdkContext } from './base/context';
import { isAdkLoadedMetadataProvider } from './base/loaded-metadata';
import { getGlobalContext } from './base/global-context';
import { getEndpointForType, normalizeObjectName } from './base/registry';
import { createAdkFactory } from './factory';
import { AdkFunctionModule } from './objects/repository/fugr';
import { resolveClassComponentOwnerName } from './objects/cts/transport-object-owner';
import {
  resolveTransportObjects,
  type ResolvedTransportObjects,
  type TransportObjectSelector,
} from './objects/cts';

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
  | 'OBJECT_METADATA_LOAD_FAILED'
  | 'OBJECT_METADATA_NOT_FOUND'
  | 'OBJECT_METADATA_TRANSPORT_ERROR'
  | 'OBJECT_METADATA_UNAVAILABLE'
  | 'OBJECT_TYPE_UNSUPPORTED'
  | 'PACKAGE_BOUNDARY_UNSUPPORTED'
  | 'MESS_SOURCE_OWNER_UNRESOLVED'
  | 'REPS_SOURCE_OWNER_UNRESOLVED'
  | 'REPT_SOURCE_OWNER_UNRESOLVED'
  | 'SNOTE_CORRECTION_INSTRUCTION'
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

export interface SourceHistoryDiagnostic {
  code: SourceHistoryDiagnosticCode;
  message: string;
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

export type ObjectSourceHistoryErrorCode =
  | 'OBJECT_METADATA_HTTP_ERROR'
  | 'OBJECT_METADATA_LOAD_FAILED'
  | 'OBJECT_METADATA_NOT_FOUND'
  | 'OBJECT_METADATA_TRANSPORT_ERROR'
  | 'OBJECT_METADATA_UNAVAILABLE'
  | 'OBJECT_TYPE_UNSUPPORTED'
  | 'SOURCE_COMPONENT_NOT_FOUND'
  | 'SOURCE_COMPONENTS_UNAVAILABLE';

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

/** Node.js / undici system codes that identify transport-level failures.
 * Filesystem permission codes are deliberately absent: metadata loads are
 * network operations, and a local permission failure is not transient. */
const TRANSPORT_CODES = new Set([
  'ABORT_ERR',
  'EAI_AGAIN',
  'ECONNABORTED',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'ETIMEDOUT',
  'EPIPE',
  'UND_ERR_ABORTED',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_SOCKET',
]);

/** Walk an error and its cause chain (bounded depth). */
function errorChain(error: unknown): Record<string, unknown>[] {
  const chain: Record<string, unknown>[] = [];
  let current: unknown = error;
  while (typeof current === 'object' && current !== null && chain.length < 3) {
    chain.push(current as Record<string, unknown>);
    current = (current as { cause?: unknown }).cause;
  }
  return chain;
}

/**
 * Classify an unknown ADT metadata load failure into a bounded, causal
 * diagnostic code. The rendered detail is only `HTTP <status>` or a known
 * transport system code — server text, URLs, bodies and arbitrary codes
 * never reach manifest diagnostics. Node's fetch reports network failures
 * as a `TypeError` with the system code on `cause`, so the chain is walked.
 */
export function classifyMetadataLoadFailure(error: unknown): {
  code: ObjectSourceHistoryErrorCode;
  detail: string;
} {
  for (const level of errorChain(error)) {
    const status = (level as { status?: unknown }).status;
    if (typeof status === 'number') {
      if (status === 404) {
        return { code: 'OBJECT_METADATA_NOT_FOUND', detail: 'HTTP 404' };
      }
      return { code: 'OBJECT_METADATA_HTTP_ERROR', detail: `HTTP ${status}` };
    }
    const code = (level as { code?: unknown }).code;
    if (typeof code === 'string' && TRANSPORT_CODES.has(code.toUpperCase())) {
      return {
        code: 'OBJECT_METADATA_TRANSPORT_ERROR',
        detail: code.toUpperCase(),
      };
    }
    if (
      code === 'SETGETPARAMETERS_DISCOVERY_COLLECTION_MISSING' ||
      code === 'SETGETPARAMETERS_DISCOVERY_COLLECTION_AMBIGUOUS' ||
      code === 'SETGETPARAMETERS_DISCOVERY_HREF_UNSAFE'
    ) {
      return { code: 'OBJECT_TYPE_UNSUPPORTED', detail: code };
    }
  }
  return { code: 'OBJECT_METADATA_LOAD_FAILED', detail: 'untyped failure' };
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
const RELATIVE_URI_TRAVERSAL = /(?:^|\/)(?:\.{1,2}|%2e(?:%2e)?)(?:\/|$)/i;
const NON_SOURCE_CTS_OBJECT_KEYS = new Set(['R3TR/SUSK']);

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

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

/**
 * Some CTS entries represent SAP-maintained configuration rather than
 * repository source. They have neither an ADK source model nor an abapGit
 * representation, so they must not participate in a source-boundary manifest.
 */
function isNonSourceCtsObject(reference: {
  pgmid: string;
  type: string;
}): boolean {
  return NON_SOURCE_CTS_OBJECT_KEYS.has(
    `${reference.pgmid.trim().toUpperCase()}/${reference.type.trim().toUpperCase()}`,
  );
}

function isUnsafeRelativeHref(href: string): boolean {
  return (
    href.startsWith('//') ||
    href.includes('\\') ||
    href.includes(':') ||
    RELATIVE_URI_TRAVERSAL.test(href)
  );
}

function resolveAdtRelativeUri(
  href: string,
  objectUri: string,
): string | undefined {
  try {
    const safeObjectUri = assertAdtUri(objectUri);
    if (href.startsWith('/')) return assertAdtUri(href);
    if (isUnsafeRelativeHref(href)) return undefined;

    const directoryBase = safeObjectUri.endsWith('/')
      ? safeObjectUri
      : `${safeObjectUri}/`;
    const resolved = new URL(href, `https://adt.invalid${directoryBase}`);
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
    return canonicalizeUriEncodingCase(assertAdtUri(objectUri)).replace(
      /\/+$/,
      '',
    );
  } catch {
    return undefined;
  }
}

/**
 * Percent-encoding hexadecimal digits are case-insensitive in URIs. Keep the
 * rest of the URI byte-for-byte case-sensitive while comparing exact paths.
 */
function canonicalizeUriEncodingCase(uri: string): string {
  return uri.replace(/%[0-9a-fA-F]{2}/g, (digits) => digits.toUpperCase());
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
    compareText(left.id, right.id) ||
    compareText(left.sourceUri ?? '', right.sourceUri ?? '') ||
    compareText(left.versionsUri ?? '', right.versionsUri ?? '')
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

function normalizeSourceHistoryIdentity(
  objectName: string,
  objectType: string,
): ObjectSourceHistoryIdentity {
  const type = objectType.trim().toUpperCase();
  const requestedName = objectName.trim().toUpperCase();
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
  if (!resolveAdtRelativeUri('', objectUri)) {
    throw new ObjectSourceHistoryError(
      'OBJECT_METADATA_UNAVAILABLE',
      'The loaded object has no usable ADT metadata identity.',
      object,
    );
  }
  return { metadata, objectUri };
}

/**
 * Load the discovery model for an identity, falling back once to the PROG/I
 * include model when a generic PROG load fails recoverably (HTTP 404/400):
 * the CTS entry omitted the workbench subtype and the object is really an
 * ABAP include. Returns the loaded model and mutates the identity's type to
 * the resolved subtype when the fallback fired.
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
    // A generic PROG metadata load may fail with 404/400 when the CTS
    // entry omitted the PROG/I workbench subtype — the object is really
    // an ABAP include. Fall back once to the program/includes endpoint
    // before surfacing the load failure.
    if (object.type !== 'PROG' || !isMetadataLoadRecoverable(error)) {
      throw error;
    }
    const includeObject: ObjectSourceHistoryIdentity = {
      name: object.name,
      type: 'PROG/I',
    };
    const includeModel = createAdkFactory(ctx).get(
      includeObject.name,
      includeObject.type,
    );
    const includeLoad = ensureObjectLoadable(
      asRecord(includeModel),
      includeObject,
    );
    await loadObjectModel(includeModel, includeLoad, includeObject);
    object.type = 'PROG/I';
    return includeModel;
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
    ? normalizeSourceHistoryIdentity(objectName, objectType)
    : { name: objectName, type: objectType };
  let model: unknown;
  if (object.type === 'FUGR/FF' && functionGroupName) {
    try {
      model = await AdkFunctionModule.get(functionGroupName, object.name, ctx);
    } catch (error) {
      // The GET targets the function module under its group
      // (`functions/groups/<group>/fmodules/<module>`), so a 404 means the
      // module itself is missing from the group — classify it as the
      // module's own metadata failure, not a group-level one.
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

function unavailableEntry(
  object: TransportSourceManifestObject,
  component: TransportSourceManifestComponent,
  sourceTransport: string,
  changeKind: 'unsupported' | 'failed',
  diagnostic: TransportSourceDiagnostic,
): TransportSourceManifestEntry {
  return {
    object,
    component,
    sourceTransport,
    changeKind,
    exact: false,
    diagnostic,
  };
}

const metadataSnapshotObjectTypes = new Set([
  'DOMA',
  'DTEL',
  'MSAG',
  'PARA',
  'TTYP',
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
 * PARA is deliberately narrower than MSAG: no indirect ownership evidence is
 * validated for parameters, so only a direct R3TR/PARA row naming the same
 * repository object may enter the active-head snapshot path. Other rows fail
 * closed through the ordinary unsupported/resolution diagnostics.
 */
function isMetadataSnapshotEligibleRow(
  repositoryMainType: string,
  original: TransportObjectReference,
  repository: RepositoryObjectReference,
): boolean {
  if (!METADATA_SNAPSHOT_OBJECT_TYPES.has(repositoryMainType)) return false;
  if (repositoryMainType !== 'PARA') return true;
  return (
    repository.pgmid.trim().toUpperCase() === 'R3TR' &&
    repository.type.trim().toUpperCase() === 'PARA' &&
    original.pgmid.trim().toUpperCase() === 'R3TR' &&
    original.type.trim().toUpperCase() === 'PARA' &&
    original.name.trim().toUpperCase() === repository.name.trim().toUpperCase()
  );
}

function metadataSnapshotEntry(
  object: TransportSourceManifestObject,
  sourceTransport: string,
): TransportSourceManifestEntry {
  return {
    object,
    component: { id: 'metadata' },
    sourceTransport,
    changeKind: 'metadata-snapshot',
    exact: false,
    diagnostic: {
      code: 'METADATA_SNAPSHOT_ACTIVE_HEAD',
      message:
        'The object exposes no immutable source versions; only active head metadata can be materialized as an inexact snapshot.',
    },
  };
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

function deletedMetadataEntry(
  object: TransportSourceManifestObject,
  sourceTransport: string,
): TransportSourceManifestEntry {
  return unavailableEntry(
    object,
    { id: 'object' },
    sourceTransport,
    'unsupported',
    {
      code: 'DELETED_SOURCE_BASE_UNAVAILABLE',
      message:
        'The deleted metadata-only object has no recoverable historical source.',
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
 * comparable across component feeds of one repository object.
 */
export interface DerivedScopeBoundary {
  /** Newest in-scope version id proven by a sibling component. */
  headId: string;
  /** Oldest in-scope version id proven by a sibling component. */
  baseId: string;
}

function numericVersionId(id: string): number | undefined {
  if (!/^\d+$/.test(id)) return undefined;
  const value = Number.parseInt(id, 10);
  return Number.isSafeInteger(value) ? value : undefined;
}

/**
 * Derive before/after boundaries for an in-scope-unchanged component from
 * immutable history: head is the newest feed version at or below the sibling
 * head bound, base the newest version strictly below the sibling base bound.
 * Returns undefined when the feed ids are not comparable or no version
 * satisfies a bound — the caller then keeps the explicit scope-missing
 * omission instead of inventing coverage.
 */
function deriveScopeSelection(
  ordered: readonly SourceVersionRef[],
  bounds: DerivedScopeBoundary,
): TransportSourceVersionSelection | undefined {
  const headBound = numericVersionId(bounds.headId);
  const baseBound = numericVersionId(bounds.baseId);
  if (headBound === undefined || baseBound === undefined) return undefined;
  const numeric = ordered.map((version) => ({
    version,
    numericId: numericVersionId(version.id),
  }));
  if (numeric.some(({ numericId }) => numericId === undefined)) {
    return undefined;
  }
  const newestFirst = [...numeric].reverse();
  const head = newestFirst.find(
    ({ numericId }) => numericId !== undefined && numericId <= headBound,
  )?.version;
  const base = newestFirst.find(
    ({ numericId }) => numericId !== undefined && numericId < baseBound,
  )?.version;
  if (!head || !base) return undefined;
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
      message: `No source version is attributed to the requested transport scope; boundaries are derived from sibling in-scope versions ${bounds.baseId}..${bounds.headId}. Head version ${head.id}${derivedFrom} is outside the requested scope.`,
    },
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
    .filter(({ candidate }) =>
      candidate.transports.some((transport) =>
        scope.has(transport.toUpperCase()),
      ),
    );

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
      ? deriveScopeSelection(ordered, derived)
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

type TransportObjectReference = ResolvedTransportObjects['objects'][number];

interface RepositoryObjectReference {
  pgmid: string;
  type: string;
  name: string;
  isDeleted: boolean;
  functionGroupName?: string;
  sourceObjectName?: string;
  sourceObjectType?: string;
  sourceDiscovery?: ObjectSourceDiscovery;
  resolutionDiagnostic?: TransportSourceDiagnostic;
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
  const encodedName = uri.slice(prefix.length).split('/')[0];
  if (!encodedName) return undefined;
  try {
    const name = decodeURIComponent(encodedName).trim().toUpperCase();
    return name || undefined;
  } catch {
    return undefined;
  }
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
// than LIMU/FUNC. Function-module source history belongs to its function
// group, whose identity is supplied by the ADT URI.
function resolveFuncGroupReference(
  reference: TransportObjectReference,
  rawType: string,
): RepositoryObjectReference | undefined {
  if (rawType !== 'FUNC') return undefined;
  const ownerName = repositoryNameFromUri(reference.uri, 'FUGR');
  if (!ownerName) return undefined;
  return {
    pgmid: 'R3TR',
    type: 'FUGR',
    name: ownerName,
    isDeleted: false,
  };
}

async function resolveFuncGroupBySearch(
  reference: TransportObjectReference,
  context: AdkContext,
): Promise<RepositoryObjectReference | undefined> {
  if (
    reference.pgmid.trim().toUpperCase() !== 'LIMU' ||
    reference.type.trim().toUpperCase() !== 'FUNC' ||
    reference.wbtype?.trim().toUpperCase().split('/')[0] !== 'FUGR'
  )
    return undefined;
  try {
    const result =
      (await context.client.adt.repository.informationsystem.search.quickSearch(
        { query: reference.name, maxResults: 10 },
      )) as Record<string, unknown>;
    // The quick-search response may nest references under
    // `objectReferences` or `mainObject`, or expose a top-level
    // `objectReference`. Accept all three shapes.
    const container =
      asRecord(result['objectReferences']) ?? asRecord(result['mainObject']);
    const raw = container?.['objectReference'] ?? result['objectReference'];
    const matches = (Array.isArray(raw) ? raw : [raw])
      .map(asRecord)
      .filter((item): item is Record<string, unknown> => Boolean(item));
    // Match by exact function-module name, then pick the first result
    // whose URI resolves to a FUGR owner. This avoids a same-named
    // non-FUGR object (e.g. FUGR/F) masking the valid function-group
    // result when it appears earlier in the response.
    const ownerName = matches
      .filter(
        (item) =>
          nonEmptyString(item['name'])?.toUpperCase() ===
          reference.name.trim().toUpperCase(),
      )
      .map((item) => repositoryNameFromUri(nonEmptyString(item['uri']), 'FUGR'))
      .find((name): name is string => Boolean(name));
    return ownerName
      ? {
          pgmid: 'R3TR',
          type: 'FUGR/FF',
          name: reference.name.trim().toUpperCase(),
          functionGroupName: ownerName,
          isDeleted: reference.isDeleted,
        }
      : undefined;
  } catch {
    return undefined;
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
      return unresolvedRepsReference(reference, {
        code: error.code,
        message: error.message,
      });
    }
    throw error;
  }

  const components = discoverSourceComponents(metadata, objectUri);
  if (components.length === 0) {
    return unresolvedRepsReference(reference, {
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
  const contextRef = asRecord(metadata['contextRef']);
  if (!contextRef) {
    return {
      pgmid: 'R3TR',
      type: 'PROG/I',
      name: includeName,
      isDeleted: reference.isDeleted,
      sourceDiscovery,
    };
  }

  const contextType = nonEmptyString(contextRef['type'])?.toUpperCase();
  const ownerName =
    nonEmptyString(contextRef['name'])?.trim().toUpperCase() ??
    repositoryNameFromUri(nonEmptyString(contextRef['uri']), 'PROG');
  if (
    !ownerName ||
    (contextType !== undefined &&
      contextType !== 'PROG' &&
      contextType !== 'PROG/P')
  ) {
    return unresolvedRepsOwnership(
      reference,
      'The standalone include metadata does not expose a usable main-program context reference.',
    );
  }

  return {
    pgmid: 'R3TR',
    type: 'PROG',
    name: ownerName,
    isDeleted: reference.isDeleted,
    sourceObjectName: includeName,
    sourceObjectType: 'PROG/I',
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
  { repoType: 'PROG', nameFallbackWbtypes: ['PROG/P'] },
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
 * Embedded function-group includes need their nested metadata resource for
 * both ownership proof and component history. ADK has no typed model for
 * that resource yet, so substituting the group main source would be wrong.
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
    return unresolvedRepsOwnership(
      reference,
      'The function-group embedded include has no typed ADK source-history resource; its owning group source is not a valid substitute.',
    );
  }

  for (const candidate of REPS_OWNERSHIP_CANDIDATES) {
    const ownerName = repsOwnerName(candidate, leafName, wbtype, uri);
    if (!ownerName) continue;
    if (candidate.repoType === 'PROG/I') {
      return resolveStandaloneIncludeReference(reference, ownerName, context);
    }
    return {
      pgmid: 'R3TR',
      type: candidate.repoType,
      name: ownerName,
      isDeleted: reference.isDeleted,
    };
  }

  return unresolvedRepsOwnership(reference);
}

/**
 * Resolve LIMU/MESS ownership only from explicit structural CTS evidence: a
 * wbtype whose main type is MSAG (accepting subtype forms such as MSAG/MS)
 * plus a URI under the messageclass endpoint from which the owner class name
 * is extracted. The composite MESS object name is never parsed. Rows missing
 * either evidence part fail closed as typed unsupported through the existing
 * resolution-diagnostic mechanism — absence of live SAP validation means "do
 * not infer", never "ignore explicit runtime evidence".
 */
function resolveMessReference(
  reference: TransportObjectReference,
): RepositoryObjectReference {
  const wbtype = reference.wbtype?.trim().toUpperCase();
  const hasMsagWbtypeEvidence = wbtype?.split('/')[0] === 'MSAG';
  const ownerName = hasMsagWbtypeEvidence
    ? repositoryNameFromUri(reference.uri, 'MSAG')
    : undefined;
  if (hasMsagWbtypeEvidence && ownerName) {
    return {
      pgmid: 'R3TR',
      type: 'MSAG',
      name: ownerName,
      // A deleted message leaf does not delete its owning message class,
      // so the owner object is never treated as deleted from this evidence.
      isDeleted: false,
    };
  }
  return unresolvedRepsReference(reference, {
    code: 'MESS_SOURCE_OWNER_UNRESOLVED',
    message:
      'The LIMU/MESS row does not carry enough explicit structural evidence (an MSAG wbtype and a messageclass URI) to identify its owning message class; ownership is never inferred from the composite message object name.',
  });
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

function programTextPoolNameFromUri(
  uri: string | undefined,
): string | undefined {
  if (!uri) return undefined;
  const match =
    /^\/sap\/bc\/adt\/textelements\/programs\/([^/?#]+)\/?(?:[?#].*)?$/i.exec(
      uri.trim(),
    );
  const encodedProgramName = match?.[1];
  if (!encodedProgramName) return undefined;
  try {
    return (
      decodeURIComponent(encodedProgramName).trim().toUpperCase() || undefined
    );
  } catch {
    return undefined;
  }
}

/** Resolve program text pools only from explicit same-name structural evidence. */
function resolveReptReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
): RepositoryObjectReference | undefined {
  if (pgmid !== 'LIMU' || rawType !== 'REPT') return undefined;
  const leafName = reference.name.trim().toUpperCase();
  const wbtype = reference.wbtype?.trim().toUpperCase();
  const uriName = programTextPoolNameFromUri(reference.uri);
  const fail = (message: string) => unresolvedReptOwnership(reference, message);

  if (reference.isDeleted) {
    return fail(
      'Deleted LIMU/REPT rows have no validated historical text-pool boundary semantics.',
    );
  }
  const validProgramName =
    /^[A-Z0-9_$]{1,30}$/.test(leafName) ||
    /^\/[A-Z0-9_]{1,10}\/[A-Z0-9_$]{1,30}$/.test(leafName);
  if (!validProgramName) {
    return fail(
      'The LIMU/REPT leaf name is absent, invalid, or composite; composite parsing is intentionally unsupported.',
    );
  }
  if (wbtype?.split('/')[0] === 'CLAS' || wbtype?.split('/')[0] === 'FUGR') {
    return fail(
      'The LIMU/REPT row is not owned by a program text pool; class and function-group pools are outside this slice.',
    );
  }
  if (reference.uri && !uriName) {
    return fail(
      'The LIMU/REPT URI is not a program textelements resource for the leaf name.',
    );
  }
  if (uriName && uriName !== leafName) {
    return fail(
      'The LIMU/REPT program textelements URI does not match the leaf name.',
    );
  }

  const hasWbtypeEvidence = wbtype === 'PROG/PX';
  if (!hasWbtypeEvidence && !uriName) {
    return fail(
      'The LIMU/REPT row does not carry explicit same-name PROG/PX ownership evidence.',
    );
  }
  if (wbtype && !hasWbtypeEvidence && uriName) {
    return fail(
      'The LIMU/REPT wbtype contradicts program textelements URI ownership evidence.',
    );
  }
  return {
    pgmid: 'R3TR',
    type: 'PROG/PX',
    name: leafName,
    isDeleted: false,
  };
}

function resolveLimuReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawType: string,
): RepositoryObjectReference | undefined {
  if (pgmid !== 'LIMU') return undefined;
  if (rawType === 'MESS') return resolveMessReference(reference);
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

function fallbackReference(
  reference: TransportObjectReference,
  pgmid: string,
  rawTypeFull: string,
): RepositoryObjectReference {
  const wbtype = reference.wbtype?.trim().toUpperCase();
  // An R3TR PROG entry with an explicit CTS workbench subtype keeps it:
  // PROG/I is an ABAP include routed through the program/includes
  // endpoint, PROG/P is a main program whose explicit subtype must also
  // disable the generic-PROG include fallback (the discovery fallback
  // only triggers for the bare PROG type).
  const type =
    pgmid === 'R3TR' &&
    rawTypeFull === 'PROG' &&
    (wbtype === 'PROG/I' || wbtype === 'PROG/P')
      ? wbtype
      : rawTypeFull;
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
): Promise<RepositoryObjectReference> {
  const pgmid = reference.pgmid.trim().toUpperCase();
  const rawTypeFull = reference.type.trim().toUpperCase();
  const rawType = rawTypeFull.split('/')[0] ?? '';
  return (
    resolveFuncGroupReference(reference, rawType) ??
    (await resolveFuncGroupBySearch(reference, context)) ??
    (await resolveRepsReference(reference, pgmid, rawType, context)) ??
    resolveReptReference(reference, pgmid, rawType) ??
    resolveLimuReference(reference, pgmid, rawType) ??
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
        ...(repository.sourceObjectType
          ? [repository.sourceObjectType.trim().toUpperCase()]
          : []),
        ...(repositoryMainType && repositoryMainType !== repositoryType
          ? [repositoryMainType]
          : []),
      ],
      selector.type,
    )
  );
}

/**
 * A direct repository-object row carries stronger ownership evidence than an
 * indirect leaf passthrough to the same repository object. This predicate is
 * deliberately MSAG-scoped: it exists to keep direct deleted message classes
 * fail-closed when a LIMU/MESS row for the same owner is also present.
 */
function isDirectMsagRepositoryRow(
  original: TransportObjectReference,
  repository: RepositoryObjectReference,
): boolean {
  return (
    repository.pgmid.trim().toUpperCase() === 'R3TR' &&
    repository.type.trim().toUpperCase() === 'MSAG' &&
    original.pgmid.trim().toUpperCase() === 'R3TR' &&
    original.type.trim().toUpperCase() === 'MSAG' &&
    original.name.trim().toUpperCase() === repository.name.trim().toUpperCase()
  );
}

type TransportObjectResolution = {
  original: TransportObjectReference;
  repository: RepositoryObjectReference;
  sourceTransport: string;
};

/**
 * Collapse two PROG-family resolutions that share one dedup key. The
 * explicit subtype (PROG/I, PROG/P) dominates a bare PROG reference of the
 * same name; deletion evidence from either side is preserved on the winning
 * reference, and the losing bare reference is reconciled to the winning
 * subtype so the inventory-resolutions audit list reports the same resolved
 * object identity for both rows. Two bare or two explicit-subtype
 * references keep the first match unchanged: two bare rows are plain
 * duplicates, and two different explicit subtypes of one name cannot
 * describe two real objects (programs and includes share the R3TR PROG
 * namespace), so the contradiction keeps the first row deterministically.
 * Returns the resolution to store, or undefined to keep the stored one.
 */
function collapseProgFamilyResolutions(
  existing: TransportObjectResolution,
  candidate: TransportObjectResolution,
): TransportObjectResolution | undefined {
  const candidateType = candidate.repository.type.trim().toUpperCase();
  const existingType = existing.repository.type.trim().toUpperCase();
  const candidateHasSubtype = candidateType.includes('/');
  const existingHasSubtype = existingType.includes('/');
  if (candidateHasSubtype === existingHasSubtype) {
    // Same specificity: keep the first match, but deletion evidence stays
    // sticky — a deleted REPS leaf maps to the whole-program deletion of
    // its owner, so a deleted duplicate must not be silently dropped by an
    // earlier non-deleted reference of the same object.
    if (candidate.repository.isDeleted && !existing.repository.isDeleted) {
      return {
        ...existing,
        repository: { ...existing.repository, isDeleted: true },
      };
    }
    return undefined;
  }
  const winner = candidateHasSubtype ? candidate : existing;
  const loser = candidateHasSubtype ? existing : candidate;
  // Reconcile the collapsed bare reference to the winning subtype so the
  // inventory-resolutions audit list reports the resolved identity.
  loser.repository.type = winner.repository.type;
  return {
    ...winner,
    repository: {
      ...winner.repository,
      // Deletion evidence from the collapsed side stays on the winner: a
      // deleted REPS leaf already maps to the whole-program deletion of its
      // owner, and a deleted direct row must not lose its deletion to a
      // subtype merge.
      isDeleted: winner.repository.isDeleted || loser.repository.isDeleted,
    },
  };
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

async function buildObjectEntries( // NOSONAR - SAP object manifest construction is branch-heavy; will be refactored in follow-up
  original: TransportObjectReference,
  repository: RepositoryObjectReference,
  sourceTransport: string,
  scopeTransportNumbers: readonly string[],
  ctx: AdkContext,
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
    return [
      unavailableEntry(
        baseIdentity,
        { id: 'object' },
        sourceTransport,
        'unsupported',
        repository.resolutionDiagnostic,
      ),
    ];
  }
  // R3TR CINS entries are SNOTE correction instructions bundled with an
  // R3TR NOTE object. They are not ABAP repository objects: ADT exposes no
  // resource for them and abapGit has no serializer, so there is nothing to
  // discover or materialize. Report them with a dedicated diagnostic instead
  // of the generic unsupported code so completeness reports stay actionable.
  if (baseIdentity.pgmid === 'R3TR' && baseIdentity.type === 'CINS') {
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
  const repositoryMainType = mainObjectType(repository.type);
  const isMetadataSnapshotType = isMetadataSnapshotEligibleRow(
    repositoryMainType,
    original,
    repository,
  );
  try {
    discovery =
      repository.sourceDiscovery ??
      (await discoverObjectSourceHistory(
        repository.sourceObjectName ?? repository.name,
        repository.sourceObjectType ?? sourceHistoryDiscoveryType(repository),
        ctx,
        false,
        repository.functionGroupName,
      ));
  } catch (error) {
    if (!(error instanceof ObjectSourceHistoryError)) throw error;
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
      isMetadataSnapshotType &&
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
      if (isMetadataSnapshotType) {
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

  // When the generic PROG metadata load fell back to a PROG/I include,
  // preserve the resolved subtype on the repository owner so the manifest
  // entry's repositoryObject.type reflects the actual ADT object. The
  // mutation is intentional: the same repository reference feeds the
  // inventory-resolutions audit list, which must report the resolved
  // subtype too. A repository that already carries a sourceDiscovery is a
  // context-owned include whose owner program is the repository object —
  // its discovery object describes the include source, not the owner, so
  // the owner type must stay PROG.
  if (
    repository.sourceDiscovery === undefined &&
    repository.type === 'PROG' &&
    discovery.object.type === 'PROG/I'
  ) {
    repository.type = 'PROG/I';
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
  const leafComponentName =
    repository.type === 'FUGR/FF'
      ? repository.name
      : repository.sourceObjectName;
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
    isMetadataSnapshotType &&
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
  const deferred: Array<{
    publicComponent: TransportSourceManifestComponent;
    versions: SourceVersionRef[];
    selection: TransportSourceVersionSelection;
  }> = [];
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
    try {
      versions = await ctx.client.services.sourceHistory.listVersions(
        component.versionsUri,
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
  const inScopeIds = deferred
    .filter(({ selection }) => selection.exact)
    .flatMap(({ versions }) =>
      versions
        .filter((version) =>
          version.transports.some((transport) =>
            scopeSet.has(transport.toUpperCase()),
          ),
        )
        .map((version) => version.id.toUpperCase()),
    );
  let derived: DerivedScopeBoundary | undefined;
  const numericInScopeIds = inScopeIds.map((id) => numericVersionId(id));
  if (
    inScopeIds.length > 0 &&
    numericInScopeIds.every((id) => id !== undefined)
  ) {
    let newestId: string | undefined;
    let oldestId: string | undefined;
    let newestNumeric = -1;
    let oldestNumeric = Number.MAX_SAFE_INTEGER;
    for (const [index, numericId] of numericInScopeIds.entries()) {
      const id = inScopeIds[index]!;
      if (numericId === undefined) continue;
      if (numericId > newestNumeric) {
        newestNumeric = numericId;
        newestId = id;
      }
      if (numericId < oldestNumeric) {
        oldestNumeric = numericId;
        oldestId = id;
      }
    }
    if (newestId && oldestId) derived = { headId: newestId, baseId: oldestId };
  }

  for (const candidate of deferred) {
    const selection =
      derived &&
      repository.type.trim().toUpperCase() !== 'PROG/PX' &&
      candidate.selection.diagnostic?.code ===
        'SOURCE_HISTORY_SCOPE_VERSION_MISSING'
        ? selectTransportSourceVersions(
            candidate.versions,
            scopeTransportNumbers,
            repository.isDeleted,
            derived,
          )
        : candidate.selection;
    entries.push(
      withRepositoryOwner(
        {
          object: identity,
          component: candidate.publicComponent,
          sourceTransport,
          ...selection,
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
        compareText(left.sourceTransport, right.sourceTransport) ||
        compareText(left.pgmid, right.pgmid) ||
        compareText(left.type, right.type) ||
        compareText(left.name, right.name),
    );
  const resolutions = await mapOrdered(
    resolved.objects.filter((reference) => !isNonSourceCtsObject(reference)),
    normalizeConcurrency(options.concurrency),
    async (original) => ({
      original,
      repository: await repositoryObjectReference(original, context),
      sourceTransport:
        resolved.sourceTransportMap.get(original.key) ?? requested[0] ?? '',
    }),
  );
  const selectedResolutions = resolutions.filter(({ original, repository }) =>
    manifestSelectorMatches(original, repository, options.selector),
  );
  const objectsByRepositoryKey = new Map<
    string,
    (typeof selectedResolutions)[number]
  >();
  for (const resolution of selectedResolutions) {
    const { repository } = resolution;
    // Collapse only within the PROG family: a generic R3TR PROG entry (no
    // wbtype) and a LIMU REPS leaf whose wbtype is PROG/I describe the same
    // repository include. FUGR (the group) and FUGR/FF (a function module)
    // are different objects and must keep distinct keys, so the main-type
    // collapse is limited to PROG and skipped whenever a function-group
    // owner is recorded. The source-object fields stay in the key so a
    // context-owned include leaf keeps its own include source next to its
    // owner program's source.
    const repositoryMainType = repository.type.trim().toUpperCase();
    const mainType = repositoryMainType.split('/')[0] ?? '';
    const collapseToMainType =
      mainType === 'PROG' && repository.functionGroupName === undefined;
    const key = JSON.stringify([
      repository.pgmid,
      collapseToMainType ? mainType : repository.type,
      repository.name,
      repository.sourceObjectType ?? '',
      repository.sourceObjectName ?? '',
    ]);
    const existing = objectsByRepositoryKey.get(key);
    if (collapseToMainType) {
      // Within the PROG family the explicit subtype dominates a bare PROG
      // reference of the same name; the collapse preserves deletion
      // evidence and reconciles the collapsed loser's subtype.
      const merged = existing
        ? collapseProgFamilyResolutions(existing, resolution)
        : resolution;
      if (merged) objectsByRepositoryKey.set(key, merged);
      continue;
    }
    // Keep first-match deduplication for ordinary collisions. The one scoped
    // exception is MSAG ownership evidence: a direct R3TR/MSAG row dominates
    // a LIMU/MESS passthrough regardless of inventory ordering. In particular,
    // a direct deleted MSAG must not lose to the non-deleted owner reference
    // synthesized for a message leaf.
    if (
      !existing ||
      (isDirectMsagRepositoryRow(resolution.original, repository) &&
        !isDirectMsagRepositoryRow(existing.original, existing.repository))
    ) {
      objectsByRepositoryKey.set(key, resolution);
    }
  }
  const objects = [...objectsByRepositoryKey.values()].sort(
    (left, right) =>
      compareText(left.repository.pgmid, right.repository.pgmid) ||
      compareText(left.repository.type, right.repository.type) ||
      compareText(left.repository.name, right.repository.name),
  );

  const perObjectEntries = await mapOrdered(
    objects,
    normalizeConcurrency(options.concurrency),
    ({ original, repository, sourceTransport }) =>
      buildObjectEntries(
        original,
        repository,
        sourceTransport,
        scopeTransports,
        context,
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
        compareText(left.sourceTransport, right.sourceTransport) ||
        compareText(left.object.pgmid, right.object.pgmid) ||
        compareText(left.object.type, right.object.type) ||
        compareText(left.object.name, right.object.name),
    ),
    entries: perObjectEntries.flat(),
  };
}
