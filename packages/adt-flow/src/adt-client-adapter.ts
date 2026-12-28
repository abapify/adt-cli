import {
  buildTransportSourceManifest,
  createAdk,
  getObjectUri,
  type AdkFactory,
  type TransportObjectSelector,
  type TransportSourceManifest,
} from '@abapify/adk';
import {
  assertAdtUri,
  type AdtClient,
  type SourceVersionRef,
  type UsageReferencesResult,
} from '@abapify/adt-client';
import type { FormatPlugin } from '@abapify/adt-plugin';
import {
  AdtFlowError,
  type FlowCheckoutDependencies,
  type NoteImpactObjectRef,
} from './types';
import { dmeeLoadDiagnostic, isDmeeObjectType } from './dmee-diagnostic';

interface LoadableModel {
  load(): Promise<unknown>;
  package?: unknown;
}

interface PackageModel extends LoadableModel {
  superPackage?: { name?: unknown };
  applicationComponent?: { name?: unknown };
}

export interface AdtFlowAdapterOperations {
  buildManifest(
    transports: string[],
    options: { selector?: TransportObjectSelector; concurrency: number },
    context: { client: AdtClient },
  ): Promise<TransportSourceManifest>;
  createFactory(client: AdtClient): AdkFactory;
}

const DEFAULT_OPERATIONS: AdtFlowAdapterOperations = {
  buildManifest: buildTransportSourceManifest,
  createFactory: createAdk,
};

function loadable(value: unknown): value is LoadableModel {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { load?: unknown }).load === 'function'
  );
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim()
    ? value.trim().toUpperCase()
    : undefined;
}

export function repositoryType(pgmid: string, type: string): string {
  return pgmid.toUpperCase() === 'LIMU' && type.toUpperCase() === 'REPS'
    ? 'PROG'
    : type;
}

/** LIMU types whose transport name is anchored to an owning ABAP class. */
const CLASS_SUBOBJECT_TYPES = new Set([
  'METH',
  'CLSD',
  'CPUB',
  'CPRI',
  'CPRO',
  'CINC',
]);

/** The safe inventory URI, or undefined when absent or unsafe. */
function safeInventoryUri(uri: string | undefined): string | undefined {
  const raw = uri?.trim();
  if (!raw) return undefined;
  try {
    return assertAdtUri(raw);
  } catch {
    // An unsafe inventory URI is ignored; resolution continues below.
    return undefined;
  }
}

/** Normalized identity of one touched object, or undefined without a name. */
function normalizedImpactIdentity(
  object: NoteImpactObjectRef,
): { pgmid: string; type: string; name: string } | undefined {
  const name = object.name.trim();
  if (!name) return undefined;
  return {
    pgmid: object.pgmid.trim().toUpperCase(),
    type: object.type.trim().toUpperCase(),
    name,
  };
}

/** Owner type hint for registry lookups: the wbtype subtype, else the type. */
function ownerTypeHint(object: NoteImpactObjectRef, fallback: string): string {
  return object.wbtype?.trim().toUpperCase() || fallback;
}

/** LIMU sub-objects whose transport name is anchored to an owning class. */
function isClassSubobject(pgmid: string, type: string): boolean {
  return pgmid === 'LIMU' && CLASS_SUBOBJECT_TYPES.has(type);
}

/** LIMU source leaves whose owner is a program or function group. */
function isProgramSourceLeaf(pgmid: string, type: string): boolean {
  return pgmid === 'LIMU' && (type === 'REPS' || type === 'REPT');
}

/**
 * Extract the owning class name from a class sub-object transport name.
 * CTS pads names to fixed width and separates the member with `->`, an
 * equals sign, or whitespace, e.g. `'CL_DEMO_STANDARD     ->CHECK'`.
 */
export function extractOwningClassName(name: string): string | undefined {
  const prefix =
    name
      .trim()
      .split(/->|\s|=/)[0]
      ?.trim() ?? '';
  return prefix ? prefix.toUpperCase() : undefined;
}

/** The main (pre-subtype) part of an ADT/CTS object type. */
function mainTypeOf(type: string): string {
  return type.trim().toUpperCase().split('/')[0] ?? '';
}

/** The quickSearch main type expected for a transport object type. */
function expectedSearchMainType(type: string): string {
  return type === 'FUNC' ? 'FUGR' : mainTypeOf(type);
}

