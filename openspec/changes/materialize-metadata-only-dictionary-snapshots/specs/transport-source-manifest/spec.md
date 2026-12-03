## ADDED Requirements

### Requirement: Metadata-only dictionary snapshots are explicitly inexact

When a loadable DOMA, DTEL, or TTYP object exposes no source component or
immutable versions relation, the manifest SHALL emit one entry with component
`metadata`, change kind `metadata-snapshot`, `exact` false, no base/head
reference, and diagnostic `METADATA_SNAPSHOT_ACTIVE_HEAD`.

The entry SHALL denote active-head-only inexact evidence. It SHALL NOT claim
immutable transport-boundary exactness or invent version provenance.

#### Scenario: Domain has no source versions relation

- **GIVEN** a transport contains a DOMA object
- **AND** its ADT metadata is loadable but exposes no source component
- **WHEN** the transport source manifest is built
- **THEN** the manifest contains one `metadata-snapshot` entry for component `metadata`
- **THEN** the entry is not exact and carries `METADATA_SNAPSHOT_ACTIVE_HEAD`

#### Scenario: Source-like metadata has no versions relation

- **GIVEN** a transport contains a DOMA object
- **AND** its ADT metadata exposes a source-like component without an immutable versions relation
- **WHEN** the transport source manifest is built
- **THEN** the manifest contains one `metadata-snapshot` entry for component `metadata`
- **THEN** the entry is not exact and carries `METADATA_SNAPSHOT_ACTIVE_HEAD`

#### Scenario: Data elements and table types use the same rule

- **GIVEN** a transport contains DTEL or TTYP objects without source components
- **WHEN** the transport source manifest is built
- **THEN** each object receives the same explicit inexact metadata-snapshot entry

### Requirement: Deleted metadata-only objects do not use active-head snapshots

When inventory marks a DOMA, DTEL, or TTYP object as deleted, the manifest
SHALL NOT emit an active-head metadata snapshot. It SHALL remain an unsupported
omission with the existing deleted-source diagnostic because this slice does
not implement deletion tombstones for metadata-only objects.

#### Scenario: Deleted domain remains unsupported

- **GIVEN** a transport inventory entry marks a DOMA object as deleted
- **AND** its metadata exposes no source component
- **WHEN** the transport source manifest is built
- **THEN** the manifest does not contain a `metadata-snapshot` entry for it
- **THEN** it reports an unsupported entry with `DELETED_SOURCE_BASE_UNAVAILABLE`

### Requirement: Packages receive a typed boundary exclusion

DEVC repository objects SHALL NOT be materialized through the metadata-only
dictionary snapshot path. The manifest SHALL report them as unsupported with
diagnostic `PACKAGE_BOUNDARY_UNSUPPORTED` until package boundary semantics are
specified and implemented.

#### Scenario: Package appears in transport inventory

- **GIVEN** a transport contains a DEVC object
- **WHEN** the transport source manifest is built
- **THEN** the manifest contains an unsupported entry with diagnostic
  `PACKAGE_BOUNDARY_UNSUPPORTED`
- **THEN** no package files are synthesized by the metadata snapshot path
