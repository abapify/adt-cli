## ADDED Requirements

### Requirement: Non-source inventory resolutions are intentional source-coverage exclusions

Coverage assessment SHALL treat an inventory row with a matching
`outcome='non-source'` inventory resolution as intentionally excluded
source-irrelevant evidence. Such a row SHALL NOT emit
`COVERAGE_OWNERSHIP_UNMAPPED`, SHALL NOT count as an unmapped gap, and SHALL be
excluded from the schema-version-1 source-relevant `inventory.entries` and
`inventory.mapped` counts. The raw report inventory and the `non-source`
resolution SHALL remain the audit evidence; no additive count is required.

#### Scenario: Non-source rows do not create ownership omissions

- **GIVEN** a valid report inventory contains `R3TR/TABU`, `R3TR/CDAT`, or `LIMU/ADIR` rows
- **AND** `inventoryResolutions` records those rows with outcome `non-source`
- **WHEN** coverage is assessed
- **THEN** no omission uses `COVERAGE_OWNERSHIP_UNMAPPED` for those rows
- **THEN** those rows are excluded from the assessment inventory counts
- **THEN** the report can be complete when every source-relevant row and owned file is otherwise verified

#### Scenario: Raw non-source inventory remains auditable through resolutions

- **GIVEN** a report contains raw non-source inventory rows and matching `non-source` resolutions
- **WHEN** coverage is assessed
- **THEN** the assessment does not fabricate a materialized owner for those rows
- **THEN** callers can still audit the exclusions through the persisted report inventory and `inventoryResolutions`

#### Scenario: Ordinary unresolved and unmapped rows remain gaps

- **GIVEN** a report contains an unresolved source-relevant inventory row and another inventory row with no owner mapping
- **WHEN** coverage is assessed
- **THEN** the unresolved row keeps its typed diagnostic omission
- **THEN** the unmapped row emits `COVERAGE_OWNERSHIP_UNMAPPED`
- **THEN** non-source exclusion does not suppress either omission