/**
 * FUNC resolution must land in the function-group area: group roots,
 * `fmodules` leaves and `includes` leaves all live under this subtree. A
 * same-named hit surfaced from any other ADT area (programs, classes, ...)
 * carries a URI that does not own the function and must not be accepted. A
 * prefix-only check would admit malformed shapes (no group name, an empty
 * group segment hiding another area), so the group segment must be non-empty,
 * every segment must be non-empty, and a leaf path must name the known
 * `fmodules`/`includes` sub-area plus its object — a bare collection path
 * (`/groups/g/fmodules`) names no function and must not win a hit.
 */
const FUNC_AREA_URI_PREFIX = '/sap/bc/adt/functions/groups/';

/** Leaf sub-areas that can own a FUNC-family object inside the group area. */
const FUNC_AREA_SUBAREAS = new Set(['fmodules', 'includes']);

/** Whether a safe search URI points into the /functions/groups/ subtree. */
function isFunctionGroupAreaUri(uri: string): boolean {
  if (!uri.startsWith(FUNC_AREA_URI_PREFIX)) return false;
  const segments = uri.slice(FUNC_AREA_URI_PREFIX.length).split('/');
  // The first segment is the group name; a deeper path is the leaf sub-area
  // plus its non-empty object name.
  if (!segments[0]) return false;
  if (segments.some((segment) => !segment)) return false;
  if (segments.length < 3) return segments.length === 1;
  const subArea = segments[1];
  return subArea !== undefined && FUNC_AREA_SUBAREAS.has(subArea);
}

/**
 * Lowercase percent-encoded slashes to match SAP ADT's canonical URI
 * encoding. `encodeURIComponent` emits uppercase `%2F`, while SAP canonical
 * URIs use lowercase `%2f`, e.g.
 * `/sap/bc/adt/oo/classes/%2fdemo%2fcl_standard`.
 */
export function normalizeAdtUriEncoding(uri: string): string {
  return uri.replaceAll('%2F', '%2f');
}

/** Known-safe HTTP reason phrases allowed into persisted error summaries. */
const HTTP_REASON_PHRASES = new Set([
  'OK',
  'Created',
  'Accepted',
  'No Content',
  'Moved Permanently',
  'Found',
  'Not Modified',
  'Bad Request',
  'Unauthorized',
  'Forbidden',
  'Not Found',
  'Method Not Allowed',
  'Conflict',
  'Gone',
  'Precondition Failed',
  'Unsupported Media Type',
  'Too Many Requests',
  'Internal Server Error',
  'Not Implemented',
  'Bad Gateway',
  'Service Unavailable',
  'Gateway Timeout',
]);

/**
 * Keep only a known-safe HTTP reason phrase (e.g. `'Not Found'`); any other
 * text — including credential-like word sequences — is dropped.
 */
function safeHttpStatusText(value: string): string | undefined {
  const trimmed = value.trim();
  return HTTP_REASON_PHRASES.has(trimmed) ? trimmed : undefined;
}

/**
 * Keep only a short single-token PascalCase ADT exception type name (e.g.
 * `ExceptionResourceNoAccess`). Hostname-like, IP-like, and namespaced
 * dotted values are rejected so infrastructure details cannot be persisted.
 */
function safeExceptionType(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().slice(0, 80);
  return /^[A-Z][A-Za-z0-9_]*$/.test(trimmed) ? trimmed : undefined;
}

/** Keep only a short uppercase system-style error code (e.g. `'ECONNREFUSED'`). */
function safeErrorCode(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().slice(0, 60);
  return /^[A-Z][A-Z0-9_]*$/.test(trimmed) ? trimmed : undefined;
}

/** Safe `HTTP <status>[ <statusText>]` prefix, or undefined when absent/invalid. */
function safeHttpStatusPrefix(
  record: Record<string, unknown>,
): string | undefined {
  const status = record['status'];
  if (typeof status !== 'number' || !Number.isInteger(status)) return undefined;
  if (status < 100 || status > 599) return undefined;
  const statusText =
    typeof record['statusText'] === 'string'
      ? safeHttpStatusText(record['statusText'])
      : undefined;
  return statusText ? `HTTP ${status} ${statusText}` : `HTTP ${status}`;
}

/** Safe `(exceptionType)` suffix, or undefined when absent or not identifier-like. */
function safeExceptionTypeSuffix(
  record: Record<string, unknown>,
): string | undefined {
  const exception = record['exception'];
  const type =
    typeof exception === 'object' && exception !== null
      ? (exception as Record<string, unknown>)['type']
      : undefined;
  const safe = safeExceptionType(type);
  return safe ? `(${safe})` : undefined;
}

