## Context

PR #383 established the MSAG schema, contract, loadable ADK model, and abapGit
handler chain. PR #393 established the metadata-snapshot architecture for
metadata-only dictionary objects. A direct `R3TR/MSAG` repository object fits
that architecture: the active object can be loaded and serialized, but there is
no validated immutable source-history relation for it.

The validated boundary is narrow. Real SAP CTS evidence for the `LIMU/MESS` row
shape is unavailable in this repository, so there is no live SAP production
validation for the ownership mapping. DOCU and PARA relationships are also
unproven here. Unevidenced rows must remain typed unsupported; this design
never infers ownership from the composite message name or message-class
payload content, while still honoring explicit structural wbtype+URI evidence
carried by the row itself.

## Goals / Non-Goals

**Goals:**

- Materialize direct `R3TR/MSAG` in head-mode abapGit checkout using loaded ADK
  metadata and the existing format-plugin serializer.
- Keep the snapshot explicitly inexact and visible as caveat evidence.
- Keep base mode safe: active metadata is never presented as the state before
  the transport.
- Keep unvalidated CTS/object shapes typed unsupported.
- Resolve `LIMU/MESS` rows only when explicit structural wbtype+URI evidence
  identifies the MSAG owner.

**Non-goals:**

- Inferring `LIMU/MESS` ownership from composite message names, message
  payloads, or heuristic type relationships.
- Implementing DOCU, PARA, TRAN, or SICF coverage.
- Reconstructing metadata at the transport boundary or claiming immutable
  exactness.
- Writing SAP ADT XML/raw object metadata into `.adt` as an object payload.
- Creating or claiming live SAP fixtures.

## Decisions

### 1. Direct MSAG joins the existing snapshot policy

When the repository object is a direct `R3TR/MSAG` object and ADT metadata
exposes no source component or no immutable versions relation,
`buildTransportSourceManifest` emits one component entry with id `metadata`,
change kind `metadata-snapshot`, `exact: false`, no base or head source
reference, and diagnostic `METADATA_SNAPSHOT_ACTIVE_HEAD`.

This is active-head-only evidence. It is not immutable transport-boundary
provenance. If inventory marks the direct MSAG object as deleted, the manifest
does not use this path: without immutable history or implemented deletion
tombstones it remains a typed unsupported omission.

### 2. LIMU/MESS ownership resolves only from explicit structural evidence

`LIMU/MESS` rows carry no validated live SAP production evidence in this
repository, so ownership is never inferred: the composite message object name
is never parsed, and no heuristic maps a message row to a class. However,
explicit structural CTS evidence on the row itself is not inference. A row
carrying both an MSAG-main-type wbtype (`MSAG` or subtype forms such as
`MSAG/MS`) and a URI under the `/sap/bc/adt/messageclass/` endpoint resolves
to the `R3TR/MSAG` owner named by that URI as a narrow passthrough; the
owner's metadata-snapshot semantics then apply unchanged and sibling rows of
one owner deduplicate onto a single materialized snapshot.

Deletion bits do not propagate from a message leaf to its owner. A deleted
explicit-evidence `LIMU/MESS` row still resolves to a non-deleted `R3TR/MSAG`
owner when both structural evidence parts exist, because deleting one message
leaf does not delete its owning message class. This differs from a direct
deleted `R3TR/MSAG` object, which remains fail-closed as typed unsupported
because metadata deletion tombstones and immutable metadata history are not
implemented.

When both row forms for one MSAG owner are present, deduplication is explicit
rather than inventory-order dependent: the direct `R3TR/MSAG` row dominates
indirect `LIMU/MESS` passthrough rows for the same repository object. This is
still a single-entry dedupe, not a deletion-aware key split, so contradictory
active and deleted entries are never emitted. The rule is intentionally narrow:
ordinary first-match deduplication remains unchanged for other object types and
for multiple indirect rows of the same owner.

Rows missing either evidence part fail closed as typed unsupported entries
with diagnostic `MESS_SOURCE_OWNER_UNRESOLVED` through the existing
resolution-diagnostic mechanism (the same mechanism used for unresolved REPS
ownership): resolution stops before any metadata load, and no snapshot is
emitted. There is no live SAP production validation for this mapping; the
evidence contract is structural, not empirical.

DOCU and PARA are likewise outside this slice. No documentation or parameter
payload is synthesized from a message class.

### 3. Head checkout materializes through the format plugin

Head-mode flow treats only the typed `METADATA_SNAPSHOT_ACTIVE_HEAD` entry as
materializable despite `exact: false`. It loads the ADK MSAG object through the
existing flow dependency and calls `FormatPlugin.materialize` with an empty
explicit source map. The abapGit MSAG handler produces the format-native
`.msag.xml` file, so no plugin API extension is needed.

Flow must not serialize raw ADT XML itself and must not write raw ADT metadata
into `.adt`. Only the format-native repository file becomes an owned file;
`.adt` records its path/hash plus object identity and caveat provenance.

### 4. Snapshot descriptors do not invent immutable selections

Object descriptors for MSAG metadata snapshots can be `present` with owned
format-native files, but their source `selections` remain empty because no
immutable source version exists. The additive descriptor caveat provenance is
index/provenance data, not an object payload. Snapshot descriptors remain
excluded from exact-head fast-path reuse so active metadata is refreshed.

Base-mode checkout does not materialize MSAG metadata snapshot entries. Under
the ordinary fail-closed contract their inexactness still raises
`manifest_inexact`; explicit partial/index-on-inexact behavior records them as
omissions rather than fabricated base state.

## Risks / Trade-offs

- Active metadata can drift after transport release; the caveat and disabled
  fast path make that visible rather than exact.
- Message rows without both explicit evidence parts remain uncovered. That is
  preferable to inventing ownership evidence, and the typed
  `MESS_SOURCE_OWNER_UNRESOLVED` diagnostic keeps the omission actionable.
- The plugin contract is unchanged. This slice implements abapGit only because
  it is the active MVP format.

## Verification Strategy

- ADK manifest fixtures/mocks for direct `R3TR/MSAG` snapshot entries, deleted
  MSAG fail-closed behavior, deleted `LIMU/MESS` leaf owner non-propagation,
  `LIMU/MESS` typed unsupported behavior, and unchanged ordinary unsupported
  behavior.
- Flow tests for head materialization, caveat reporting, descriptor contents,
  and `.adt` payload boundaries.
- Focused `adk` and `adt-flow` tests plus formatting/lint/typecheck gates.
