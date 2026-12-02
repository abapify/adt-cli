## Why

DOMA, DTEL, and TTYP objects are loadable ADK objects with abapGit serializers,
but they expose no ADT source components or immutable versions relation. The
transport source manifest therefore reports `SOURCE_COMPONENTS_UNAVAILABLE`,
and head checkout cannot materialize dictionary objects even when their active
metadata is the best available head evidence.

## What Changes

- Represent DOMA, DTEL, and TTYP objects without source components as explicit
  inexact, head-only metadata snapshots in the transport manifest.
- Materialize those snapshots in head-mode abapGit flow checkout through the
  existing ADK model loading and format-plugin serializer path, producing
  format-native `.doma.xml`, `.dtel.xml`, and `.ttyp.xml` files.
- Expose every successfully materialized snapshot as typed caveat evidence in
  checkout reports and coverage assessment input. Entries remain inexact and
  are never presented as immutable transport-boundary provenance.
- Fail closed in base mode unless the caller explicitly accepts a partial
  result; metadata snapshots are never treated as pre-transport state.
- Exclude DEVC with a precise typed package-boundary diagnostic. Package
  materialization remains out of scope.
- Keep `.adt` limited to descriptors, ownership, inventory, and provenance
  metadata. Raw ADT object XML/metadata is not duplicated there as an object
  payload.

## Capabilities

### Modified Capabilities

- `transport-source-manifest`: adds explicit metadata-only snapshot and
  package-boundary diagnostics.
- `adt-flow-checkout`: materializes scoped dictionary metadata snapshots in
  head mode while preserving fail-closed base semantics.

## Impact

- **Affected packages**: `adk`, `adt-flow`, a legacy-compatibility guard in
  `adt-server`, and tests. The existing abapGit format-plugin contract is
  sufficient because these handlers already emit metadata-only files; no raw
  ADT endpoint or parallel serialization format is introduced.
- **Out of scope**: DEVC/package materialization, immutable metadata history,
  metadata deletion tombstones, gCTS/AFF flow materialization, exact
  transport-boundary claims for metadata, and propagation of the new manifest
  enum through the server REST/generated-client contract.
- **Compatibility**: additive manifest/result fields and diagnostics only.
  Exact source-component semantics are unchanged.
