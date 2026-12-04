## ADDED Requirements

### Requirement: Transaction metadata snapshots are discovery-mediated and fail closed

Direct `R3TR TRAN` rows MAY be materialized only through exact Atom discovery evidence and typed active-head transaction metadata. The response identity and `TRAN/T` type SHALL be validated before serialization. Dialog and report transactions SHALL require evidence-backed program/report name and dynpro number. Parameter, OO, variant, malformed, or incomplete transactions SHALL fail closed.

#### Scenario: Direct dialog transaction

- **WHEN** a direct `R3TR TRAN` row resolves through the exact discovery category and active-head evidence contains `dialogTransaction`, program name, dynpro, original language, and description
- **THEN** an explicitly caveated active-head metadata snapshot is materialized with only those evidenced fields

#### Scenario: Unsupported transaction family

- **WHEN** typed active-head evidence is a parameter, OO, or variant transaction
- **THEN** materialization fails closed and no hollow transaction artifact is emitted

#### Scenario: Direct report transaction

- **WHEN** a direct `R3TR TRAN` row resolves through the exact discovery category and active-head evidence contains `reportTransaction`, report name, dynpro, original language, and description
- **THEN** an explicitly caveated active-head metadata snapshot is materialized with only those evidenced fields

#### Scenario: Malformed or incomplete transaction evidence

- **WHEN** typed active-head evidence is malformed or lacks the required program/report name or four-digit dynpro evidence
- **THEN** materialization fails closed and no transaction artifact is emitted