/** Safe `code=<code>` suffix, or undefined when absent or not identifier-like. */
function safeErrorCodeSuffix(
  record: Record<string, unknown>,
): string | undefined {
  const code = safeErrorCode(record['code']);
  return code ? `code=${code}` : undefined;
}

/** Maximum cause-chain depth walked for safe diagnostics. */
const SAFE_ERROR_CAUSE_DEPTH = 4;

/** The `code` field of an error-shaped value, or undefined. */
function errorCodeOf(error: unknown): unknown {
  if (typeof error !== 'object' || error === null) return undefined;
  return (error as { code?: unknown }).code;
}

/**
 * Whether the failure is an immutable-source size cap: either the typed
 * service error or its adapter-level twin. Such failures are never retried
 * and are reported as a size diagnostic rather than a generic read failure.
 */
function isSourceTooLargeError(error: unknown): boolean {
  const code = errorCodeOf(error);
  return (
    code === 'SOURCE_VERSION_TOO_LARGE' || code === 'ADT_RESPONSE_TOO_LARGE'
  );
}

/**
 * Failures that must never become a partial omission: execution
 * cancellation (the adapter surfaces aborts as `AbortError`), unsafe-URI
 * protocol checks (`SourceHistoryProtocolError`), and invalid-argument
 * bugs (`RangeError`). These rethrow unchanged so they always fail closed.
 */
function isFailClosedSourceReadError(error: unknown): boolean {
  if (error instanceof RangeError) return true;
  if (!(error instanceof Error)) return false;
  return (
    error.name === 'AbortError' || error.name === 'SourceHistoryProtocolError'
  );
}

/**
 * Summarize safe, credential-free diagnostic metadata from a thrown SAP
 * error: an integer HTTP status with a short status text, the ADT exception
 * type, and a string error code. The walk follows `error.cause` (bounded
 * depth, cycle-safe) so transport codes nested under a Node/Undici
 * `TypeError: fetch failed` are captured too. Full URLs, hostnames, headers,
 * tokens and raw bodies are never included, so the summary is safe to embed
 * in user-facing error messages. Returns undefined when nothing safe is
 * found.
 */
/** The bounded, cycle-safe chain of error nodes reached via `cause`. */
function safeErrorCauseChain(error: unknown): Record<string, unknown>[] {
  const chain: Record<string, unknown>[] = [];
  const visited = new Set<object>();
  let current: unknown = error;
  for (let depth = 0; depth < SAFE_ERROR_CAUSE_DEPTH; depth++) {
    if (typeof current !== 'object' || current === null) break;
    if (visited.has(current as object)) break;
    visited.add(current as object);
    const record = current as Record<string, unknown>;
    chain.push(record);
    current = record['cause'];
  }
  return chain;
}

/** Append one error node's safe parts, skipping already-seen values. */
function appendSafeErrorParts(
  parts: string[],
  record: Record<string, unknown>,
): void {
  for (const part of [
    safeHttpStatusPrefix(record),
    safeExceptionTypeSuffix(record),
    safeErrorCodeSuffix(record),
  ]) {
    if (part !== undefined && !parts.includes(part)) parts.push(part);
  }
}

/**
 * Summarize safe, credential-free diagnostic metadata from a thrown SAP
 * error: an integer HTTP status with a short status text, the ADT exception
 * type, and a string error code. The walk follows `error.cause` (bounded
 * depth, cycle-safe) so transport codes nested under a Node/Undici
 * `TypeError: fetch failed` are captured too. Full URLs, hostnames, headers,
 * tokens and raw bodies are never included, so the summary is safe to embed
 * in user-facing error messages. Returns undefined when nothing safe is
 * found.
 */
export function summarizeSafeSapError(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const parts: string[] = [];
  for (const record of safeErrorCauseChain(error)) {
    appendSafeErrorParts(parts, record);
  }
  return parts.length > 0 ? parts.join(' ') : undefined;
}

interface SearchObjectReference {
  name?: string;
  type?: string;
  uri?: string;
  packageName?: string;
}

/** Whether one search reference's name matches the query exactly. */
function referenceMatchesName(
  reference: SearchObjectReference,
  target: string,
): boolean {
  return reference.name?.trim().toUpperCase() === target;
}

/** Whether one search reference's type matches the expected main type. */
function referenceMatchesType(
  reference: SearchObjectReference,
  expectedMainType: string,
): boolean {
  return mainTypeOf(reference.type ?? '') === expectedMainType;
}

