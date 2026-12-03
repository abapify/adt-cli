## Why

Direct `R3TR/MSAG` message classes are loadable ADK objects with an abapGit
serializer, but their active ADT metadata exposes no source component or
immutable versions relation. The transport source manifest therefore reports
them as unavailable, and head checkout cannot materialize the best available
active-head evidence.

This is the first narrow validated slice of message-class checkout coverage.
There is no live SAP production validation for the CTS shape and ownership of
`LIMU/MESS` rows. Ownership is therefore never inferred from composite message
names or payload content. It is resolved only when a row carries explicit
structural CTS evidence — an MSAG wbtype plus a messageclass URI naming the
owner — and that resolution is a narrow passthrough to the MSAG owner. Rows
without both evidence parts remain typed unsupported.

## What Changes

- Represent direct `R3TR/MSAG` objects without immutable source history as
  explicit inexact, head-only metadata snapshots in the transport manifest.
- Materialize those snapshots in head-mode abapGit flow checkout through the
  existing ADK model loading and format-plugin serializer path, producing
  format-native `.msag.xml` files.
- Expose materialized snapshots as typed caveat evidence. Entries remain
  inexact and never acquire immutable source selections.
- Keep deleted message classes fail-closed/typed unsupported because metadata
  deletion tombstones and immutable metadata history are not implemented.
- Keep `.adt` limited to descriptors, ownership, inventory, and provenance
  metadata. Raw ADT object XML/metadata is not duplicated there as an object
  payload.

## Capabilities

### Modified Capabilities

- `transport-source-manifest`: adds direct message-class objects to the
  explicit metadata-only snapshot policy, resolves explicit-evidence
  `LIMU/MESS` rows to their MSAG owner as a narrow passthrough, and keeps
  unevidenced rows typed unsupported.
- `adt-flow-checkout`: materializes scoped message-class metadata snapshots in
  head mode while preserving fail-closed base semantics.

## Impact

- **Affected packages**: `adk`, `adt-flow`, and focused tests. The existing
  abapGit MSAG handler is sufficient because it already emits metadata-only
  `.msag.xml`; no raw ADT endpoint or parallel serialization format is
  introduced.
- **Out of scope**: composite-name or heuristic `LIMU/MESS` ownership
  inference, DOCU, PARA, TRAN, SICF, immutable metadata history, metadata
  deletion tombstones, exact transport-boundary claims for metadata, gCTS/AFF
  flow materialization, and live SAP fixture/production-validation claims.
  DOCU and PARA remain typed unsupported rather than inferred from message
  classes.
- **Compatibility**: additive policy coverage only. Exact source-component
  semantics and ordinary unsupported-object behavior are unchanged.
