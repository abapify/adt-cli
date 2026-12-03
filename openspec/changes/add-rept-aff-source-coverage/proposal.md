## Why

`LIMU/REPT` rows are program-owned text-pool leaves, not ABAP source leaves.
They currently fall through generic ownership and unsupported-object handling,
so exact transport checkout cannot cover program text symbols, selection
texts, or list headings even when ADT exposes immutable version relations for
those parts.

The public program evidence available to this change exposes source links but
no versions links; only class textelement evidence exposes a versions link.
The implementation therefore treats program versions relations as conditional
runtime evidence and fails closed when they are absent. It does not claim that
exact program text-pool materialization has been proven against live SAP.

SAP discovery exposes read-only program text-element resources, the official
`textelements.xsd` is already vendored, and public read-only probes provide
faithful payload shapes for all three vendor-media parts. The safe slice is
therefore narrow: exact immutable materialization of program-owned
`LIMU/REPT` rows in AFF output mode only.

## What Changes

- Generate typed schemas from the already-downloaded official SAP
  `sap/textelements.xsd`; never edit generated output by hand.
- Add read-only typed contracts for program text-element metadata and the
  `source/symbols`, `source/selections`, and `source/headings` parts with
  their vendor media types. No lock, PUT, activation, deletion, or write
  surface is added.
- Add a loadable ADK `PROG/PX` text-pool model retaining loaded metadata and
  register only that precise type.
- Resolve `LIMU/REPT` rows only when explicit same-name evidence identifies a
  program text pool (`PROG/PX` wbtype and/or a same-name
  `/sap/bc/adt/textelements/programs/<name>` URI). Bare names, composite-name
  parsing, deletion rows, class rows, and function-group rows fail closed with
  typed ownership diagnostics.
- Discover only `symbols`, `selections`, and `headings` `rept:subobject`
  components, safely resolve their relative source/version links, and dedupe
  duplicate vendor-media/`text/html` source links.
- Materialize only exact immutable versions proven by source-history
  selection when a versions relation is present at runtime. Missing versions
  relations, unproven boundaries, inactive/active head fallback, and derived
  cross-component boundaries remain typed gaps.
- In abapGit AFF mode, write selected raw part bodies byte-faithfully to
  `<name>.prog.texts.<lang>.properties`,
  `<name>.prog.selections.<lang>.properties`, and
  `<name>.prog.headings.<lang>.properties`; namespaced object names use AFF
  filename encoding (`/NMSPC/NAME` → `(nmspc)name`). In legacy mode, fail
  with a typed `FORMAT_SOURCE_COMPONENT_UNSUPPORTED` error rather than
  guessing TPOOL serialization.
- Treat materialized exact text-pool files as source coverage and unproven
  rows as typed gaps; `.adt` descriptors carry ownership, provenance, caveats,
  hashes, and file roles only, never copied payload text.

## Capabilities

### Modified Capabilities

- `transport-source-manifest`: adds exact program-owned `LIMU/REPT`
  text-pool ownership and component discovery semantics.
- `adt-flow-checkout`: adds AFF-only exact immutable text-pool file
  materialization and typed gaps for unproven rows.

## Impact

- **Affected packages**: `adt-schemas`, `adt-contracts`, `adt-client`, `adk`,
  `adt-plugin`, `adt-plugin-abapgit`, `adt-flow`, `adt-fixtures`, and focused
  tests.
- **Out of scope**: CLAS/FUGR text pools, writes, locking, activation,
  deletion semantics, translation fanout beyond the language exposed by
  selected metadata, inactive/active-head fallback, legacy TPOOL serialization,
  and mutable-head substitution.
- **Compatibility**: additive read-only contracts and narrow manifest coverage;
  unsupported shapes remain fail-closed.