/** The `objectReference` payload of one search-response container shape. */
function searchReferencesPayload(record: Record<string, unknown>): unknown {
  const wrapped = record['objectReferences'];
  if (wrapped && typeof wrapped === 'object' && !Array.isArray(wrapped)) {
    return (wrapped as Record<string, unknown>)['objectReference'];
  }
  if ('objectReference' in record) return record['objectReference'];
  const main = record['mainObject'];
  if (main && typeof main === 'object' && !Array.isArray(main)) {
    return (main as Record<string, unknown>)['objectReference'];
  }
  return undefined;
}

/**
 * Extract object references from ADT quickSearch response variants. The
 * contract parses `adtcore:objectReferences` into a wrapped container, but
 * callers historically also see flat and `mainObject` shapes — keep all of
 * them working, mirroring the CLI/MCP search helpers.
 */
function extractSearchObjectReferences(
  results: unknown,
): SearchObjectReference[] {
  if (Array.isArray(results)) {
    return results as SearchObjectReference[];
  }
  if (typeof results !== 'object' || results === null) return [];
  const raw = searchReferencesPayload(results as Record<string, unknown>);
  if (!raw || typeof raw !== 'object') return [];
  return Array.isArray(raw)
    ? (raw as SearchObjectReference[])
    : [raw as SearchObjectReference];
}

interface PackageFields {
  superPackage?: string;
  applicationComponent?: string;
}

