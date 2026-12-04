## ADDED Requirements

### Requirement: Head checkout materializes direct parameter metadata snapshots through the format plugin

Head-mode checkout SHALL materialize direct `R3TR/PARA` entries carrying
`METADATA_SNAPSHOT_ACTIVE_HEAD` by loading the ADK object and invoking the
active format plugin's materialization contract. For abapGit the produced
object payload SHALL be the format-native `.para.xml` serialization. Flow SHALL
NOT write SAP ADT XML or raw ADT object metadata as the object payload and
SHALL NOT bypass the format plugin.

#### Scenario: Parameter snapshot materializes in head mode

- **GIVEN** a head checkout manifest contains a direct `R3TR/PARA` `metadata-snapshot` entry
- **AND** the abapGit format plugin is active
- **WHEN** checkout runs
- **THEN** the ADK parameter object is loaded once through the flow object-loading boundary
- **THEN** the abapGit plugin produces the format-native `.para.xml` file
- **THEN** no source body is fetched for the metadata component

### Requirement: Parameter snapshots remain caveat evidence, never exact provenance

A successfully materialized PARA metadata snapshot SHALL be exposed as typed
caveat evidence with diagnostic `METADATA_SNAPSHOT_ACTIVE_HEAD`. The
corresponding manifest entry SHALL remain inexact, descriptor source selections
SHALL remain empty, and checkout/report consumers SHALL NOT treat it as
immutable transport-boundary provenance.

#### Scenario: Descriptor records provenance without payload duplication

- **GIVEN** a PARA metadata snapshot is materialized
- **WHEN** its object descriptor is written
- **THEN** the descriptor records identity, owned file paths and hashes, package path, and metadata-snapshot caveat provenance
- **THEN** descriptor source selections remain empty
- **THEN** it does not embed the `.para.xml` payload or raw ADT metadata

#### Scenario: Snapshot descriptors avoid the exact-head fast path

- **GIVEN** an object descriptor records a PARA metadata snapshot caveat
- **WHEN** a later head checkout is evaluated
- **THEN** the exact-head fast path does not treat it as immutable exact reuse
- **THEN** active metadata can be refreshed through the normal manifest path

### Requirement: Parameter user and current values are not serialized as repository state

Head-mode materialization SHALL produce repository state only from stable
object metadata supported by the abapGit PARA serializer. Wire-response
`userValue` and `currentValue` SHALL NOT be written into `.para.xml` or `.adt`
as object payload state.

#### Scenario: Session values do not enter repository files

- **GIVEN** a loaded PARA wire response contained `userValue` or `currentValue`
- **WHEN** head checkout materializes the object
- **THEN** `.para.xml` contains the abapGit `TPARA`/`TPARAT` metadata shape
- **THEN** neither `.para.xml` nor `.adt` stores those session values as repository payload state

### Requirement: Base checkout does not use active parameter metadata as pre-transport state

Base-mode checkout SHALL NOT materialize active PARA metadata snapshots as the
pre-transport boundary. Ordinary base checkout SHALL fail closed for these
entries; explicit partial/index-on-inexact behavior SHALL record them as
omissions rather than fabricate base state.

#### Scenario: Base checkout rejects parameter snapshot evidence

- **GIVEN** a base checkout manifest contains a PARA metadata-snapshot entry
- **WHEN** ordinary checkout runs without partial opt-in
- **THEN** checkout fails closed with an inexact-manifest error
- **THEN** no active `.para.xml` file is written as base state
