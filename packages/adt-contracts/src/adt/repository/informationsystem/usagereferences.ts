/**
 * ADT Repository Information System – Usage References (Where-Used List)
 *
 * The SAP ADT "where-used" service is NOT a simple GET — it is a two-step
 * POST flow discovered via sapcli (`sap/adt/whereused.py`) and confirmed
 * against a real TRL ABAP trial system:
 *
 *   1. POST /sap/bc/adt/repository/informationsystem/usageReferences/scope
 *        + query: uri=<objectUri>&version=active
 *        + Content-Type: application/vnd.sap.adt.repository.usagereferences.scope.request.v1+xml
 *        + Accept:       application/vnd.sap.adt.repository.usagereferences.scope.response.v1+xml
 *        + body: <usagereferences:usageScopeRequest>…</>
 *      → returns a <usagereferences:usageScopeResult> containing the
 *        backend-chosen object types, grade flags and an opaque `payload`
 *        blob (gzip-encoded) that must be echoed back in step 2.
 *
 *   2. POST /sap/bc/adt/repository/informationsystem/usageReferences
 *        + query: uri=<objectUri>&version=active
 *        + Content-Type: application/vnd.sap.adt.repository.usagereferences.request.v1+xml
 *        + Accept:       application/vnd.sap.adt.repository.usagereferences.result.v1+xml
 *        + body: <usagereferences:usageReferenceRequest>
 *                  <usagereferences:affectedObjects/>
 *                  <usagereferences:scope>…copy from step 1 result…</>
 *                </>
 *      → returns a <usagereferences:usageReferenceResult> with all hits.
 *
 * Body/response are passed as plain-text XML because the usagereferences
 * namespace is not yet represented as a typed `adt-schemas` XSD. Callers
 * parse the response themselves (see `find-references` MCP tool).
 *
 * Fallback (1-step): some SAP systems do not expose the `/scope`
 * sub-resource (the scope POST answers 404). On those systems the search
 * POST also accepts a request without a `<scope>` element — the backend
 * then computes its default scope itself. Callers that see a 404 from
 * step 1 can retry step 2 directly with
 * {@link buildUsageReferenceRequestXmlWithoutScope}.
 */

import { http, contract } from '../../../base';
import { textPlain } from '../../../helpers/text-schema';

/** Vendor MIME types — must match real SAP verbatim. */
export const SCOPE_REQUEST_MIME =
  'application/vnd.sap.adt.repository.usagereferences.scope.request.v1+xml';
export const SCOPE_RESPONSE_MIME =
  'application/vnd.sap.adt.repository.usagereferences.scope.response.v1+xml';
export const SEARCH_REQUEST_MIME =
  'application/vnd.sap.adt.repository.usagereferences.request.v1+xml';
export const SEARCH_RESPONSE_MIME =
  'application/vnd.sap.adt.repository.usagereferences.result.v1+xml';

// XML namespace URI per SAP ADT / W3C XML Namespaces spec — an opaque
// identifier, not a network endpoint. Must match SAP wire format exactly.
// https://www.w3.org/TR/xml-names/
export const USAGEREFS_NAMESPACE = 'http://www.sap.com/adt/ris/usageReferences'; // NOSONAR: XML namespace identifier (not a URL)

/**
 * Build the XML body for the step-1 scope request. sapcli always sends
 * an empty `<affectedObjects/>`; the backend doesn't inspect its content
 * and populates the result from the URI query parameter.
 */
