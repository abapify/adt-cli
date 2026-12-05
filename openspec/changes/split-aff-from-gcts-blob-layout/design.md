# Design: AFF/gCTS format separation

## Decision 1 — AFF is the canonical identity of the existing serializer

The existing handler family, schemas, tests, coverage matrix, and companion
extensions are all evidence-backed against `SAP/abap-file-formats`. Its
canonical format id is therefore `aff`.

For compatibility, the existing `gcts` id remains registered as an alias in
this transition. The alias is a migration artifact, not evidence that the
serializer writes the database-blob layout used by observed gCTS repos.

## Decision 2 — database-blob gCTS is a separate format plugin

Observed repositories use a layout shaped like:

```text
.gctsmetadata/nametabs/E070.asx.json
objects/PROG/ZPROGRAM/PROG ZPROGRAM.asx.json
objects/PROG/ZPROGRAM/REPS ZPROGRAM.abap
objects/PROG/ZPROGRAM/DYNP 1000.asx.json
objects/CLAS/ZCL_EXAMPLE/CLAS ZCL_EXAMPLE.asx.json
objects/CLAS/ZCL_EXAMPLE/CPUB ZCL_EXAMPLE.abap
```

SAP's answer in `abap-file-formats#575` confirms that at least DDLS is a
single `.asx.json` database blob in gCTS. This is structurally different
from AFF's typed `<name>.<type>.json` metadata plus companion source files.
A shared "one plugin, two meanings" implementation would hide incompatible
contracts behind the same handlers.

The future plugin therefore owns its own:

- layout and filename parser;
- `.asx.json` table/blob schema contract;
- object/sub-object materialization rules;
- fixtures captured or faithfully sanitized from real gCTS repositories;
- coverage matrix, measured separately from AFF coverage.

## Decision 3 — metadata layers stay separate

Three kinds of metadata must not be merged:

- AFF object metadata (`<name>.<type>.json`) is object payload
  serialization.
- gCTS `.asx.json` data is a database-blob representation owned by the
  future gCTS plugin.
- `.adt` metadata is internal provenance/index/ownership/caveat data for
  this repository's tooling, not object payload serialization.

## Migration plan

1. Make `aff` the canonical identity while keeping `gcts` as a compatible
   alias.
2. Correct docs and agent guidance so they stop claiming that AFF layout is
   the observed gCTS blob layout.
3. Research exact `.asx.json` table envelopes from real repositories and
   SAP evidence; create schema/fixture contracts before implementation.
4. Implement the separate gCTS blob plugin behind a new package/plugin id.
5. Migrate consumers that truly need gCTS blob layout.
6. Only after migration, retire or repurpose the legacy `gcts` alias.

## Risks

- Some consumers may use `--format gcts` while actually wanting AFF. The
  compatibility alias avoids breaking them before an explicit migration.
- gCTS layouts may vary by SAP release or repository mode. The separate
  plugin must therefore use versioned schema/fixture evidence and fail
  closed rather than assuming one universal blob shape.
