/**
 * Usage References (where-used) service.
 *
 * Unifies the real SAP ADT 2-step POST flow shared by the CLI
 * `wb where-used` command and the MCP `find_references` tool:
 *
 *   1. POST /sap/bc/adt/repository/informationsystem/usageReferences/scope
 *   2. POST /sap/bc/adt/repository/informationsystem/usageReferences
 *
 * The older GET /usages endpoint does not exist on real SAP systems
 * (verified on a public trial system, 2025-11). The 2-step protocol is
 * documented in `@abapify/adt-contracts` usagereferences contract. When
 * `/scope` answers 404 (sub-resource absent on the target system), the
 * service falls back to the direct 1-step search POST without a scope.
 */

import type { AdtClientType } from '@abapify/adt-contracts';
import {
  buildUsageReferenceRequestXml,
  buildUsageReferenceRequestXmlWithoutScope,
  buildUsageScopeRequestXml,
} from '@abapify/adt-contracts';
import type { Element } from '@xmldom/xmldom';
import { DOMParser } from '@xmldom/xmldom';
import { assertAdtUri } from './source-history';

export interface UsageReference {
  uri?: string;
  parentUri?: string;
  name?: string;
  type?: string;
  packageName?: string;
  responsible?: string;
  isResult?: string;
  usageInformation?: string;
}

export interface UsageReferencesResult {
  numberOfResults?: string;
  description?: string;
  references: UsageReference[];
}

export interface FindUsageReferencesOptions {
  uri: string;
  version?: 'active' | 'inactive';
  maxResults?: number;
  /**
   * Package-name prefixes (e.g. `['Z', 'Y']`) applied while collecting the
   * result list, BEFORE the `maxResults` cap — filtering a pre-capped list
   * would silently drop in-prefix references beyond the first raw hits.
   * Omit it to keep every reference.
   */
  packagePrefixes?: readonly string[];
}

// XML namespace URIs per SAP ADT / W3C XML Namespaces spec. These are
// opaque identifiers used to disambiguate element names; they are NOT
// network endpoints and must match SAP's wire format byte-for-byte.
// https://www.w3.org/TR/xml-names/
const NS_USAGE = 'http://www.sap.com/adt/ris/usageReferences'; // NOSONAR: XML namespace identifier (not a URL)
const NS_CORE = 'http://www.sap.com/adt/core'; // NOSONAR: XML namespace identifier (not a URL)

/**
 * Validate the optional result cap. Non-integer, negative, or non-finite
 * values are caller mistakes; a clear RangeError beats silently returning
 * a truncated or empty list. CLI/MCP consumers normalize to their own
 * defaults before calling.
 */
function assertMaxResults(maxResults: number | undefined): void {
  if (maxResults === undefined) return;
  if (!Number.isInteger(maxResults) || maxResults < 0) {
    throw new RangeError(
      `maxResults must be a non-negative integer, got ${maxResults}.`,
    );
  }
}

/**
 * Validate the where-used target URI with a usage-references-specific
 * failure. Calling `assertAdtUri` directly would leak a
 * `SourceHistoryProtocolError` (source-history wording and code) to
 * where-used callers; wrap it so the whole service reports one clear
 * `RangeError` instead.
 */
function assertUsageReferenceUri(uri: string): string {
  try {
    return assertAdtUri(uri);
  } catch {
    throw new RangeError(
      'Usage-references URI must be a safe server-relative /sap/bc/adt/ path.',
    );
  }
}

/** Read one DOM attribute as `string | undefined` (empty → undefined). */
function attributeValue(element: Element, name: string): string | undefined {
  return element.getAttribute(name) || undefined;
}

/** Read one namespaced DOM attribute as `string | undefined`. */
function namespacedAttributeValue(
  element: Element,
  namespace: string,
  name: string,
): string | undefined {
  return element.getAttributeNS(namespace, name) || undefined;
}

