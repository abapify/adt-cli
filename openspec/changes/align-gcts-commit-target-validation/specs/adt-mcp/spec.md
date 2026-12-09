# adt-mcp Specification Delta

## ADDED Requirements

### Requirement: gCTS Commit Conflicting Target Input Fails Closed

The shared `executeGctsCommit` operation SHALL reject input when both `corrnr` and `devc` are supplied. Presence SHALL mean the property is supplied with a defined value, including an explicitly empty string. Rejection SHALL occur before client resolution, network access, or SAP I/O, and neither selector SHALL be silently discarded.

#### Scenario: Non-empty conflicting selectors are rejected before client resolution

- **WHEN** `executeGctsCommit` receives both non-empty `corrnr` and non-empty `devc`
- **THEN** it returns the exact operation error for mutually exclusive selectors
- **AND** zero client resolutions occur
- **AND** no gCTS commit contract call occurs

#### Scenario: Explicitly empty conflicting selectors are rejected before client resolution

- **WHEN** `executeGctsCommit` receives both `corrnr` and `devc` and at least one supplied value is an empty string
- **THEN** it rejects the input as mutually exclusive before client resolution
- **AND** zero client resolutions occur

#### Scenario: Strict facade validation remains an earlier compatible layer

- **WHEN** `sap_admin` receives conflicting `corrnr` and `devc` input for `gcts_commit`
- **THEN** the facade may reject through its existing strict action validation before shared-operation execution
- **AND** the facade validation behavior is not weakened

### Requirement: gCTS Commit Valid Input Semantics Are Preserved

For input that does not supply both selectors, shared MCP commit execution SHALL preserve exact pre-existing target selection, metadata, default-message, and request-body behavior. No valid-input semantic SHALL be tightened or reordered by the conflicting-input validation.

#### Scenario: Transport-only input remains unchanged

- **WHEN** `executeGctsCommit` receives a truthy `corrnr` without `devc`
- **THEN** the commit body contains exactly that transport as a `TRANSPORT` object
- **AND** the default message remains `Transport <corrnr>`

#### Scenario: Package-only input remains unchanged

- **WHEN** `executeGctsCommit` receives a truthy `devc` without `corrnr`
- **THEN** the commit body contains the uppercase package as a `FULL_PACKAGE` object
- **AND** the default message remains `Export package <uppercase package>`

#### Scenario: Repository fallback input remains unchanged

- **WHEN** `executeGctsCommit` receives neither `corrnr` nor `devc`
- **THEN** the commit body contains uppercase `rid` as a `FULL_PACKAGE` object
- **AND** the default message remains `Export package <uppercase rid>`

#### Scenario: Single empty selector compatibility is not tightened

- **WHEN** exactly one of `corrnr` or `devc` is supplied as an empty string and the other is absent
- **THEN** target selection keeps the pre-existing MCP behavior (empty `corrnr` is falsy, while a defined empty `devc` remains the selected package value)
- **AND** the input is not rejected merely because that single value is empty

### Requirement: gCTS Commit Validation Evidence Boundary

gCTS commit validation evidence SHALL be direct unit, fixture, in-memory, or mock-backed parity evidence only. No live SAP validation SHALL be claimed.

#### Scenario: Regression evidence identifies pre-client ordering

- **WHEN** conflicting-input regression evidence is inspected
- **THEN** it proves rejection before client resolution for the shared operation
- **AND** valid-input regression evidence continues to prove transport-only, package-only, and fallback behavior