/** Bind the pure flow service ports to one authenticated ADT client. */
export function createAdtFlowDependencies(
  client: AdtClient,
  format: FormatPlugin,
  operations: AdtFlowAdapterOperations = DEFAULT_OPERATIONS,
): FlowCheckoutDependencies {
  const factory = operations.createFactory(client);
  const modelCache = new Map<string, Promise<PackageModel>>();

  async function loadPackageModel(
    name: string,
  ): Promise<{ model: PackageModel; calls: number }> {
    let promise = modelCache.get(name);
    if (promise) {
      const model = await promise;
      return { model, calls: 0 };
    }
    promise = (async () => {
      const model = factory.get(name, 'DEVC/K');
      if (!loadable(model)) {
        throw new AdtFlowError(
          'object_metadata_unavailable',
          'ADT returned an unsupported package metadata model.',
        );
      }
      try {
        await model.load();
      } catch {
        throw new AdtFlowError(
          'sap_operation_failed',
          'SAP ADT package metadata retrieval failed.',
        );
      }
      return model as PackageModel;
    })();
    modelCache.set(name, promise);
    const model = await promise;
    return { model, calls: 1 };
  }

  function packageFields(model: PackageModel): PackageFields {
    return {
      superPackage: text(model.superPackage?.name),
      applicationComponent: text(model.applicationComponent?.name),
    };
  }

  async function packageContext(
    leafPackage: string,
  ): Promise<{ path: string[]; applicationComponent?: string; calls: number }> {
    const path: string[] = [];
    const seen = new Set<string>();
    let current: string | undefined = leafPackage;
    let applicationComponent: string | undefined;
    let calls = 0;

    while (current) {
      if (seen.has(current) || path.length >= 64) {
        throw new AdtFlowError(
          'object_metadata_unavailable',
          'The ADT package hierarchy is cyclic or exceeds the supported depth.',
        );
      }
      seen.add(current);
      path.unshift(current);

      const { model, calls: loadCalls } = await loadPackageModel(current);
      calls += loadCalls;
      const fields = packageFields(model);
      applicationComponent ??= fields.applicationComponent;
      current = fields.superPackage;
    }

    return {
      path,
      ...(applicationComponent ? { applicationComponent } : {}),
      calls,
    };
  }

  /**
   * Resolve a class sub-object to its owning class URI. Plain class names go
   * straight to the registry; namespaced classes prefer the canonical
   * quickSearch URI with a lowercase-`%2f` registry fallback.
   */
  async function resolveClassSubobjectUri(
    name: string,
  ): Promise<string | undefined> {
    const className = extractOwningClassName(name);
    if (!className) return undefined;
    if (className.includes('/')) {
      return quickSearchFirstUri(className, 'CLAS', 'CLAS', className);
    }
    return getObjectUri('CLAS', className);
  }

  /** Registry URI first, quickSearch fallback for plain (non-namespaced) names. */
  function resolvePlainUri(
    hint: string,
    name: string,
  ): Promise<string | undefined> {
    const direct = getObjectUri(hint, name);
    return direct !== undefined
      ? Promise.resolve(direct)
      : quickSearchExactUri(name);
  }

  /**
   * Namespaced names prefer the canonical quickSearch URI and fall back to a
   * registry-constructed URI with SAP's lowercase `%2f` encoding; plain
   * names go registry-first with a quickSearch fallback.
   */
  async function resolveNamespacedAwareUri(
    hint: string,
    name: string,
  ): Promise<string | undefined> {
    if (name.includes('/')) {
      return quickSearchFirstUri(name, mainTypeOf(hint), hint, name);
    }
    return resolvePlainUri(hint, name);
  }

  /** Route one normalized touched-object identity to its resolver. */
  async function resolveImpactIdentityUri(
    object: NoteImpactObjectRef,
    identity: { pgmid: string; type: string; name: string },
  ): Promise<string | undefined> {
    const { pgmid, type, name } = identity;
    if (isClassSubobject(pgmid, type)) {
      return resolveClassSubobjectUri(name);
    }
    if (type === 'FUNC') {
      return quickSearchExactUri(
        name,
        expectedSearchMainType(type),
        isFunctionGroupAreaUri,
      );
    }
    if (isProgramSourceLeaf(pgmid, type)) {
      // A source leaf's owner cannot be derived from the leaf name alone:
      // keep PROG-family leaves (which share the owner name) registry-first,
      // and prefer the type-filtered search hit for the leaf object itself
      // (fallback: the hint-based registry) for every other hint.
      const hint = ownerTypeHint(object, 'PROG');
      return mainTypeOf(hint) === 'PROG' && !name.includes('/')
        ? resolvePlainUri(hint, name)
        : quickSearchFirstUri(name, 'PROG', hint, name);
    }
    return resolveNamespacedAwareUri(ownerTypeHint(object, type), name);
  }

  /**
   * Resolve the ADT URI for one SAP Note touched object without throwing on
   * normal unresolved objects. A safe inventory URI wins with zero network
   * calls; otherwise registry-based construction is tried before the
   * quickSearch fallback (function modules and includes have no registry
   * endpoint of their own). Namespaced names (`/DEMO/...`) prefer the
   * canonical quickSearch URI and fall back to a registry URI with SAP's
   * lowercase `%2f` encoding.
   */
  async function resolveNoteObjectUri(
    object: NoteImpactObjectRef,
  ): Promise<string | undefined> {
    const fromInventory = safeInventoryUri(object.uri);
    if (fromInventory) return fromInventory;
    const identity = normalizedImpactIdentity(object);
    if (!identity) return undefined;
    return resolveImpactIdentityUri(object, identity);
  }

  /**
   * Prefer the canonical URI from quickSearch (filtered to `searchType`)
   * and fall back to a registry-constructed URI with SAP's lowercase `%2f`
   * encoding when the search returns nothing or fails.
   */
  async function quickSearchFirstUri(
    query: string,
    searchType: string,
    fallbackType: string,
    fallbackName: string,
  ): Promise<string | undefined> {
    try {
      const searched = await quickSearchExactUri(query, searchType);
      if (searched) return searched;
    } catch {
      // Search failure falls back to the constructed URI below.
    }
    const fallback = getObjectUri(fallbackType, fallbackName);
    return fallback ? normalizeAdtUriEncoding(fallback) : undefined;
  }

  /**
   * Resolve the canonical URI for one object name through quickSearch. When
   * `expectedMainType` is given, only references whose type matches that
   * main type are accepted, so a same-named object of another type can never
   * hijack the resolution. When `isAcceptedUri` is given, a reference whose
   * safe URI fails the predicate is skipped the same way, so the remaining
   * results stay candidates.
   */
  async function quickSearchExactUri(
    query: string,
    expectedMainType?: string,
    isAcceptedUri: (uri: string) => boolean = () => true,
  ): Promise<string | undefined> {
    let searchResult: unknown;
    try {
      searchResult =
        await client.adt.repository.informationsystem.search.quickSearch({
          query,
          maxResults: 10,
        });
    } catch (error) {
      const detail = summarizeSafeSapError(error);
      throw new AdtFlowError(
        'sap_operation_failed',
        detail
          ? `SAP ADT object search failed: ${detail}`
          : 'SAP ADT object search failed.',
      );
    }
    const target = query.trim().toUpperCase();
    for (const reference of extractSearchObjectReferences(searchResult)) {
      if (!referenceMatchesName(reference, target)) continue;
      if (
        expectedMainType &&
        !referenceMatchesType(reference, expectedMainType)
      ) {
        continue;
      }
      const uri = reference.uri?.trim();
      if (!uri) continue;
      let safeUri: string;
      try {
        safeUri = assertAdtUri(uri);
      } catch {
        // Unsafe search URI — keep looking at the remaining results.
        continue;
      }
      if (!isAcceptedUri(safeUri)) continue;
      return safeUri;
    }
    return undefined;
  }

  async function findUsageReferences(options: {
    uri: string;
    maxResults?: number;
  }): Promise<UsageReferencesResult> {
    try {
      return await client.services.usageReferences.findReferences(options);
    } catch (error) {
      const detail = summarizeSafeSapError(error);
      throw new AdtFlowError(
        'sap_operation_failed',
        detail
          ? `SAP ADT usage-references retrieval failed: ${detail}`
          : 'SAP ADT usage-references retrieval failed.',
      );
    }
  }

  return {
    format,
    resolveNoteObjectUri,
    findUsageReferences,
    async buildManifest(transports, options) {
      try {
        return await operations.buildManifest(
          transports,
          {
            selector: {
              pgmid: ['R3TR', 'LIMU'],
              ...(options.objectTypes?.length
                ? { type: options.objectTypes }
                : {}),
            },
            concurrency: options.concurrency,
          },
          { client },
        );
      } catch {
        throw new AdtFlowError(
          'sap_operation_failed',
          'SAP ADT transport source-manifest construction failed.',
        );
      }
    },
    async readSource(
      version: SourceVersionRef,
      maxBytes: number,
      context?: { object?: string; component?: string },
    ) {
      try {
        return await client.services.sourceHistory.readVersionSourceBounded(
          version.sourceUri,
          maxBytes,
          version.contentType,
        );
      } catch (error) {
        // Cancellation, unsafe-URI protocol failures, and invalid-argument
        // bugs fail closed: never converted into a partial omission.
        if (isFailClosedSourceReadError(error)) throw error;
        const summary = summarizeSafeSapError(error);
        throw new AdtFlowError(
          'sap_operation_failed',
          summary
            ? `SAP ADT immutable source retrieval failed (${summary}).`
            : 'SAP ADT immutable source retrieval failed.',
          {
            diagnostic: isSourceTooLargeError(error)
              ? 'SOURCE_VERSION_TOO_LARGE'
              : 'SOURCE_VERSION_READ_FAILED',
            versionId: version.id,
            ...(context?.object ? { object: context.object } : {}),
            ...(context?.component ? { component: context.component } : {}),
          },
        );
      }
    },
    async loadObject(identity) {
      const model = factory.get(
        identity.name,
        identity.adtType ?? repositoryType(identity.pgmid, identity.type),
      );
      if (!loadable(model)) {
        throw new AdtFlowError(
          'object_metadata_unavailable',
          'ADT returned an unsupported object metadata model.',
          { object: identity.canonical },
        );
      }
      try {
        await model.load();
      } catch (error) {
        const diagnostic = isDmeeObjectType(identity.adtType ?? identity.type)
          ? dmeeLoadDiagnostic(error)
          : undefined;
        throw new AdtFlowError(
          'sap_operation_failed',
          'SAP ADT object metadata retrieval failed.',
          {
            object: identity.canonical,
            ...(diagnostic ? { diagnostic } : {}),
          },
        );
      }
      const packageName = text(model.package) ?? text(identity.packageName);
      const isDmee = isDmeeObjectType(identity.adtType ?? identity.type);
      // R3TR/DMEE format trees are non-TADIR workbench objects: real
      // systems carry no package row for them and quick search returns no
      // hit, so a packageless DMEE snapshot is complete evidence — never
      // invent a package. Package-scoped checkouts still exclude it via
      // the manifest package filter.
      if (!packageName && isDmee) {
        return {
          object: model,
          packagePath: [],
          metadataCalls: 1,
        };
      }
      if (!packageName) {
        throw new AdtFlowError(
          'object_metadata_unavailable',
          'The object has no usable package assignment.',
          { object: identity.canonical },
        );
      }
      const context = await packageContext(packageName);
      return {
        object: model,
        packagePath: context.path,
        metadataCalls: context.calls + 1,
        ...(context.applicationComponent
          ? { applicationComponent: context.applicationComponent }
          : {}),
      };
    },
  };
}
