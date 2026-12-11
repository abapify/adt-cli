# Design: truthful bounded package object listings

## Verified API evidence

The typed contract at
`packages/adt-contracts/src/adt/repository/informationsystem/search.ts` exposes
`quickSearch({ query, maxResults?, packageName?, objectType? })` and parses the
response as `adtcore`. The SAP `adtcore` XSD models `objectReferences` as an
unbounded list with no modeled total-count or truncation attribute. Therefore
the implementation must not invent `totalCount` or claim exact package totals.

The pre-change MCP implementation had two divergent copies of the same broad
pattern:

- `executePackageRead` used `maxResults: 1000` for `includeObjects=true` and
  exposed `count` as the post-filter returned array length.
- `list_package_objects` used caller-controlled `maxResults` (default 200) and
  exposed the same kind of post-filter count.

Both filtered `DEVC/K` package rows and rows whose `packageName` conflicted
with the requested package after receiving the quickSearch response.

## Shared operation boundary

The root MCP defect is shared listing semantics, so the minimal architectural
fix is a transport-agnostic operation in `@abapify/adt-services`:

`listPackageObjectsBounded(client, { packageName, objectType?, maxResults })`

`adt-mcp` remains a thin adapter and passes explicit limits: 1000 for package
overview/get-package object inclusion, and the validated caller limit (default 200) for `list_package_objects`. The quickSearch object-reference envelope
extraction used by the service, pre-existing MCP search utilities, and the
existing `normalizeSearchResults` consumers is centralized in `adt-services`
rather than copied. There is no dependency from
`adt-services` or `adt-cli` back to `adt-mcp`.

ADK `AdkPackage.getObjects()/getSubpackages()` and CLI package commands are
adjacent but distinct public behavior. ADK currently returns bare arrays and
CLI renders counts derived from those arrays. Making those arrays truthful
would require either a breaking return-shape change or parallel metadata API
across ADK and CLI. That broader contract redesign is deliberately outside this
change; the MCP output contract can be corrected without unsafe public API
churn. This change therefore does not claim that ADK/CLI package counts are
complete.

## Output contract

The service returns:

```json
{
  "objects": [],
  "count": 0,
  "objectListing": {
    "returnedCount": 0,
    "limit": 200,
    "requestedMaxResults": 201,
    "rawResultCount": 0,
    "filteredResultCount": 0,
    "completeness": "complete",
    "totalCount": null,
    "totalCountAvailable": false
  }
}
```

`count` is retained for backward compatibility and is exactly the number of
rows in `objects`; it is not a package total. `objectListing.returnedCount` is
the same value under an explicit name. `limit` is the maximum number of rows
returned to the caller. `requestedMaxResults` is the one-extra probe sent to
quickSearch (`limit + 1`). `rawResultCount` is the number of quickSearch rows
before local package filtering. `filteredResultCount` is the number after
local package filtering but before applying the display limit.

`totalCountAvailable` is always false for this contract because quickSearch
does not model total-count evidence. `totalCount` is null rather than a number.

## Tri-state completeness evidence

The service requests one more row than the display limit and returns at most
`limit` rows after the existing local filters.

- `complete`: `rawResultCount <= limit`. The probe response did not reach the
  one-extra request window, so this response contains no overflow evidence.
  This is a statement about available quickSearch evidence, not an exact total
  or proof against undocumented server behavior.
- `truncated`: `filteredResultCount > limit`. Rows surviving the local package
  filter were necessarily omitted by the display limit.
- `unknown`: `rawResultCount > limit` while `filteredResultCount <= limit`.
  The probe window was filled, but rows filtered out locally make it impossible
  to know whether additional objects satisfying the local filter existed beyond
  the bounded server response.

The post-filter trap is explicit: a response full of rows later excluded as
`DEVC/K` or wrong-package rows must not be called complete merely because few
rows remain after filtering. Exact-limit output is only `complete` when the
one-extra probe came back below the probe window; equality with the display
limit alone is not treated as overflow.

`objectType` remains a server-side quickSearch filter. The local post-filter
semantics intentionally preserve the pre-existing behavior: exclude exact
`DEVC/K` rows and rows with a conflicting non-empty `packageName`; rows without
`packageName` remain included.

Package names are canonicalized to uppercase once inside the service and that
same canonical value is used for the quickSearch query and local filtering.
This removes the pre-existing divergence between `get_package` and
`list_package_objects` input casing without changing the filter semantics.

## Validation

`list_package_objects.maxResults` must be an integer in
`[1, Number.MAX_SAFE_INTEGER - 1]`. The upper bound is not a business cap; it
keeps `limit + 1` exactly representable as a JavaScript safe integer. The
service validates the same invariant so direct service consumers cannot bypass
MCP schema validation.

## Alternatives rejected

- Returning only a boolean `truncated`: rejected because bounded evidence is
  tri-state; `false` would falsely imply known completeness in post-filter or
  exact-cap cases.
- Estimating totals from row counts: rejected because no total-count evidence
  exists in the modeled API.
- Removing/renaming `count`: rejected as unnecessary consumer breakage; the
  compatible correction is to document it as returned-row count and add explicit
  metadata.
- Rewriting ADK/CLI package inventory APIs: rejected in this slice because the
  MCP truthfulness fix does not require that broader breaking redesign.
