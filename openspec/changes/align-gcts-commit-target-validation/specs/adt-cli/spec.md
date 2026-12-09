# adt-cli Specification Delta

## ADDED Requirements

### Requirement: gCTS CLI Commit Invalid Target Input Fails Closed

`adt gcts commit` SHALL reject input when both `--corrnr` and `--devc` are supplied. Presence SHALL mean the parsed argument property is supplied with a defined value, including an explicitly empty string. Rejection SHALL occur before `getGctsClient(ctx)`, client creation, network access, SAP I/O, or any gCTS commit contract invocation. A supplied `--corrnr` or `--devc` SHALL also be rejected when its value is an explicitly empty string.

#### Scenario: Non-empty conflicting flags are rejected before client creation

- **WHEN** `adt gcts commit` receives both non-empty `--corrnr` and non-empty `--devc`
- **THEN** it rejects with CLI-facing mutually-exclusive flag wording
- **AND** zero client creations occur
- **AND** no commit contract call occurs

#### Scenario: Explicitly empty conflicting flags are rejected before client creation

- **WHEN** `adt gcts commit` receives both flags and at least one supplied value is an empty string
- **THEN** it rejects the input before client creation
- **AND** zero client creations occur
- **AND** no network or SAP I/O occurs

#### Scenario: Explicitly empty single flags are rejected before client creation

- **WHEN** exactly one of `--corrnr` or `--devc` is supplied as an empty string and the other is absent
- **THEN** it rejects the input as an empty target selector before client creation
- **AND** zero client creations occur
- **AND** no network or SAP I/O occurs

### Requirement: gCTS CLI Commit Valid Input Semantics Are Preserved

For input that does not supply both selectors and does not supply an explicitly empty selector, CLI commit execution SHALL preserve exact pre-existing target selection, metadata, output, default-message, and request-body behavior. No valid-input semantic SHALL be tightened or reordered by the invalid-input validation.

#### Scenario: Transport-only CLI input remains unchanged

- **WHEN** `adt gcts commit` receives a non-empty `--corrnr` without `--devc`
- **THEN** the commit request body contains exactly that transport as a `TRANSPORT` object
- **AND** the default message remains `Transport <corrnr>`

#### Scenario: Package-only CLI input remains unchanged

- **WHEN** `adt gcts commit` receives a non-empty `--devc` without `--corrnr`
- **THEN** the commit request body contains the uppercase package as a `FULL_PACKAGE` object
- **AND** the default message remains `Export package <uppercase package>`

#### Scenario: Repository fallback CLI input remains unchanged

- **WHEN** `adt gcts commit` receives neither selector
- **THEN** the commit request body contains uppercase `<rid>` as a `FULL_PACKAGE` object
- **AND** the default message remains `Export package <uppercase rid>`

### Requirement: gCTS CLI Validation Evidence Boundary

CLI validation evidence SHALL use unit tests with in-memory fake clients or mock-backed parity tests only. No live SAP validation SHALL be claimed.

#### Scenario: CLI regression evidence proves no client or network path starts

- **WHEN** conflicting or empty-target CLI regression evidence is inspected
- **THEN** it proves rejection before client creation
- **AND** it proves no gCTS commit contract invocation occurs
