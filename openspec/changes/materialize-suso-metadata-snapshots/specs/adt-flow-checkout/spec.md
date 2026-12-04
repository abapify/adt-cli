## ADDED Requirements

### Requirement: Head checkout materializes direct authorization object metadata snapshots through the format plugin

Head-mode checkout SHALL materialize direct `R3TR/SUSO` entries carrying
`METADATA_SNAPSHOT_ACTIVE_HEAD` by loading the ADK object and invoking the
active format plugin's materialization contract. For abapGit the produced
object payload SHALL be the format-native `.suso.xml` serialization. Flow
SHALL NOT write SAP ADT XML or raw ADT object metadata as the object payload
and SHALL NOT bypass the format plugin.

#### Scenario: Authorization object snapshot materializes in head mode

- **GIVEN** a head checkout manifest contains a direct `R3TR/SUSO` `metadata-snapshot` entry
- **AND** the abapGit format plugin is active
- **WHEN** checkout runs
- **THEN** the ADK authorization object is loaded once through the flow object-loading boundary
- **THEN** the abapGit plugin produces the format-native `.suso.xml` file
- **THEN** no source body is fetched for the metadata component

### Requirement: Authorization object snapshots remain caveat evidence, never exact provenance

A successfully materialized SUSO metadata snapshot SHALL be exposed as typed
caveat evidence with diagnostic `METADATA_SNAPSHOT_ACTIVE_HEAD`. The
corresponding manifest entry SHALL remain inexact, descriptor source
selections SHALL remain empty, and checkout/report consumers SHALL NOT treat
it as immutable transport-boundary provenance.

#### Scenario: Descriptor records provenance without payload duplication

- **GIVEN** a SUSO metadata snapshot is materialized
- **WHEN** its object descriptor is written
- **THEN** the descriptor records identity, owned file paths and hashes, package path, and metadata-snapshot caveat provenance
- **THEN** descriptor source selections remain empty
- **THEN** it does not embed the `.suso.xml` payload or raw ADT metadata

#### Scenario: Snapshot descriptors avoid the exact-head fast path

- **GIVEN** an object descriptor records a SUSO metadata snapshot caveat
- **WHEN** a later head checkout is evaluated
- **THEN** the exact-head fast path does not treat it as immutable exact reuse
- **THEN** active metadata can be refreshed through the normal manifest path

### Requirement: Authorization object serialization is evidence-bounded

Head-mode materialization SHALL produce repository state only from stable
object metadata supported by the abapGit SUSO serializer and present in the
ADT response. Undefined optional fields SHALL remain absent. Flow SHALL NOT
invent function block, conversion, description, authorization-field, or other
metadata absent from the response.

#### Scenario: Optional authorization metadata is not fabricated

- **GIVEN** a loaded SUSO object has an object class and named authorization fields but no function-block or conversion evidence
- **WHEN** head checkout materializes the object
- **THEN** `.suso.xml` contains the abapGit `TOBJ`/`TOBJT` metadata shape for the evidenced fields
- **THEN** neither `.suso.xml` nor `.adt` stores invented function-block or conversion values

### Requirement: Base checkout does not use active authorization object metadata as pre-transport state

Base-mode checkout SHALL NOT materialize active SUSO metadata snapshots as
the pre-transport boundary. Ordinary base checkout SHALL fail closed for
these entries; explicit partial/index-on-inexact behavior SHALL record them
as omissions rather than fabricate base state.

#### Scenario: Base checkout rejects authorization object snapshot evidence

- **GIVEN** a base checkout manifest contains a SUSO metadata-snapshot entry
- **WHEN** ordinary checkout runs without partial opt-in
- **THEN** checkout fails closed with an inexact-manifest error
- **THEN** no active `.suso.xml` file is written as base state
