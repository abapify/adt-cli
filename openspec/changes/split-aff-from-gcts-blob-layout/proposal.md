# Split AFF serialization from the gCTS blob layout

## Why

The current `adt-plugin-gcts` implementation serializes SAP ABAP File
Formats (AFF): `<name>.<type>.json` metadata plus AFF companion files such
as `.abap`, `.acds`, `.csn`, and `.properties`. That is useful AFF coverage,
but it is not the layout observed in real gCTS repositories.

Evidence from public gCTS repositories shows a different representation:
`objects/<TYPE>/<NAME>/<TYPE> <NAME>.asx.json` database-blob files,
sub-object files such as `REPS <program>.abap`, and `.gctsmetadata/nametabs`
tables. SAP confirmed the distinction in `SAP/abap-file-formats#575`: a
gCTS DDLS object is a single `.asx.json` database blob, and AFF is the
source/metadata file-format surface. Examples include
`Rollingbasti/workbench-abap`, `ErVigue/gCTS_ABAP_DEMOS`, and
`SAP-samples/s4hana-gcts-badi`.

Treating these as one format is therefore incorrect. The user-selected
architecture is to split them: the existing implementation becomes honestly
AFF-first, while true database-blob gCTS materialization is designed and
implemented as a separate plugin.

## What Changes

- Establish `aff` as the canonical format identity of the existing AFF
  serializer.
- Keep `gcts` only as a backwards-compatible legacy alias during migration;
  it must no longer be documented as proof of true blob-layout support.
- Document the evidence boundary and migration plan in OpenSpec before
  implementing the separate gCTS blob plugin.
- Preserve existing behavior for current consumers: `--format aff` and the
  legacy `--format gcts` alias both continue to resolve to the AFF serializer
  until the replacement path is ready.

### Non-goals in this slice

- No database-blob `.asx.json` writer or reader is implemented yet.
- No breaking removal of the legacy `gcts` alias.
- No package rename or publication change in this slice.
- `.adt` internal provenance/index metadata remains separate from object
  payload serialization in every format.

## Capabilities

### New Capabilities

- `aff-format-identity` — canonical AFF identity, legacy `gcts` alias
  semantics, and the non-conflation contract between AFF and database-blob
  gCTS layouts.

## Impact

Initial impact is scoped to `adt-plugin-gcts` registration metadata, focused
format tests, plugin documentation, and this OpenSpec change. Later tasks
introduce a separate gCTS blob plugin and migrate consumers explicitly.