export function buildUsageScopeRequestXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<usagereferences:usageScopeRequest xmlns:usagereferences="${USAGEREFS_NAMESPACE}">\n` +
    '  <usagereferences:affectedObjects/>\n' +
    '</usagereferences:usageScopeRequest>'
  );
}

/**
 * Re-tag the scope-result root element as `scope`, whatever prefix the
 * backend chose (`usagereferences:`, a camelCase variant such as
 * `usageReferences:`, or no prefix at all).
 *
 * Prefixed roots keep their prefix — and with it the xmlns declaration
 * carried on the retained root tag — by renaming only the local name.
 * An unprefixed root (the prolog-stripped document starts with it) is
 * renamed by slicing at the root open/close positions and supplying
 * the `usagereferences` prefix, which the enclosing request declares.
 * All scans are linear (`replaceAll`, `startsWith`, `lastIndexOf`); the
 * document interior — prefixed children and the opaque payload — is
 * never perturbed.
 */
function retagUsageScopeRoot(xml: string): string {
  const localName = 'usageScopeResult';
  const prefixed = xml.replaceAll(`:${localName}`, ':scope');
  const openTagStart = `<${localName}`;
  if (!prefixed.startsWith(openTagStart)) return prefixed;
  // Guard against a longer element name sharing this prefix.
  const boundary = prefixed[openTagStart.length];
  if (boundary !== undefined && !' \t\r\n>'.includes(boundary)) {
    return prefixed;
  }
  const closeTag = `</${localName}>`;
  const closeIndex = prefixed.lastIndexOf(closeTag);
  const head = `<usagereferences:scope${prefixed.slice(
    openTagStart.length,
    closeIndex === -1 ? undefined : closeIndex,
  )}`;
  return closeIndex === -1 ? head : `${head}</usagereferences:scope>`;
}

/**
 * Build the XML body for the step-2 search request by wrapping the raw
 * step-1 scope-result XML as a `<usagereferences:scope>` element inside
 * a `<usageReferenceRequest>`.
 *
 * We deliberately do string surgery instead of DOM manipulation because
 * the `payload` element contains base64-gzip content we must not perturb.
 * The re-tag is prefix-agnostic: any prefix (including camelCase variants
 * such as `usageReferences:`) or no prefix is accepted and only the local
 * name changes.
 */
export function buildUsageReferenceRequestXml(scopeResultXml: string): string {
  // Strip the XML prolog and outer usageScopeResult tags, re-tag as <scope>.
  // Use indexOf-based slicing for the prolog (linear, no regex backtracking).
  let noProlog = scopeResultXml;
  if (noProlog.startsWith('<?xml')) {
    const prologEnd = noProlog.indexOf('?>');
    if (prologEnd !== -1) {
      noProlog = noProlog.slice(prologEnd + 2).replace(/^\s+/, '');
    }
  }
  const scopeElement = retagUsageScopeRoot(noProlog);

  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<usagereferences:usageReferenceRequest xmlns:usagereferences="${USAGEREFS_NAMESPACE}">\n` +
    '  <usagereferences:affectedObjects/>\n' +
    `  ${scopeElement}\n` +
    '</usagereferences:usageReferenceRequest>'
  );
}

/**
 * Build the XML body for the direct (1-step) search request used when the
 * `/scope` sub-resource is unavailable (404): a `usageReferenceRequest`
 * with no `<scope>` element, so the backend computes its default scope.
 */
export function buildUsageReferenceRequestXmlWithoutScope(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<usagereferences:usageReferenceRequest xmlns:usagereferences="${USAGEREFS_NAMESPACE}">\n` +
    '  <usagereferences:affectedObjects/>\n' +
    '</usagereferences:usageReferenceRequest>'
  );
}

/**
 * Step 1: fetch the default scope for a given object URI.
 *
 * Typed body/response are plain XML strings — the contract provides
 * URL/header/method shape, callers provide the marshalled body via
 * {@link buildUsageScopeRequestXml}.
 */
const scope = contract({
  post: (params: { uri: string; version?: string }) =>
    http.post(
      '/sap/bc/adt/repository/informationsystem/usageReferences/scope',
      {
        query: {
          uri: params.uri,
          version: params.version ?? 'active',
        },
        body: textPlain,
        responses: { 200: undefined as unknown as string },
        headers: {
          Accept: SCOPE_RESPONSE_MIME,
          'Content-Type': SCOPE_REQUEST_MIME,
        },
      },
    ),
});

/**
 * Step 2: execute the where-used search using the scope blob from step 1.
 *
 * Unlike the scope step, this endpoint omits the `version` query
 * parameter entirely when the caller does not provide one: the direct
 * 1-step fallback (no scope available) must not invent a version the
 * caller never asked for. Callers running the 2-step flow pass their
 * version explicitly.
 */
const search = contract({
  post: (params: { uri: string; version?: string }) =>
    http.post('/sap/bc/adt/repository/informationsystem/usageReferences', {
      query: {
        uri: params.uri,
        ...(params.version !== undefined ? { version: params.version } : {}),
      },
      body: textPlain,
      responses: { 200: undefined as unknown as string },
      headers: {
        Accept: SEARCH_RESPONSE_MIME,
        'Content-Type': SEARCH_REQUEST_MIME,
      },
    }),
});

export const usageReferencesContract = {
  scope,
  search,
};

export type UsageReferencesContract = typeof usageReferencesContract;
