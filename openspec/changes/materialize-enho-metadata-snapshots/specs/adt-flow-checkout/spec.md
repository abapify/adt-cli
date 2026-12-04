## ADDED Requirements

### Requirement: Head checkout materializes proven enhancement metadata snapshots through the format plugin

Head-mode checkout SHALL materialize direct subtype-proven `R3TR/ENHO` entries
carrying `METADATA_SNAPSHOT_ACTIVE_HEAD` by loading the ADK object and invoking
the active format plugin's materialization contract. For abapGit the produced
object payload SHALL be the format-native `.enho.xml` serialization. Flow SHALL
NOT write SAP ADT XML or raw ADT object metadata as the object payload and
SHALL NOT bypass the format plugin.

#### Scenario: Enhancement snapshot materializes in head mode

- **GIVEN** a head checkout manifest contains a direct subtype-proven `R3TR/ENHO` `metadata-snapshot` entry
- **AND** the abapGit format plugin is active
- **WHEN** checkout runs
- **THEN** the ADK enhancement object is loaded once through the flow object-loading boundary
- **THEN** the abapGit plugin produces the format-native `.enho.xml` file
- **THEN** no source body is fetched for the metadata component

### Requirement: ENHO abapGit payload contains only evidenced metadata fields

The abapGit ENHO serializer SHALL derive `BADI_IMPL` only from explicit
`ENHO/XHH` evidence or explicit pre-existing tool evidence. It SHALL include
`SHORTTEXT` only when present in typed object metadata. It SHALL NOT fabricate
BAdI implementation rows, implementation classes, filters, hook enhancement
entries, source bodies, or original-object payload data. Missing essential
metadata SHALL fail closed rather than produce guessed abapGit state.

#### Scenario: Metadata-only enhancement omits implementation payload tables

- **GIVEN** a loaded ENHO/XHH object has envelope metadata but no typed BAdI implementation entries
- **WHEN** head checkout materializes the object
- **THEN** `.enho.xml` contains the abapGit tool and evidenced short text
- **THEN** it does not contain an invented `IMPL` row, filter payload, hook enhancement payload, or source body

### Requirement: Enhancement snapshots remain caveat evidence, never exact provenance

A successfully materialized ENHO metadata snapshot SHALL be exposed as typed
caveat evidence with diagnostic `METADATA_SNAPSHOT_ACTIVE_HEAD`. The
corresponding manifest entry SHALL remain inexact, descriptor source selections
SHALL remain empty, and checkout/report consumers SHALL NOT treat it as
immutable transport-boundary provenance.

#### Scenario: Descriptor records provenance without payload duplication

- **GIVEN** an ENHO metadata snapshot is materialized
- **WHEN** its object descriptor is written
- **THEN** the descriptor records identity, owned file paths and hashes, package path, and metadata-snapshot caveat provenance
- **THEN** descriptor source selections remain empty
- **THEN** it does not embed the `.enho.xml` payload or raw ADT metadata

#### Scenario: Snapshot descriptors avoid the exact-head fast path

- **GIVEN** an object descriptor records an ENHO metadata snapshot caveat
- **WHEN** a later head checkout is evaluated
- **THEN** the exact-head fast path does not treat it as immutable exact reuse
- **THEN** active metadata can be refreshed through the normal manifest path

### Requirement: Base checkout does not use active enhancement metadata as pre-transport state

Base-mode checkout SHALL NOT materialize active ENHO metadata snapshots as the
pre-transport boundary. Ordinary base checkout SHALL fail closed for these
entries; explicit partial/index-on-inexact behavior SHALL record them as
omissions rather than fabricate base state.

#### Scenario: Base checkout rejects enhancement snapshot evidence

- **GIVEN** a base checkout manifest contains an ENHO metadata-snapshot entry
- **WHEN** ordinary checkout runs without partial opt-in
- **THEN** checkout fails closed with an inexact-manifest error
- **THEN** no active `.enho.xml` file is written as base state
