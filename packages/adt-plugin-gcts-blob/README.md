# @abapify/adt-plugin-gcts-blob

Evidence-backed **contract/reader slice** for the database-blob `.asx.json`
layout used by real gCTS repositories.

> **Scope warning:** this package does **not** implement database-blob
> serialization yet. It does not fetch objects through ADT, does not perform
> SAP CRUD, does not materialize objects, and is not wired into `adt` CLI
> import/export flows.

## Contract boundary

Three similar-looking contracts are deliberately separate:

| Contract                  | Shape                                                                                     | Owner                                                  |
| ------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| AFF object serialization  | `<name>.<type>.json` plus AFF companions such as `.abap` or `.acds`                       | `@abapify/adt-plugin-gcts` (canonical format id `aff`) |
| gCTS database-blob layout | `.asx.json` table envelopes under `objects/<TYPE>/<NAME>/` plus `.gctsmetadata/nametabs/` | this package's reader contract                         |
| `.adt` internal metadata  | repository-tool provenance, indexes, ownership, and caveats                               | adt-cli internals                                      |

## Evidence used for this slice

The initial contract is derived from authenticated GitHub API inspection of
public repositories, including:

- `Rollingbasti/workbench-abap`
  - `objects/PROG/ZPRG_A4G/PROG ZPRG_A4G.asx.json`
  - `.gctsmetadata/nametabs/TADIR.asx.json`
- `ErVigue/gCTS_ABAP_DEMOS`
  - `objects/PROG/ZPROGRAM/PROG ZPROGRAM.asx.json`
  - `objects/PROG/ZPROGRAM/DYNP 1000.asx.json`
  - `.gctsmetadata/nametabs/TADIR.asx.json`
- `SAP-samples/s4hana-gcts-badi`
  - `src/objects/CLAS/ZCL_IM_GCTS_BADI/CLAS ZCL_IM_GCTS_BADI.asx.json`
  - `src/objects/FUGR/ZGCTS_TOGGLE_BAD/DYNP 0100.asx.json`
  - `src/.gctsmetadata/nametabs/SEOCLASS.asx.json`

Observed object blobs use top-level arrays of `{ table, data }` entries.
Observed nametab metadata uses `{ table, nametab }`, sometimes with
`properties`. Row fields are table-specific. This package therefore validates
the common envelope while preserving unknown tables and fields instead of
inventing object mappings.

## API

```typescript
import {
  parseGctsAsxJson,
  parseGctsBlobPath,
  parseGctsNametabPath,
  gctsBlobFormatPlugin,
} from '@abapify/adt-plugin-gcts-blob';

const envelope = parseGctsAsxJson(blobText);
const objectPath = parseGctsBlobPath(
  'objects/PROG/ZPROGRAM/PROG ZPROGRAM.asx.json',
);
const nametabPath = parseGctsNametabPath(
  '.gctsmetadata/nametabs/TADIR.asx.json',
);
```

### Reader behavior

`parseGctsAsxJson` fail-closed rejects:

- malformed JSON;
- non-array top-level JSON;
- non-object table entries;
- missing, empty, or non-string `table` values;
- entries with neither `data` nor `nametab`;
- non-array `data`, `nametab`, or `properties` payloads;
- scalar, array, or null rows.

Unknown envelope fields, table names, and row fields are preserved as
`unknown` JSON values using JavaScript `JSON.parse` semantics. Numeric values
outside JavaScript's safe-integer range therefore follow normal JavaScript
number behavior; lossless database-number decoding is outside this evidence
slice.

### Path behavior

`parseGctsBlobPath` recognizes only the evidenced conservative forms:

```text
objects/PROG/ZPROGRAM/PROG ZPROGRAM.asx.json
objects/PROG/ZPROGRAM/DYNP 1000.asx.json
src/objects/CLAS/ZCL_IM_GCTS_BADI/CLAS ZCL_IM_GCTS_BADI.asx.json
```

It does not claim namespace path-encoding support. `tabledata/` paths were
observed in research but are outside this object/nametab slice. Unrecognized
paths return `undefined` rather than being guessed.

## Format plugin status

`gctsBlobFormatPlugin` has format id `gcts-blob`, but it is intentionally a
skeleton:

- `supportedTypes` is empty;
- `getHandler(...)` always returns `undefined`;
- `materialize(...)` throws `FORMAT_MATERIALIZATION_UNSUPPORTED`;
- `parseFilename` is deliberately absent because the generic format API is
  basename-only, while gCTS blob ownership and sub-object identity require
  repository-relative path context. Use `parseGctsBlobPath` for the
  evidence-backed path contract.

The package exports the plugin but does **not** self-register it, and the CLI
does not import this package. Even though zero supported types is fail-closed,
registering the id now would expose a user-selectable format before any object
type can actually be serialized. CLI wiring is deferred until real
object-type mappings exist.

## Development

```bash
bunx nx test adt-plugin-gcts-blob
bunx nx typecheck adt-plugin-gcts-blob
bunx nx lint adt-plugin-gcts-blob
bunx nx build adt-plugin-gcts-blob
```
