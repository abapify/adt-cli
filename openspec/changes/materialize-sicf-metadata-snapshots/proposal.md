## Why

Direct `R3TR/SICF` HTTP-service rows have official SAP ADT schema, Eclipse
plugin, bytecode, and captured discovery evidence. Their ADT resource is
metadata-only for source-history purposes: no immutable versions relation or
exact transport-boundary metadata history is validated. Without an explicit
snapshot contract these direct rows remain unavailable even though active-head
metadata can be loaded read-only and serialized as an explicitly inexact
snapshot. The ADT evidence does not carry every abapGit SICF field (notably
ICF authentication, multiple handlers, and OTR text/use data), so those fields
must remain absent rather than invented.

## What Changes

- Add SAP HTTP-service schema generation from the official plugin
  `contentData.xsd`, using a non-colliding schema filename because an unrelated
  feature-toggle `contentData.xsd` already exists. Add a response-typed
  read-only contract/client operation whose collection href is resolved from
  ADT discovery at runtime. The official Eclipse HTTP object-type evidence does
  not publish a static public `adtResourceUriPath`; no collection or `wbobj2`
  route is hardcoded or inferred as public REST evidence.
- Add a read-only ADK SICF/HTTP metadata model and registration. Loading
  resolves the discovery collection with Atom category scheme exactly
  `http://www.sap.com/adt/connectivity` and term exactly `http`, validates the
  server-relative href, and appends the lowercase object name as one encoded
  path segment. Missing, ambiguous, or unsafe discovery evidence fails closed
  as typed unsupported resolution. No create, update, delete, import,
  activation, or deserialization expansion is added.
- Represent direct `R3TR/SICF` rows without immutable source history as
  explicit inexact, head-only metadata snapshots in the transport manifest.
- Materialize those snapshots in head-mode abapGit flow checkout through the
  existing format-plugin serializer, producing format-native `.sicf.xml` only
  from evidence-bounded metadata. Missing essential snapshot fields fail closed
  rather than serialize invented empty values.
- Keep deleted objects and non-direct/evidence-missing rows fail-closed as
  typed unsupported entries.
- Map only metadata present in the ADT evidence: ICF service name, description,
  language, canonical URL, parent, and one service handler/order. Fields absent
  from a response remain absent; no ICF authentication, additional handlers,
  OTR texts/uses, or other unsupported repository fields are invented. `.adt`
  remains provenance/index/ownership/caveat metadata only.

## Capabilities

### Modified Capabilities

- `transport-source-manifest`: adds direct `R3TR/SICF` objects to the explicit
  metadata-only snapshot policy while retaining fail-closed semantics for
  unsupported or evidence-missing cases.
- `adt-flow-checkout`: materializes scoped SICF metadata snapshots in head
  mode while preserving fail-closed base semantics and caveat visibility.

## Impact

- **Affected packages**: `adt-schemas`, `adt-contracts`, `adt-client`, `adk`,
  `adt-flow`, and focused tests. The existing abapGit SICF handler is
  sufficient when it receives evidence-bounded metadata.
- **Out of scope**: every other object type; write/create/update/delete/import/
  activation/deserialization expansion; exact immutable-history claims;
  active-head fallback outside the explicit metadata-snapshot contract; raw ADT
  payload storage in `.adt`; centralized fixture representation of synthetic
  schema-derived XML.
- **Compatibility**: additive read-only coverage only. Exact source-component
  semantics and ordinary unsupported-object behavior are unchanged.
