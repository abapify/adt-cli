## ADDED Requirements

### Requirement: TRAN is a direct-only inexact metadata snapshot type

`TRAN` SHALL be admitted only for direct `R3TR/TRAN` transport rows with matching identity and typed `TRAN/T` response evidence. Snapshots SHALL carry `METADATA_SNAPSHOT_ACTIVE_HEAD` caveats and SHALL NOT imply revision/version fidelity.

#### Scenario: Non-direct or mismatched row

- **WHEN** a transport row is not direct, has mismatched identity, or typed response evidence is incomplete
- **THEN** it is not materialized as a transaction snapshot
