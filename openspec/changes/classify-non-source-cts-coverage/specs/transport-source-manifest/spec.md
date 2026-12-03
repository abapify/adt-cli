## ADDED Requirements

### Requirement: Evidence-backed non-source CTS rows are excluded before source discovery

The transport source manifest SHALL classify exactly `R3TR/TABU`,
`R3TR/CDAT`, and `LIMU/ADIR` as non-source rows, in addition to existing
`R3TR/SUSK`. A non-source row SHALL remain auditable but SHALL produce no
manifest entry or source discovery.

`SVIM` SHALL NOT be classified as non-source because it is a repository object
type even when the active implementation does not support it.

#### Scenario: TABU table contents remain auditable without materialization

- **GIVEN** a transport contains an `R3TR/TABU` table-contents row
- **WHEN** the transport source manifest is built
- **THEN** inventory retains the CTS row
- **THEN** `inventoryResolutions` contains that row with outcome `non-source`
- **THEN** no manifest entry is produced and no source-history retrieval is attempted for it

#### Scenario: CDAT view-cluster data remains auditable without materialization

- **GIVEN** a transport contains an `R3TR/CDAT` view-cluster maintenance-data row
- **WHEN** the transport source manifest is built
- **THEN** inventory retains the CTS row
- **THEN** `inventoryResolutions` contains that row with outcome `non-source`
- **THEN** no manifest entry is produced and no source-history retrieval is attempted for it

#### Scenario: ADIR object-directory bookkeeping remains auditable without materialization

- **GIVEN** a transport contains a `LIMU/ADIR` object-directory bookkeeping row
- **WHEN** the transport source manifest is built
- **THEN** inventory retains the CTS row
- **THEN** `inventoryResolutions` contains that row with outcome `non-source`
- **THEN** no manifest entry is produced and no source-history retrieval is attempted for it

#### Scenario: SVIM remains a repository object type

- **GIVEN** a transport contains an `R3TR/SVIM` row unsupported by the active implementation
- **WHEN** the transport source manifest is built
- **THEN** the row is not emitted with outcome `non-source`
- **THEN** it follows the ordinary unsupported or unresolved repository-object path
