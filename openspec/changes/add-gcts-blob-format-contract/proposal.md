# Add the gCTS database-blob format contract

## Why

Real gCTS repositories do not use the AFF `<name>.<type>.json` contract as
their object database representation. Authenticated GitHub API evidence from
public repositories shows object payloads such as
`objects/PROG/ZPROGRAM/PROG ZPROGRAM.asx.json` and repository metadata such
as `.gctsmetadata/nametabs/TADIR.asx.json`. These `.asx.json` files share a
table-envelope shape, but their table names, row fields, and object-specific
composition vary by object and SAP release.

The prior change `split-aff-from-gcts-blob-layout` established that AFF,
internal `.adt` metadata, and database-blob gCTS are separate contracts.
This change implements only the first evidence-backed contract/reader slice
for the future true gCTS blob plugin. It deliberately does not implement
object serialization, ADT fetch, CRUD, import, export, or checkout behavior.

## What Changes

- Add a new `@abapify/adt-plugin-gcts-blob` package with format id
  `gcts-blob`.
- Add a typed `.asx.json` table-envelope reader/validator backed by zod.
- Fail closed for malformed JSON, non-array top-level JSON, missing or
  invalid table/payload fields, and non-object rows.
- Preserve unknown table names, unknown envelope fields, and unknown row
  fields exactly; the reader must not silently drop evidence it does not
  understand.
- Add path parsers for evidence-backed object blob paths and nametab paths.
- Add a minimal honest `FormatPlugin` skeleton whose supported type list is
  empty and whose materialization path reports unsupported behavior.
- Add reduced real-repository fixtures with source-path provenance comments.
- Document that this package is a contract/reader slice only and is not yet
  wired into CLI import/export flows.

### Non-goals in this slice

- No database-blob serialization or deserialization mapping for any ABAP
  object type.
- No ADT fetch/CRUD behavior and no claim of SAP write support.
- No CLI import/export wiring.
- No modification of the existing AFF plugin behavior or legacy `gcts`
  alias.
- No support claim for namespace edge cases that were not established by
  the inspected evidence.
- No `tabledata/` path contract; table data was observed in evidence but is
  outside this object/nametab reader slice.

## Capabilities

### New Capabilities

- `gcts-blob-format-contract` — evidence-backed `.asx.json` envelope
  reading, path recognition, unknown-data preservation, and honest
  unsupported-plugin behavior.

## Impact

The implementation is isolated to the new `packages/adt-plugin-gcts-blob`
package, package-level documentation/tests, workspace package metadata
created by the Nx generator, and this OpenSpec change. Existing AFF and
legacy `gcts` behavior is unchanged.
