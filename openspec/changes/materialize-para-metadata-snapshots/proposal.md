## Why

Direct `R3TR/PARA` SET/GET parameters have official SAP ADT schema and Eclipse
plugin evidence, and the existing abapGit serializer already maps their stable
object metadata to `TPARA`/`TPARAT`. Their ADT resource is metadata-only for
source-history purposes: the plugin declares no inactive-version support and no
immutable versions relation is validated. Without an explicit snapshot contract
these direct rows remain unavailable even though active-head metadata can be
loaded read-only and serialized faithfully.

## What Changes

- Add SAP `setgetparameters` schema generation and a response-typed read-only
  contract/client path for `GET /sap/bc/adt/setgetparameters/parar/{name}`.
- Add a read-only ADK PARA model and registration. No create, update, delete,
  import, activation, or deserialization expansion is added.
- Represent direct `R3TR/PARA` rows without immutable source history as
  explicit inexact, head-only metadata snapshots in the transport manifest.
- Materialize those snapshots in head-mode abapGit flow checkout through the
  existing format-plugin serializer, producing format-native `.para.xml`.
- Keep deleted objects and non-direct/evidence-missing rows fail-closed as
  typed unsupported entries.
- Treat `userValue` and `currentValue` as user/session response state. They are
  not copied into ADK repository metadata and are never serialized as
  repository state. `.adt` remains provenance/index/ownership/caveat metadata
  only.

## Capabilities

### Modified Capabilities

- `transport-source-manifest`: adds direct `R3TR/PARA` objects to the explicit
  metadata-only snapshot policy while retaining fail-closed semantics for
  unsupported or evidence-missing cases.
- `adt-flow-checkout`: materializes scoped PARA metadata snapshots in head mode
  while preserving fail-closed base semantics and caveat visibility.

## Impact

- **Affected packages**: `adt-schemas`, `adt-fixtures`, `adt-contracts`,
  `adt-client`, `adk`, `adt-flow`, and focused tests. The existing abapGit PARA
  handler is sufficient because it already emits metadata-only `.para.xml`.
- **Out of scope**: every other object type; write/create/update/delete/import/
  activation/deserialization expansion; exact immutable-history claims;
  active-head fallback outside the explicit metadata-snapshot contract; raw ADT
  payload storage in `.adt`; serialization of `userValue`/`currentValue` as
  repository state.
- **Compatibility**: additive read-only coverage only. Exact source-component
  semantics and ordinary unsupported-object behavior are unchanged.
