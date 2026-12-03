## ADDED Requirements

### Requirement: Head checkout materializes direct message-class metadata snapshots through the format plugin

Head-mode checkout SHALL materialize direct `R3TR/MSAG` entries carrying
`METADATA_SNAPSHOT_ACTIVE_HEAD` by loading the ADK object and invoking the
active format plugin's materialization contract. For abapGit the produced
object payload SHALL be the format-native `.msag.xml` serialization. Flow SHALL
NOT write SAP ADT XML or raw ADT object metadata as the object payload and
SHALL NOT bypass the format plugin.

#### Scenario: Message-class snapshot materializes in head mode

- **GIVEN** a head checkout manifest contains a direct `R3TR/MSAG` `metadata-snapshot` entry
- **AND** the abapGit format plugin is active
- **WHEN** checkout runs
- **THEN** the ADK message class is loaded once through the flow object-loading boundary
- **THEN** the abapGit plugin produces the format-native `.msag.xml` file
- **THEN** no source body is fetched for the metadata component

### Requirement: Owner-resolved message rows materialize through their MSAG repository object

Head-mode checkout SHALL classify, group, load, and report owner-resolved
`metadata-snapshot` entries (explicit-evidence `LIMU/MESS` rows) by their
materialized `R3TR/MSAG` repository object rather than the original CTS leaf.

#### Scenario: Owner-resolved message rows materialize as one MSAG snapshot

- **GIVEN** a head checkout manifest contains `LIMU/MESS` `metadata-snapshot` entries resolved to one `R3TR/MSAG` repository owner
- **WHEN** checkout runs
- **THEN** the owning ADK message class is loaded once and materialized through the format plugin
- **THEN** the caveat evidence names the materialized MSAG owner
- **THEN** the entries are never dropped because the original CTS leaf type is not a snapshot type

### Requirement: Message-class snapshots remain caveat evidence, never exact provenance

A successfully materialized MSAG metadata snapshot SHALL be exposed as typed
caveat evidence with diagnostic `METADATA_SNAPSHOT_ACTIVE_HEAD`. The
corresponding manifest entry SHALL remain inexact, descriptor source selections
SHALL remain empty, and checkout/report consumers SHALL NOT treat it as
immutable transport-boundary provenance.

#### Scenario: Descriptor records provenance without payload duplication

- **GIVEN** an MSAG metadata snapshot is materialized
- **WHEN** its object descriptor is written
- **THEN** the descriptor records identity, owned file paths and hashes, package path, and metadata-snapshot caveat provenance
- **THEN** descriptor source selections remain empty
- **THEN** it does not embed the `.msag.xml` payload or raw ADT metadata

#### Scenario: Snapshot descriptors avoid the exact-head fast path

- **GIVEN** an object descriptor records an MSAG metadata snapshot caveat
- **WHEN** a later head checkout is evaluated
- **THEN** the exact-head fast path does not treat it as immutable exact reuse
- **THEN** active metadata can be refreshed through the normal manifest path

### Requirement: Base checkout does not use active message-class metadata as pre-transport state

Base-mode checkout SHALL NOT materialize active MSAG metadata snapshots as the
pre-transport boundary. Ordinary base checkout SHALL fail closed for these
entries; explicit partial/index-on-inexact behavior SHALL record them as
omissions rather than fabricate base state.

#### Scenario: Base checkout rejects message-class snapshot evidence

- **GIVEN** a base checkout manifest contains an MSAG metadata-snapshot entry
- **WHEN** ordinary checkout runs without partial opt-in
- **THEN** checkout fails closed with an inexact-manifest error
- **THEN** no active `.msag.xml` file is written as base state
