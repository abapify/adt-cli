## Context

The exact source-history contract is component/version based. DOMA, DTEL, and
TTYP are metadata-only ADT resources: they can be loaded as ADK objects and
serialized by the abapGit handlers, but their metadata does not expose a source
component with a `relations/versions` link. There is currently no repository
contract proving immutable metadata version history for these objects.

The active product decision is to materialize metadata while keeping two kinds
of evidence distinct: immutable source provenance is exact only when source
history proves it; active dictionary metadata is an explicit inexact head-only
snapshot. `.adt` remains flow provenance and ownership indexing, not a second
serialized copy of abapGit object payloads.

## Goals / Non-Goals

**Goals:**

- Materialize DOMA, DTEL, and TTYP in head-mode abapGit checkout using loaded
  ADK metadata and the existing format plugin serializers.
- Make the caveat impossible to miss in structured checkout results, reports,
  and coverage assessment input.
- Keep base mode safe: active metadata is never presented as the state before
  the transport.
- Keep unsupported/out-of-scope cases typed and actionable.

**Non-goals:**

- Reconstructing metadata at the transport boundary or claiming immutable
  exactness.
- Writing SAP ADT XML/raw object metadata into `.adt` as an object payload.
- Implementing package (DEVC) materialization or package-boundary semantics.
- Implementing gCTS/AFF flow materialization in this slice.
- Bypassing the format-plugin architecture.

## Decisions

### 1. Manifest entries carry explicit inexact snapshot semantics

When the repository object type is DOMA, DTEL, or TTYP and ADT metadata exposes
no source component or no immutable versions relation, `buildTransportSourceManifest`
emits one component entry with id `metadata`, `changeKind` `metadata-snapshot`,
`exact: false`, no base or head source reference, and diagnostic
`METADATA_SNAPSHOT_ACTIVE_HEAD`.

This entry is evidence that only active head metadata can be materialized. It
is not version provenance and does not assert that the object state is the
immutable state at the transport boundary. If inventory marks the object as
deleted, the manifest does not use this path: without immutable history or
implemented deletion tombstones it remains a typed unsupported omission rather
than an active-head snapshot.

DEVC does not use this path. It is reported as unsupported with diagnostic
`PACKAGE_BOUNDARY_UNSUPPORTED` because package materialization requires package
boundary semantics outside this slice.

### 2. Head checkout materializes through the format plugin

Head-mode flow treats only the typed `METADATA_SNAPSHOT_ACTIVE_HEAD` entry as
materializable despite `exact: false`. It loads the ADK object through the
existing flow dependency and calls `FormatPlugin.materialize` with an empty
explicit source map. The abapGit DOMA/DTEL/TTYP handlers already produce
metadata-only `.doma.xml`, `.dtel.xml`, and `.ttyp.xml` files, so no plugin API
extension is needed in this slice.

The flow layer must not serialize raw ADT XML itself and must not write raw
ADT metadata into `.adt`. Only the format-native repository file becomes an
owned file; `.adt` records its path/hash plus object identity and caveat
provenance.

### 3. Base mode fails closed or omits explicitly

Base-mode checkout does not materialize metadata snapshot entries. Under the
ordinary fail-closed contract their inexactness still raises
`manifest_inexact`. With explicit partial/index-on-inexact behavior they are
omissions rather than fabricated base state.

### 4. Caveat evidence is distinct from omissions

A successful metadata snapshot is reported in a new `caveats` result/report
collection with diagnostic `METADATA_SNAPSHOT_ACTIVE_HEAD`. This keeps it
distinct from unsupported/failure omissions while preventing silent treatment
as exact provenance. Existing `derived` entries retain their separate meaning:
immutable source versions derived from sibling provenance.

Coverage input validates the new report field. Assessment exposes the caveat
rows separately, reports overall source exactness as `inexact` when file
evidence otherwise matches, and still prevents a caveat-bearing checkout from
being classified as complete exact coverage.

### 5. Snapshot descriptors do not invent immutable selections

Object descriptors for metadata snapshots can be `present` with owned
format-native files, but their source `selections` remain empty because no
immutable source version exists. An additive descriptor provenance field records
the metadata snapshot caveat/component. This is index/provenance data, not an
object payload. Snapshot descriptors are excluded from the exact-head fast path
so active metadata is refreshed instead of being confused with immutable
provenance.

### 6. Version-one REST responses remain legacy-compatible

The server REST/generated-client contract is not expanded in this slice. The
REST boundary therefore converts a `metadata-snapshot` entry back to the legacy
unsupported `SOURCE_COMPONENTS_UNAVAILABLE` representation rather than
rejecting the new ADK enum at runtime. Local ADK, CLI/MCP service consumers,
and flow retain the typed snapshot semantics. Propagating the new enum through
REST and generated client types is explicit follow-up work.

## Risks / Trade-offs

- Active metadata can drift after transport release; the caveat and disabled
  fast path make that visible rather than exact.
- Base mode remains partial/failing for affected transports. This is preferable
  to false pre-transport reconstruction.
- The plugin contract is unchanged. If a format cannot materialize without
  source overrides or has no flow `materialize` implementation, it remains
  unsupported by the existing format boundary; this slice implements abapGit
  only because it is the active MVP format.

## Verification Strategy

- ADK manifest fixtures/mocks for DOMA, DTEL, TTYP snapshot entries and DEVC
  package-boundary exclusion.
- Flow tests for head materialization, caveat reporting, base-mode safety, and
  `.adt` descriptor contents.
- Report/coverage tests for caveat visibility.
- Focused `adk` and `adt-flow` tests plus formatting/lint/typecheck gates.
