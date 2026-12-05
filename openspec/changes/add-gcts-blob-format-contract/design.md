# Design: gCTS database-blob format contract

## Evidence boundary

Authenticated `gh api` inspection established these concrete layouts:

- `Rollingbasti/workbench-abap`:
  - `objects/PROG/ZPRG_A4G/PROG ZPRG_A4G.asx.json`
  - `.gctsmetadata/nametabs/TADIR.asx.json`
- `ErVigue/gCTS_ABAP_DEMOS`:
  - `objects/PROG/ZPROGRAM/PROG ZPROGRAM.asx.json`
  - `objects/PROG/ZPROGRAM/DYNP 1000.asx.json`
  - `.gctsmetadata/nametabs/TADIR.asx.json`
- `SAP-samples/s4hana-gcts-badi`:
  - `src/objects/CLAS/ZCL_IM_GCTS_BADI/CLAS ZCL_IM_GCTS_BADI.asx.json`
  - `src/objects/FUGR/ZGCTS_TOGGLE_BAD/DYNP 0100.asx.json`
  - `src/.gctsmetadata/nametabs/SEOCLASS.asx.json`

The inspected object payloads use a top-level array of entries shaped as
`{ "table": <name>, "data": [ rows ] }`. The inspected nametab files use
`{ "table": <name>, "nametab": [ field rows ] }`, with optional
`properties` rows observed in `SEOCLASS.asx.json`. Rows are JSON objects,
but their fields are table-specific and must remain unknown data rather
than being narrowed into invented SAP types.

## Decision 1 — reader contract, not serializer support

The package implements a reader/validator contract only. A future writer or
object mapper must first establish object-type-specific table composition,
key handling, ordering, binary/hex encoding, namespace behavior, and SAP
release compatibility. This slice therefore exposes an empty
`supportedTypes` list and fails closed in `materialize`.

## Decision 2 — permissive preservation inside a strict envelope

The envelope is strict where evidence is common:

- top-level JSON must be an array;
- every entry must be an object with a non-empty string `table`;
- every entry must carry at least one row payload (`data` or `nametab`);
- when `data`, `nametab`, or `properties` is present, it must be an array
  of objects.

Inside that envelope, unknown entry fields, unknown table names, and
unknown row fields are preserved exactly. Zod's `catchall(z.unknown())`
keeps unknown entry fields; row values are typed as
`Record<string, unknown>` and are not transformed.

This is intentionally different from dropping unknown keys: silent dropping
would turn incomplete knowledge into data loss and would hide new gCTS
table shapes.

## Decision 3 — separate parsers for object blobs and nametabs

Object blob paths and metadata nametab paths answer different questions:

- `parseGctsBlobPath` recognizes repository-relative object artifact paths
  with an `objects/<TYPE>/<NAME>/` segment, optionally preceded by a simple
  root prefix such as `src/` as observed in the SAP sample.
- `parseGctsNametabPath` recognizes `.gctsmetadata/nametabs/<TABLE>.asx.json`.

The object parser handles the observed root object form
`PROG ZPROGRAM.asx.json` and sub-object form `DYNP 1000.asx.json`. It does
not claim a general namespace encoding grammar; namespaced object path
evidence must be researched separately before support is added.

## Decision 4 — no CLI wiring yet

The package exports the plugin object and parser APIs but does not
self-register and is not imported by the CLI. Even though an empty
`supportedTypes` list is fail-closed, registration would make a
user-selectable format id appear in flows before any object can actually be
materialized. Keeping it unregistered avoids a misleading user-facing
capability while preserving a small, testable plugin skeleton.

## Contract separation

These contracts remain distinct:

- AFF object serialization: `<name>.<type>.json` plus AFF companion files;
- gCTS database-blob representation: `.asx.json` table-envelope files;
- `.adt` internal metadata: repository-tool provenance/index/caveat data.

No field or compatibility behavior is shared merely because two formats can
represent the same ABAP object.

## Risks

- `.asx.json` payload composition is object-specific and SAP-release
  specific. This slice intentionally stops at envelope recognition.
- Real repositories may contain namespace encodings or additional payload
  keys not present in the sampled evidence. The parser preserves unknown
  data but does not claim path support beyond the observed forms.
- Future writer support must not infer semantics from row field names
  alone; it needs object-type-specific evidence and round-trip validation.
