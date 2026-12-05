---
title: '@abapify/adt-plugin-gcts-blob'
description: Evidence-backed reader contract for gCTS database-blob .asx.json files.
---

# `@abapify/adt-plugin-gcts-blob`

Evidence-backed contract/reader slice for the database-blob `.asx.json`
layout observed in real gCTS repositories.

This package does **not** implement database-blob serialization yet. It does
not fetch objects through ADT, perform SAP CRUD, materialize objects, or wire
into `adt` CLI import/export flows.

## Contract boundary

AFF object serialization (`<name>.<type>.json` plus companions), internal
`.adt` metadata, and gCTS database-blob `.asx.json` table envelopes are
separate contracts. This package covers only the third contract.

## Public API

```ts
import {
  parseGctsAsxJson,
  parseGctsBlobPath,
  parseGctsNametabPath,
  gctsBlobFormatPlugin,
} from '@abapify/adt-plugin-gcts-blob';
```

- `parseGctsAsxJson` validates `.asx.json` table envelopes fail-closed and
  preserves unknown table names, envelope fields, and row fields.
- `parseGctsBlobPath` recognizes conservative evidenced object paths such as
  `objects/PROG/ZPROGRAM/PROG ZPROGRAM.asx.json`.
- `parseGctsNametabPath` recognizes `.gctsmetadata/nametabs/<TABLE>.asx.json`.
- `gctsBlobFormatPlugin` uses id `gcts-blob` but is an explicit skeleton:
  zero supported types, no handlers, and unsupported materialization.

The package does not self-register the format plugin. CLI wiring is deferred
until object-type-specific database-blob serialization mappings exist.

## Evidence

The initial fixtures and contract are derived from public repositories:
`Rollingbasti/workbench-abap`, `ErVigue/gCTS_ABAP_DEMOS`, and
`SAP-samples/s4hana-gcts-badi`. See the package README for exact paths and
scope caveats.
