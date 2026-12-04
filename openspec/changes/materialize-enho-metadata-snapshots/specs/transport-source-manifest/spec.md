## ADDED Requirements

### Requirement: Direct BAdI enhancement implementation snapshots are explicitly inexact

For a non-deleted subtype-proven direct `R3TR/ENHO` object whose safe
discovery-mediated ADT metadata load succeeds but exposes no immutable versions
evidence, the manifest SHALL emit one component `metadata` entry with
change kind `metadata-snapshot`, `exact` false, no base/head reference, and
diagnostic `METADATA_SNAPSHOT_ACTIVE_HEAD`. It SHALL NOT claim immutable
transport-boundary exactness.

#### Scenario: Proven enhancement implementation has no immutable versions

- **GIVEN** a transport contains a non-deleted direct `R3TR/ENHO` object
- **AND** the row carries consistent explicit `ENHO/XHH` subtype evidence
- **AND** its ADT metadata is loadable but exposes no immutable versions relation
- **WHEN** the transport source manifest is built
- **THEN** the manifest contains one `metadata-snapshot` entry for component `metadata`
- **THEN** the entry is not exact and carries `METADATA_SNAPSHOT_ACTIVE_HEAD`
- **THEN** the entry has no base or head source reference

### Requirement: ENHO exact version history remains out of scope

When a subtype-proven direct `R3TR/ENHO` object exposes immutable versions
evidence, the manifest SHALL NOT claim exact transport-boundary provenance in
this slice. It SHALL retain a typed unsupported entry with diagnostic
`OBJECT_TYPE_UNSUPPORTED` because exact ENHO version-history materialization is
explicitly out of scope.

#### Scenario: Proven enhancement implementation exposes versions evidence

- **GIVEN** a transport contains a non-deleted direct subtype-proven `R3TR/ENHO` object
- **AND** its ADT metadata exposes an immutable versions relation
- **WHEN** the transport source manifest is built
- **THEN** the manifest does not contain a `metadata-snapshot` entry for it
- **THEN** it reports a typed unsupported entry with diagnostic `OBJECT_TYPE_UNSUPPORTED` rather than exact source provenance

### Requirement: ENHO active metadata loading is discovery-mediated

Loading a direct `R3TR/ENHO` object for the metadata-snapshot path SHALL use
ADT discovery. The resolver SHALL select the collection with Atom category
scheme exactly `http://www.sap.com/wbobj/enhancements` and term exactly
`enhoxhh`, trim trailing slashes from its validated href, and append the
lowercase object name as one URI-encoded path segment. Platform `wbobj2` paths
SHALL NOT be treated as public REST evidence.

#### Scenario: Discovery provides a safe enhancement implementation collection

- **GIVEN** ADT discovery contains exactly one collection with scheme `http://www.sap.com/wbobj/enhancements` and term `enhoxhh`
- **AND** its href is a safe server-relative path under `/sap/bc/adt/`
- **WHEN** a direct proven `R3TR/ENHO` object is loaded
- **THEN** the object GET uses that collection href plus one lowercase encoded object-name segment
- **THEN** the loaded model exposes the resolved object URI after successful load

### Requirement: Unsafe or missing ENHO discovery evidence fails closed

The resolver SHALL require one unambiguous collection href that is a
server-relative absolute path under `/sap/bc/adt/`. Missing or ambiguous
collections, query strings, fragments, backslashes, whitespace, authority or
protocol-relative forms, traversal, encoded traversal, malformed encoding, and
invalid object names SHALL raise typed unsupported resolution before any object
GET. No active metadata snapshot shall be fabricated from a guessed route.

#### Scenario: Discovery omits the enhancement implementation collection

- **GIVEN** ADT discovery has no collection with scheme `http://www.sap.com/wbobj/enhancements` and term `enhoxhh`
- **WHEN** a direct proven `R3TR/ENHO` object is loaded
- **THEN** loading fails closed with typed unsupported resolution
- **THEN** no object GET is attempted and no metadata snapshot is created

### Requirement: ENHO snapshot eligibility requires direct subtype-proven rows

`ENHO` metadata-snapshot eligibility SHALL apply only when the original CTS row
is itself a direct `R3TR/ENHO` row naming the same repository object and the row
carries consistent explicit `ENHO/XHH` evidence in `wbtype` or the object URI.
Rows without subtype evidence, rows with contradictory evidence, `ENHO/XHB`
rows, indirect rows, and evidence-missing rows SHALL NOT enter the active-head
snapshot path and SHALL retain ordinary typed unsupported or failure
diagnostics.

#### Scenario: Direct enhancement row has no subtype evidence

- **GIVEN** a transport contains a direct `R3TR/ENHO` row
- **AND** the row has no `wbtype` or URI evidence proving `ENHO/XHH`
- **WHEN** the transport source manifest is built
- **THEN** the manifest does not contain a `metadata-snapshot` entry for it
- **THEN** it reports the ordinary typed unsupported or resolution diagnostic without inventing subtype evidence

#### Scenario: Hook implementation row remains unsupported

- **GIVEN** a transport contains a direct `R3TR/ENHO` row whose evidence indicates `ENHO/XHB`
- **WHEN** the transport source manifest is built
- **THEN** the manifest does not contain a `metadata-snapshot` entry for it

### Requirement: Loaded ENHO metadata must prove the same XHH object

The ADK metadata loader SHALL validate that the response object name matches
the requested object, the response type is exactly `ENHO/XHH`, a package
assignment is present, and the stable description required by the abapGit
metadata serializer is present. Mismatched or incomplete essential evidence
SHALL fail closed rather than serialize guessed state.

#### Scenario: Response type is not XHH

- **GIVEN** discovery resolution succeeds for an ENHO object name
- **AND** the ADT response type is absent or is not exactly `ENHO/XHH`
- **WHEN** the object is loaded for manifest or checkout evidence
- **THEN** loading fails closed and no metadata snapshot is materialized

### Requirement: Deleted direct enhancement implementations do not use active-head snapshots

When inventory marks a direct subtype-proven `R3TR/ENHO` object as deleted, the
manifest SHALL NOT emit an active-head metadata snapshot. It SHALL remain a
typed unsupported omission with the existing deleted-source diagnostic because
this slice does not implement deletion tombstones for metadata-only objects.

#### Scenario: Deleted enhancement implementation remains unsupported

- **GIVEN** a transport inventory entry marks a direct subtype-proven `R3TR/ENHO` object as deleted
- **WHEN** the transport source manifest is built
- **THEN** the manifest does not contain a `metadata-snapshot` entry for it
- **THEN** it reports an unsupported entry with `DELETED_SOURCE_BASE_UNAVAILABLE`
