## Why

Direct `R3TR/SUSO` authorization objects have official SAP ADT schema and
Eclipse plugin evidence, and the existing abapGit serializer already maps
their stable object metadata to `TOBJ`/`TOBJT`. Their ADT resource is
metadata-only for source-history purposes: the plugin declares no
inactive-version support and no immutable versions relation is validated.
Without an explicit snapshot contract these direct rows remain unavailable
even though active-head metadata can be loaded read-only and serialized as an
explicitly inexact snapshot. The ADT evidence does not carry `FBLOCK` or
`CONVERSION`, so those abapGit `TOBJ` fields remain absent rather than invented.

## What Changes

- Add SAP authorization-object schema generation from the official plugin
  `authObject.xsd` and a response-typed read-only contract/client operation
  whose collection href is resolved from ADT discovery at runtime. The
  official Eclipse SUSO plugin evidence does not publish a static public
  `adtResourceUriPath`; no collection or `wbobj` route is hardcoded or
  inferred as public REST evidence.
- Add a read-only ADK SUSO model and registration. Loading resolves the
  discovery collection with Atom category scheme exactly
  `http://www.sap.com/aps/iam` and term exactly `suso`, validates the
  server-relative href, and appends the lowercase object name as one encoded
  path segment. Missing, ambiguous, or unsafe discovery evidence fails closed
  as typed unsupported resolution. No create, update, delete, import,
  activation, or deserialization expansion is added.
- Represent direct `R3TR/SUSO` rows without immutable source history as
  explicit inexact, head-only metadata snapshots in the transport manifest.
- Materialize those snapshots in head-mode abapGit flow checkout through the
  existing format-plugin serializer, producing format-native `.suso.xml`.
- Keep deleted objects and non-direct/evidence-missing rows fail-closed as
  typed unsupported entries.
- Map only metadata present in the ADT evidence: object name, description,
  language, object class name, and authorization field names. Optional wire
  fields absent from a response remain absent; no function block, conversion
  exit, descriptions, or other unsupported repository fields are invented.
  `.adt` remains provenance/index/ownership/caveat metadata only.

## Capabilities

### Modified Capabilities

- `transport-source-manifest`: adds direct `R3TR/SUSO` objects to the explicit
  metadata-only snapshot policy while retaining fail-closed semantics for
  unsupported or evidence-missing cases.
- `adt-flow-checkout`: materializes scoped SUSO metadata snapshots in head
  mode while preserving fail-closed base semantics and caveat visibility.

## Impact

- **Affected packages**: `adt-schemas`, `adt-contracts`, `adt-client`, `adk`,
  `adt-flow`, and focused tests. The existing abapGit SUSO handler is
  sufficient because it already emits metadata-only `.suso.xml`.
- **Out of scope**: every other object type; write/create/update/delete/import/
  activation/deserialization expansion; exact immutable-history claims;
  active-head fallback outside the explicit metadata-snapshot contract; raw ADT
  payload storage in `.adt`; centralized fixture representation of synthetic
  schema-derived XML.
- **Compatibility**: additive read-only coverage only. Exact source-component
  semantics and ordinary unsupported-object behavior are unchanged.
