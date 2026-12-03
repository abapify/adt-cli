## ADDED Requirements

### Requirement: Head checkout materializes dictionary metadata snapshots through the format plugin

Head-mode checkout SHALL materialize DOMA, DTEL, and TTYP entries carrying
`METADATA_SNAPSHOT_ACTIVE_HEAD` by loading the ADK object and invoking the
active format plugin's materialization contract. For abapGit the produced
object payload SHALL be the format-native `.doma.xml`, `.dtel.xml`, or
`.ttyp.xml` serialization. Flow SHALL NOT write SAP ADT XML or raw ADT object
metadata as the object payload and SHALL NOT bypass the format plugin.

#### Scenario: Domain snapshot materializes in head mode

- **GIVEN** a head checkout manifest contains a DOMA `metadata-snapshot` entry
- **AND** the abapGit format plugin is active
- **WHEN** checkout runs
- **THEN** the ADK domain is loaded once through the flow object-loading boundary
- **THEN** the abapGit plugin produces the format-native `.doma.xml` file
- **THEN** no source body is fetched for the metadata component

#### Scenario: Data element and table type snapshots materialize

- **GIVEN** DTEL and TTYP metadata-snapshot entries in head mode
- **WHEN** checkout runs with abapGit
- **THEN** format-native `.dtel.xml` and `.ttyp.xml` files are materialized

### Requirement: Metadata snapshots remain caveat evidence, never exact provenance

A successfully materialized metadata snapshot SHALL be exposed as typed caveat
evidence with diagnostic `METADATA_SNAPSHOT_ACTIVE_HEAD`. The corresponding
manifest entry SHALL remain inexact, descriptor source selections SHALL remain
empty, and checkout/report consumers SHALL NOT treat it as immutable transport
boundary provenance.

#### Scenario: Checkout report exposes the caveat

- **GIVEN** a DOMA snapshot was materialized successfully in head mode
- **WHEN** the structured checkout report is built
- **THEN** the object/component appears in caveat evidence with
  `METADATA_SNAPSHOT_ACTIVE_HEAD`
- **THEN** it is not marked exact and does not acquire a source version selection

#### Scenario: Partial report preserves caveat evidence

- **GIVEN** a partial head checkout materialized a metadata snapshot successfully
- **WHEN** the partial report is built
- **THEN** the object/component appears in optional caveat evidence with
  `METADATA_SNAPSHOT_ACTIVE_HEAD`

#### Scenario: Coverage assessment does not verify exact provenance

- **GIVEN** a checkout report contains a materialized metadata snapshot caveat
- **AND** all owned files otherwise match their descriptor hashes
- **WHEN** coverage is assessed
- **THEN** the caveat remains separately visible
- **THEN** source exactness is `inexact` rather than `verified`

#### Scenario: Descriptor caveat evidence prevents exact complete coverage

- **GIVEN** an object descriptor records a metadata snapshot caveat
- **AND** the coverage report carries no report-level caveat for the object
- **AND** all owned files otherwise match their descriptor hashes
- **WHEN** coverage is assessed
- **THEN** the descriptor caveat is visible in the assessment caveat evidence
- **THEN** source exactness is `inexact` rather than `verified` and the status
  is `partial`
- **THEN** a caveat row already present as report-level evidence is not
  duplicated

#### Scenario: Indexed-only assessment does not launder caveat evidence

- **GIVEN** an indexed-only report and a descriptor recording a metadata
  snapshot caveat
- **WHEN** coverage is assessed
- **THEN** source exactness remains `indexed-only` because no file evidence is
  verified in that mode
- **THEN** the status is `partial` and the caveat remains visible, so the
  snapshot is never treated as complete exact provenance

#### Scenario: Snapshot descriptors avoid the exact-head fast path

- **GIVEN** an object descriptor records a metadata snapshot caveat
- **WHEN** a later head checkout is evaluated
- **THEN** the exact-head fast path does not treat it as immutable exact reuse
- **THEN** active metadata can be refreshed through the normal manifest path

### Requirement: Base checkout does not use active metadata as pre-transport state

Base-mode checkout SHALL NOT materialize active metadata snapshots as the
pre-transport boundary. Ordinary base checkout SHALL fail closed for these
entries; explicit partial/index-on-inexact behavior SHALL record them as
omissions rather than fabricate base state.

#### Scenario: Base checkout rejects snapshot evidence

- **GIVEN** a base checkout manifest contains a DTEL metadata-snapshot entry
- **WHEN** ordinary checkout runs without partial opt-in
- **THEN** checkout fails closed with an inexact-manifest error
- **THEN** no active DTEL metadata file is written as base state

### Requirement: `.adt` remains provenance and ownership metadata only

The `.adt` area SHALL contain descriptors, inventory, ownership hashes, selected
immutable source references when they exist, and typed caveat provenance. It
SHALL NOT contain a second serialized copy of abapGit object payloads or raw
SAP ADT object metadata.

#### Scenario: Descriptor records ownership without payload duplication

- **GIVEN** a TTYP metadata snapshot is materialized
- **WHEN** its object descriptor is written
- **THEN** the descriptor records identity, owned file paths and hashes, package
  path, and metadata-snapshot caveat provenance
- **THEN** it does not embed the TTYP XML payload or raw ADT metadata
