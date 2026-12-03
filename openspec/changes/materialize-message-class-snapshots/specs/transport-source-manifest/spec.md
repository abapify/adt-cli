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

### Requirement: Explicit-evidence message rows resolve to their MSAG owner as a narrow passthrough

`LIMU/MESS` ownership SHALL be resolved only from both explicit structural CTS
evidence parts on the row: an MSAG-main-type wbtype (`MSAG` or subtype forms
such as `MSAG/MS`) and a messageclass URI naming the owner class. Rows missing
either part SHALL fail closed with `MESS_SOURCE_OWNER_UNRESOLVED`. The
composite message object name SHALL NOT be parsed. There is no live SAP
production validation; wbtype+URI evidence is structural, not inference.

#### Scenario: Explicit-evidence message row resolves to its MSAG owner

- **GIVEN** a transport contains a `LIMU/MESS` object row
- **AND** the row carries an MSAG wbtype and a messageclass URI naming the owning class
- **WHEN** the transport source manifest is built
- **THEN** the entry records the `R3TR/MSAG` owner as its repository object
- **THEN** the entry follows the owner metadata-snapshot semantics unchanged as a narrow passthrough
- **THEN** sibling rows of the same owner collapse onto one materialized snapshot

#### Scenario: Documentation and parameter types are not synthesized

- **GIVEN** a message class is materialized as a metadata snapshot
- **WHEN** the manifest is built
- **THEN** no DOCU or PARA objects are synthesized from message-class metadata

#### Scenario: Unevidenced message row remains typed unsupported

- **GIVEN** a transport contains a `LIMU/MESS` object row
- **AND** the row lacks the MSAG wbtype or the messageclass URI evidence
- **WHEN** the transport source manifest is built
- **THEN** the manifest does not contain a `metadata-snapshot` entry for it
- **THEN** it reports a typed unsupported entry with `MESS_SOURCE_OWNER_UNRESOLVED`
- **THEN** ownership is not inferred from the composite message object name

#### Scenario: Ordinary unsupported object behavior is unchanged

- **GIVEN** a transport contains a source-bearing object type outside the metadata snapshot policy
- **AND** its source component has no immutable versions relation
- **WHEN** the transport source manifest is built
- **THEN** the manifest reports the ordinary `SOURCE_COMPONENT_VERSIONS_UNAVAILABLE` unsupported entry
- **THEN** it does not convert the object to a metadata snapshot

### Requirement: Deleted message leaf deletion does not propagate to its MSAG owner

When an explicit-evidence `LIMU/MESS` row is marked deleted, the deletion flag
SHALL NOT propagate to its resolved MSAG owner: deleting one message leaf does
not delete the owning message class. This leaf-owner mapping SHALL remain
distinct from direct deleted `R3TR/MSAG` objects, which fail closed as typed
unsupported because metadata deletion tombstones and immutable metadata history
are not implemented.

#### Scenario: Deleted explicit-evidence message leaf still uses a non-deleted owner

- **GIVEN** a transport contains a `LIMU/MESS` object row marked as deleted
- **AND** the row carries an MSAG wbtype and a messageclass URI naming the owning class
- **WHEN** the transport source manifest is built
- **THEN** the row resolves to the `R3TR/MSAG` owner as non-deleted
- **THEN** the owner metadata-snapshot semantics apply unchanged
- **THEN** unlike a direct deleted `R3TR/MSAG` object, no `DELETED_SOURCE_BASE_UNAVAILABLE` unsupported entry is produced merely because the message leaf was deleted

### Requirement: Direct MSAG rows dominate same-owner message passthrough rows

When inventory contains both a direct `R3TR/MSAG` row and explicit-evidence
`LIMU/MESS` rows for the same owner, deduplication SHALL select the direct row
regardless of inventory ordering. The direct row's deletion state SHALL control
the result. The shared owner SHALL still produce only one entry, never
contradictory active and deleted entries.

#### Scenario: Direct deleted MSAG dominates regardless of inventory order

- **GIVEN** a transport contains a direct `R3TR/MSAG` row marked as deleted
- **AND** the same transport contains an explicit-evidence `LIMU/MESS` row resolving to the same MSAG owner
- **WHEN** the transport source manifest is built with either row first in inventory
- **THEN** deduplication selects the direct `R3TR/MSAG` row
- **THEN** the manifest emits one unsupported entry with `DELETED_SOURCE_BASE_UNAVAILABLE`
- **THEN** it does not emit an active-head metadata snapshot for the same MSAG owner

#### Scenario: Direct non-deleted MSAG dominates regardless of inventory order

- **GIVEN** a transport contains a direct non-deleted `R3TR/MSAG` row
- **AND** the same transport contains an explicit-evidence `LIMU/MESS` row resolving to the same MSAG owner
- **WHEN** the transport source manifest is built with either row first in inventory
- **THEN** deduplication selects the direct `R3TR/MSAG` row
- **THEN** the manifest emits one metadata snapshot through that direct row
