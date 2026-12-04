## ADDED Requirements

### Requirement: Head checkout materializes direct HTTP-service metadata snapshots through the format plugin

Head-mode checkout SHALL materialize direct `R3TR/SICF` entries carrying
`METADATA_SNAPSHOT_ACTIVE_HEAD` by loading the ADK object and invoking the
active format plugin's materialization contract. For abapGit the produced
object payload SHALL be the format-native `.sicf.xml` serialization. Flow
SHALL NOT write SAP ADT XML or raw ADT object metadata as the object payload
and SHALL NOT bypass the format plugin.

#### Scenario: HTTP-service snapshot materializes in head mode

- **GIVEN** a head checkout manifest contains a direct `R3TR/SICF` `metadata-snapshot` entry
- **AND** the abapGit format plugin is active
- **WHEN** checkout runs
- **THEN** the ADK HTTP-service object is loaded once through the flow object-loading boundary
- **THEN** the abapGit plugin produces the format-native `.sicf.xml` file
- **THEN** no source body is fetched for the metadata component

### Requirement: HTTP-service snapshots remain caveat evidence, never exact provenance

A successfully materialized SICF metadata snapshot SHALL be exposed as typed
caveat evidence with diagnostic `METADATA_SNAPSHOT_ACTIVE_HEAD`. The
corresponding manifest entry SHALL remain inexact, descriptor source
selections SHALL remain empty, and checkout/report consumers SHALL NOT treat
it as immutable transport-boundary provenance.

#### Scenario: Descriptor records provenance without payload duplication

- **GIVEN** a SICF metadata snapshot is materialized
- **WHEN** its object descriptor is written
- **THEN** the descriptor records identity, owned file paths and hashes, package path, and metadata-snapshot caveat provenance
- **THEN** descriptor source selections remain empty
- **THEN** it does not embed the `.sicf.xml` payload or raw ADT metadata

#### Scenario: Snapshot descriptors avoid the exact-head fast path

- **GIVEN** an object descriptor records a SICF metadata snapshot caveat
- **WHEN** a later head checkout is evaluated
- **THEN** the exact-head fast path does not treat it as immutable exact reuse
- **THEN** active metadata can be refreshed through the normal manifest path

### Requirement: HTTP-service serialization is evidence-bounded

Head-mode materialization SHALL produce repository state only from stable
object metadata supported by the abapGit SICF serializer and present in the
ADT response. Undefined optional fields SHALL remain absent. Flow SHALL NOT
invent ICF authentication, additional handlers, OTR texts/uses, descriptions,
or other metadata absent from the response. Missing essential snapshot fields
SHALL fail closed rather than serialize invented empty values.

#### Scenario: Optional HTTP-service metadata is not fabricated

- **GIVEN** a loaded SICF object has service name, description, language, canonical URL, parent, and one handler but no authentication or OTR evidence
- **WHEN** head checkout materializes the object
- **THEN** `.sicf.xml` contains the abapGit `ICFSERVICE`/`ICFDOCU`/single-handler metadata shape for the evidenced fields
- **THEN** neither `.sicf.xml` nor `.adt` stores invented authentication or OTR values

### Requirement: Base checkout does not use active HTTP-service metadata as pre-transport state

Base-mode checkout SHALL NOT materialize active SICF metadata snapshots as
the pre-transport boundary. Ordinary base checkout SHALL fail closed for
these entries; explicit partial/index-on-inexact behavior SHALL record them
as omissions rather than fabricate base state.

#### Scenario: Base checkout rejects HTTP-service snapshot evidence

- **GIVEN** a base checkout manifest contains a SICF metadata-snapshot entry
- **WHEN** ordinary checkout runs without partial opt-in
- **THEN** checkout fails closed with an inexact-manifest error
- **THEN** no active `.sicf.xml` file is written as base state
