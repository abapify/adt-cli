# Truthful bounded package object listings

## Why

`get_package`/`sap_read package_overview` internally capped package object
quickSearch results at 1000 rows while exposing only `count = objects.length`.
`list_package_objects` duplicated the same post-filtering pattern with a
caller-controlled limit. The modeled ADT `quickSearch` response is an unbounded
`objectReferences` list with no total-count or truncation attribute, so these
surfaces could silently convert bounded evidence into an apparently complete
package inventory. Post-filtering package rows after a capped response makes
that especially unsafe: filtered-out rows can consume part of the server-side
window and hide objects satisfying the local filter.

## What Changes

- Add a small shared `adt-services` package-object listing operation used by
  both MCP listing surfaces, reusing one centralized quickSearch
  object-reference extraction helper rather than adding another copy.
- Preserve existing output fields (`objects` and `count`) where `count` remains
  the number of returned rows, and add explicit `objectListing` metadata:
  returned count, applied display limit, probe request size, raw/filtered row
  counts, tri-state completeness, and total-count availability.
- Use a one-extra-row probe (`limit + 1`) and classify completeness as
  `complete`, `truncated`, or `unknown` from observable evidence. No exact
  total package object count is claimed because the modeled quickSearch
  contract does not provide one.
- Validate `list_package_objects.maxResults` as a positive safe integer below
  `Number.MAX_SAFE_INTEGER` so the overflow probe remains exactly representable.
- Canonicalize package names to uppercase inside the shared service so the
  quickSearch query and local filter use the same SAP package identity.
- Keep `sap_read` action `package_overview` output identical to fine-grained
  `get_package` with `includeObjects=true`.

## Impact

- Affected specs/capabilities: `adt-services`, `adt-mcp`.
- Affected packages: `packages/adt-services`, `packages/adt-mcp`, the
  `packages/adt-cli` programmatic service re-export, generated MCP reference
  documentation, and offline/mock tests.
- Compatibility: additive output metadata; existing `count` and `objects`
  fields remain. Lower/mixed-case package input is now canonicalized to SAP's
  uppercase package identity for the listing query. Input validation for
  malformed/non-integer/non-positive
  `list_package_objects.maxResults` becomes explicit rather than being passed
  through as meaningless query input.
- ADK/CLI boundary: `packages/adk` package `getObjects()` and package CLI
  display also use an internal quickSearch limit and array counts, but changing
  those public array-returning APIs would be a broader breaking ADK/CLI contract
  redesign, not the minimal root fix for MCP output truthfulness. They remain
  outside this slice and must not be represented as newly fixed. No CLI output
  behavior is changed here.
- Validation boundary: all evidence is mock/in-memory/static. No live SAP/BTP
  validation is available or claimed.