/** Extract one `referencedObject` element into the typed reference shape. */
function parseReferencedObject(element: Element): UsageReference {
  const ref: UsageReference = {
    uri: attributeValue(element, 'uri'),
    parentUri: attributeValue(element, 'parentUri'),
    isResult: attributeValue(element, 'isResult'),
    usageInformation: attributeValue(element, 'usageInformation'),
  };
  const adtObject = element
    .getElementsByTagNameNS(NS_USAGE, 'adtObject')
    .item(0);
  if (adtObject) {
    ref.name = namespacedAttributeValue(adtObject, NS_CORE, 'name');
    ref.type = namespacedAttributeValue(adtObject, NS_CORE, 'type');
    ref.responsible = namespacedAttributeValue(
      adtObject,
      NS_CORE,
      'responsible',
    );
  }
  const packageRef = element
    .getElementsByTagNameNS(NS_CORE, 'packageRef')
    .item(0);
  if (packageRef) {
    ref.packageName = namespacedAttributeValue(packageRef, NS_CORE, 'name');
  }
  return ref;
}

/** Re-throw fatal XML diagnostics; recoverable diagnostics stay non-fatal. */
function rethrowFatalXmlDiagnostics(
  level: 'warning' | 'error' | 'fatalError',
  message: string,
): void {
  if (level === 'fatalError') {
    throw new Error(`XML parse error: ${message}`);
  }
}

/** Reject a well-formed document that is not a usageReferenceResult. */
function assertUsageResultRoot(root: Element): void {
  // A well-formed but foreign document (an HTML error page, a different ADT
  // resource) must not parse as an empty where-used result: require the
  // namespaced usageReferenceResult root explicitly.
  if (
    root.namespaceURI !== NS_USAGE ||
    root.localName !== 'usageReferenceResult'
  ) {
    throw new Error(
      'Unexpected response document: expected a usagereferences:usageReferenceResult root element.',
    );
  }
}

/**
 * Parse a `usagereferences:usageReferenceResult` XML document into a typed
 * result. Uses a real DOM parser (linear, namespace-aware) instead of
 * regexes — this avoids the super-linear backtracking patterns flagged by
 * S5852 / js/polynomial-redos.
 *
 * Fatal XML diagnostics throw instead of masquerading as an empty result;
 * recoverable `warning`/`error` diagnostics stay non-fatal.
 *
 * @param maxResults Optional non-negative integer cap. `0` yields an empty
 *   reference list. Invalid values (non-integer or negative) throw a
 *   `RangeError`; omit it for the complete result.
 */
export function parseUsageReferencesResult(
  xml: string,
  maxResults?: number,
): UsageReferencesResult {
  assertMaxResults(maxResults);

  const doc = new DOMParser({
    onError: rethrowFatalXmlDiagnostics,
  }).parseFromString(xml, 'text/xml');

  const root = doc.documentElement;
  if (!root) {
    throw new Error('XML parse produced no document element');
  }
  assertUsageResultRoot(root);
  const numberOfResults = attributeValue(root, 'numberOfResults');
  const description = attributeValue(root, 'resultDescription');

  const refs = doc.getElementsByTagNameNS(NS_USAGE, 'referencedObject');
  const references: UsageReference[] = [];
  for (let i = 0; i < refs.length; i++) {
    if (maxResults !== undefined && references.length >= maxResults) break;
    const element = refs.item(i);
    if (!element) continue;
    references.push(parseReferencedObject(element));
  }

  return { numberOfResults, description, references };
}

/**
 * Filter references by package-name prefixes (e.g. `['Z', 'Y']` for custom
 * objects, or `['/MYNS/']` for a custom namespace). Matching is
 * case-insensitive against the trimmed `packageName`; blank prefixes are
 * ignored, references without a package name are dropped while any prefix
 * filter is active, and input order is preserved. An empty (or all-blank)
 * prefix list returns every reference unchanged.
 */
