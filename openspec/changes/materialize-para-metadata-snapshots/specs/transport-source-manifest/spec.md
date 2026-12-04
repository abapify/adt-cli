## ADDED Requirements

### Requirement: Direct SET/GET parameter snapshots are explicitly inexact

When a non-deleted loadable direct `R3TR/PARA` object exposes no source
component or immutable versions relation, the manifest SHALL emit one entry with component
`metadata`, change kind `metadata-snapshot`, `exact` false, no base/head
reference, and diagnostic `METADATA_SNAPSHOT_ACTIVE_HEAD`.

The entry SHALL denote active-head-only inexact evidence. It SHALL NOT claim
immutable transport-boundary exactness or invent version provenance.

#### Scenario: Direct parameter has no source component

- **GIVEN** a transport contains a non-deleted direct `R3TR/PARA` object
- **AND** its ADT metadata is loadable but exposes no source component
- **WHEN** the transport source manifest is built
- **THEN** the manifest contains one `metadata-snapshot` entry for component `metadata`
- **THEN** the entry is not exact and carries `METADATA_SNAPSHOT_ACTIVE_HEAD`
- **THEN** the entry has no base or head source reference

#### Scenario: Parameter metadata has no immutable versions relation

- **GIVEN** a transport contains a non-deleted direct `R3TR/PARA` object
- **AND** its ADT metadata exposes a source-like component without an immutable versions relation
- **WHEN** the transport source manifest is built
- **THEN** the manifest contains one `metadata-snapshot` entry for component `metadata`
- **THEN** the entry is not exact and carries `METADATA_SNAPSHOT_ACTIVE_HEAD`

### Requirement: PARA active metadata loading is discovery-mediated

Loading a direct `R3TR/PARA` object SHALL use ADT discovery, not a hardcoded
REST path or Eclipse AFF/platform `wbobj` path. The resolver SHALL select the
collection with Atom category scheme exactly
`http://www.sap.com/wbobj/setgetparameters` and term exactly `parar`, trim
trailing slashes from its validated href, and append the lowercase object name
as one URI-encoded path segment.

#### Scenario: Discovery provides a safe parameter collection

- **GIVEN** ADT discovery contains exactly one collection with scheme `http://www.sap.com/wbobj/setgetparameters` and term `parar`
- **AND** its href is a safe server-relative path under `/sap/bc/adt/`
- **WHEN** a direct `R3TR/PARA` object is loaded
- **THEN** the object GET uses that collection href plus one lowercase encoded object-name segment
- **THEN** the loaded model exposes the resolved object URI only after successful load

### Requirement: Unsafe or missing PARA discovery evidence fails closed

The resolver SHALL require one unambiguous collection href that is a
server-relative absolute path under `/sap/bc/adt/`. Missing or ambiguous
collections, query strings, fragments, backslashes, whitespace, authority or
protocol-relative forms, traversal, encoded traversal, and malformed encoding
SHALL raise typed unsupported resolution before any object GET. No active
metadata snapshot shall be fabricated from a guessed route.

#### Scenario: Discovery omits the parameter collection

- **GIVEN** ADT discovery has no collection with scheme `http://www.sap.com/wbobj/setgetparameters` and term `parar`
- **WHEN** a direct `R3TR/PARA` object is loaded
- **THEN** loading fails closed with typed unsupported resolution
- **THEN** no object GET is attempted and no metadata snapshot is created

#### Scenario: Discovery href is unsafe

- **GIVEN** the matching discovery collection href contains a query string, fragment, traversal, encoded traversal, backslash, whitespace, or authority/protocol-relative form
- **WHEN** a direct `R3TR/PARA` object is loaded
- **THEN** loading fails closed with typed unsupported resolution
- **THEN** no object GET is attempted and no metadata snapshot is created

### Requirement: PARA snapshot eligibility is limited to direct rows

`PARA` metadata-snapshot eligibility SHALL apply only when the original CTS row
is itself a direct `R3TR/PARA` row naming the same repository object.
Indirect, subtype, composite, or evidence-missing rows SHALL NOT enter the
active-head snapshot path and SHALL retain ordinary typed unsupported or
failure diagnostics.

#### Scenario: Non-direct parameter row remains unsupported

- **GIVEN** a transport contains a non-direct row whose type or pgmid is not direct `R3TR/PARA`
- **WHEN** the transport source manifest is built
- **THEN** the manifest does not contain a `metadata-snapshot` entry for it
- **THEN** it reports the ordinary typed unsupported or resolution diagnostic without inventing ownership evidence

### Requirement: Deleted direct parameters do not use active-head snapshots

When inventory marks a direct `R3TR/PARA` object as deleted, the manifest SHALL
NOT emit an active-head metadata snapshot. It SHALL remain a typed unsupported
omission with the existing deleted-source diagnostic because this slice does
not implement deletion tombstones for metadata-only objects.

#### Scenario: Deleted parameter remains unsupported

- **GIVEN** a transport inventory entry marks a direct `R3TR/PARA` object as deleted
- **AND** its metadata exposes no source component
- **WHEN** the transport source manifest is built
- **THEN** the manifest does not contain a `metadata-snapshot` entry for it
- **THEN** it reports an unsupported entry with `DELETED_SOURCE_BASE_UNAVAILABLE`

### Requirement: Parameter session state is not repository state

The manifest and ADK metadata snapshot SHALL treat wire-response `userValue`
and `currentValue` as user/session response state. They SHALL NOT be required
for repository object identity and SHALL NOT be serialized into repository
payload state.

#### Scenario: Response carries user and current values

- **GIVEN** a direct `R3TR/PARA` ADT response contains `userValue` or `currentValue`
- **WHEN** the object is loaded for manifest or checkout evidence
- **THEN** stable object metadata remains available without those values
- **THEN** those values are not materialized as repository state
