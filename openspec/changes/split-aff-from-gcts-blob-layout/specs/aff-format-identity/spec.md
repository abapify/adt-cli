# aff-format-identity

## ADDED Requirements

### Requirement: AFF is the canonical serializer identity

The existing AFF serializer SHALL expose `aff` as its canonical format
identity. The legacy `gcts` identifier MAY remain registered as a
compatibility alias during migration, but it SHALL be documented as an
alias rather than as proof of database-blob gCTS layout support.

#### Scenario: Canonical AFF lookup

- **WHEN** a consumer resolves format `aff`
- **THEN** the AFF serializer is returned with canonical id `aff`

#### Scenario: Legacy gCTS alias remains compatible during migration

- **WHEN** an existing consumer resolves format `gcts` before migration
- **THEN** the same AFF serializer capability remains available through a
  clearly documented legacy alias

### Requirement: AFF and database-blob gCTS layouts are not conflated

Plugin descriptions and user-facing documentation SHALL distinguish AFF
`<name>.<type>.json` object serialization from the database-blob
`.asx.json` layout observed in real gCTS repositories. Database-blob gCTS
materialization SHALL be implemented by a separate plugin with its own
schema, fixtures, layout parser, and coverage evidence.

#### Scenario: Documentation distinguishes formats

- **WHEN** a user reads the AFF plugin format documentation
- **THEN** the documentation does not claim that AFF companion layout is
  the database-blob layout used by observed gCTS repositories

#### Scenario: Blob-layout support requires separate evidence

- **WHEN** database-blob gCTS support is implemented
- **THEN** it is validated against real or faithfully sanitized `.asx.json`
  gCTS repository fixtures rather than AFF examples alone