export function filterReferencesByPackagePrefixes(
  references: readonly UsageReference[],
  prefixes: readonly string[],
): UsageReference[] {
  const normalized = prefixes
    .map((prefix) => prefix.trim().toUpperCase())
    .filter((prefix) => prefix.length > 0);
  if (normalized.length === 0) return [...references];
  return references.filter((ref) => {
    const packageName = ref.packageName?.trim().toUpperCase();
    if (!packageName) return false;
    return normalized.some((prefix) => packageName.startsWith(prefix));
  });
}

/**
 * Parse the search response and apply the package-prefix filter before the
 * maxResults cap. When no non-blank prefix filter is active the cap is
 * handed to the parser directly, so oversized responses stop materializing
 * at the cap; with an active filter the parser runs uncapped and the cap
 * truncates the filtered list instead (a pre-capped list would silently
 * drop in-prefix references beyond the first raw hits).
 */
function parseFilterAndCap(
  xml: string,
  options: Pick<FindUsageReferencesOptions, 'maxResults' | 'packagePrefixes'>,
): UsageReferencesResult {
  const prefixes = options.packagePrefixes;
  const prefixFilterActive = (prefixes ?? []).some(
    (prefix) => prefix.trim().length > 0,
  );
  const parsed = parseUsageReferencesResult(
    xml,
    prefixFilterActive ? undefined : options.maxResults,
  );
  if (!prefixFilterActive) return parsed;
  const filtered = filterReferencesByPackagePrefixes(
    parsed.references,
    prefixes ?? [],
  );
  return {
    ...parsed,
    references:
      options.maxResults === undefined
        ? filtered
        : filtered.slice(0, options.maxResults),
  };
}

/**
 * Whether a failed request carries HTTP status 404. Real failures surface
 * as `AdtError` (with a numeric `status`); duck-typing keeps the check
 * working for compatible error shapes from other transports.
 */
function isHttpNotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  return (error as { status?: unknown }).status === 404;
}

/**
 * Where-used service: runs the 2-step usageReferences POST flow and parses
 * the typed result. When the `/scope` sub-resource does not exist on the
 * target system (404), falls back to the direct 1-step search POST without
 * a scope element; every other scope failure propagates unchanged.
 */
export class UsageReferencesService {
  constructor(private readonly adt: AdtClientType) {}

  async findReferences(
    options: FindUsageReferencesOptions,
  ): Promise<UsageReferencesResult> {
    // Capture the validated URI once: a caller mutating `options.uri` while
    // the scope POST is pending must not redirect the search POST.
    const uri = assertUsageReferenceUri(options.uri);
    assertMaxResults(options.maxResults);
    // Capture an explicitly provided version once (same mutation guard
    // as the URI above): the 2-step flow defaults to 'active', but the
    // 1-step fallback forwards a version only when the caller asked
    // for one — otherwise the search POST omits the parameter entirely.
    const explicitVersion = options.version;
    const version = explicitVersion ?? 'active';

    // Step 1: fetch the default scope. Systems without the `/scope`
    // sub-resource answer 404 here; for those, skip straight to the
    // direct 1-step search POST (no scope element). Any other failure
    // propagates — a 404 from the search itself must not be masked.
    let requestXml: string;
    let searchParams: { uri: string; version?: string };
    try {
      const scopeXml =
        await this.adt.repository.informationsystem.usageReferences.scope.post(
          { uri, version },
          buildUsageScopeRequestXml(),
        );
      requestXml = buildUsageReferenceRequestXml(String(scopeXml));
      searchParams = { uri, version };
    } catch (error) {
      if (!isHttpNotFound(error)) throw error;
      requestXml = buildUsageReferenceRequestXmlWithoutScope();
      searchParams =
        explicitVersion === undefined
          ? { uri }
          : { uri, version: explicitVersion };
    }

    // Step 2: run the search, echoing the scope blob back (or scopeless
    // on the 1-step fallback path).
    const searchXml =
      await this.adt.repository.informationsystem.usageReferences.search.post(
        searchParams,
        requestXml,
      );

    return parseFilterAndCap(String(searchXml), options);
  }
}

export function createUsageReferencesService(
  adt: AdtClientType,
): UsageReferencesService {
  return new UsageReferencesService(adt);
}
