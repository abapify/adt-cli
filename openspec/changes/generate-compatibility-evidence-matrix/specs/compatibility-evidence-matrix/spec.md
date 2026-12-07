## ADDED Requirements

### Requirement: Compatibility states are explicit and conservative

The system SHALL generate compatibility rows using distinct support states for
native typed support, generic fallback support, source-backed but unproven
support, unsupported capability, and unknown capability. The system SHALL NOT
infer native typed support from object registration alone, generic URI tools,
or aggregate write-safety object-type lists.

#### Scenario: Registration without lifecycle proof

- **GIVEN** an ADK object type registration
- **WHEN** no object-type-specific lifecycle operation implementation or explicit tested capability metadata exists
- **THEN** the matrix records registration and endpoint facts as SDK evidence
- **THEN** it does not report full native CRUD support solely because the type is registered

#### Scenario: Generic source operation

- **GIVEN** a type-agnostic source read or write implementation
- **WHEN** an object row is generated
- **THEN** the operation may be reported only as generic fallback
- **THEN** it is not labeled native typed coverage

### Requirement: Evidence boundaries are machine-readable

The generated JSON artifact SHALL include a schema version, generator identity,
methodology and evidence-boundary metadata, object rows, operation support by
surface, evidence details, and a content-sensitive digest. Live SAP evidence
SHALL be explicitly absent and SHALL NOT be claimed.

#### Scenario: Public artifact inspection

- **WHEN** a consumer reads `website/static/compatibility-matrix.json`
- **THEN** it can determine the generator contract version and methodology boundary
- **THEN** it can distinguish source, fixture, mock, and live evidence levels
- **THEN** live evidence is marked absent rather than implied

### Requirement: AFF evidence remains file-format evidence

The row universe SHALL include the union of ADK-registered object types and
official AFF types. AFF round-trip results SHALL be represented as file-format
evidence only and SHALL NOT count as proof of ADT create, read, write, delete,
or activation support.

#### Scenario: AFF round-trip without ADT implementation

- **GIVEN** an AFF type with passing fixture round-trip evidence and no ADT lifecycle implementation
- **WHEN** the matrix is generated
- **THEN** the row includes AFF fixture evidence in a separate file-format section
- **THEN** ADT lifecycle operations remain conservative and are not upgraded by the AFF result

### Requirement: Generated documentation is fresh

The website Markdown page SHALL be generated through the existing docs-gen
pipeline, and the docs freshness check SHALL fail when either the Markdown page
or JSON artifact is stale.

#### Scenario: Stale generated matrix

- **GIVEN** source evidence or generator logic has changed
- **WHEN** `docs-gen:docs:check` runs without regenerating outputs
- **THEN** the check fails and identifies the stale generated file

#### Scenario: Fresh generated matrix

- **GIVEN** generated outputs are current
- **WHEN** `docs-gen:docs:check` runs
- **THEN** the check passes using content-sensitive comparison
