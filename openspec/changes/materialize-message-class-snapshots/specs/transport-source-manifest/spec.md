## ADDED Requirements

### Requirement: Direct message-class snapshots are explicitly inexact

When a loadable direct `R3TR/MSAG` object exposes no source component or
immutable versions relation, the manifest SHALL emit one entry with component
`metadata`, change kind `metadata-snapshot`, `exact` false, no base/head
reference, and diagnostic `METADATA_SNAPSHOT_ACTIVE_HEAD`.

The entry SHALL denote active-head-only inexact evidence. It SHALL NOT claim
immutable transport-boundary exactness or invent version provenance.

#### Scenario: Direct message class has no source component

- **GIVEN** a transport contains a direct `R3TR/MSAG` object
- **AND** its ADT metadata is loadable but exposes no source component
- **WHEN** the transport source manifest is built
- **THEN** the manifest contains one `metadata-snapshot` entry for component `metadata`
- **THEN** the entry is not exact and carries `METADATA_SNAPSHOT_ACTIVE_HEAD`
- **THEN** the entry has no base or head source reference

#### Scenario: Message-class metadata has no immutable versions relation

- **GIVEN** a transport contains a direct `R3TR/MSAG` object
- **AND** its ADT metadata exposes a source-like component without an immutable versions relation
- **WHEN** the transport source manifest is built
- **THEN** the manifest contains one `metadata-snapshot` entry for component `metadata`
- **THEN** the entry is not exact and carries `METADATA_SNAPSHOT_ACTIVE_HEAD`

### Requirement: Deleted direct message classes do not use active-head snapshots

When inventory marks a direct `R3TR/MSAG` object as deleted, the manifest SHALL
NOT emit an active-head metadata snapshot. It SHALL remain a typed unsupported
omission with the existing deleted-source diagnostic because this slice does
not implement deletion tombstones for metadata-only objects.

#### Scenario: Deleted message class remains unsupported

- **GIVEN** a transport inventory entry marks a direct `R3TR/MSAG` object as deleted
- **AND** its metadata exposes no source component
- **WHEN** the transport source manifest is built
- **THEN** the manifest does not contain a `metadata-snapshot` entry for it
- **THEN** it reports an unsupported entry with `DELETED_SOURCE_BASE_UNAVAILABLE`

### Requirement: Unvalidated message rows and related object types are not inferred

`LIMU/MESS` ownership resolution is outside this slice because validated SAP
CTS evidence for the row shape is unavailable. The manifest SHALL NOT infer an
MSAG repository owner from a `LIMU/MESS` row and SHALL NOT emit an active-head
metadata snapshot for it. The row SHALL remain typed unsupported.

DOCU and PARA coverage is also outside this slice. The implementation SHALL NOT
synthesize documentation or parameter objects from message-class metadata.

#### Scenario: Message row remains typed unsupported

- **GIVEN** a transport contains a `LIMU/MESS` object row
- **WHEN** the transport source manifest is built
- **THEN** the manifest does not contain a `metadata-snapshot` entry for it
- **THEN** it reports a typed unsupported entry rather than an inferred MSAG owner

#### Scenario: Ordinary unsupported object behavior is unchanged

- **GIVEN** a transport contains a source-bearing object type outside the metadata snapshot policy
- **AND** its source component has no immutable versions relation
- **WHEN** the transport source manifest is built
- **THEN** the manifest reports the ordinary `SOURCE_COMPONENT_VERSIONS_UNAVAILABLE` unsupported entry
- **THEN** it does not convert the object to a metadata snapshot
