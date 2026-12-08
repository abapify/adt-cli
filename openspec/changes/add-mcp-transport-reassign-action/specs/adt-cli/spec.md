## ADDED Requirements

### Requirement: Canonical CLI reassign remains the shared reassign surface

`adt cts tr reassign` SHALL remain the canonical CLI reassignment surface and
SHALL delegate transport-reassignment business logic to the shared
`CtsTransportLifecycleService.reassign` implementation. This slice SHALL NOT
copy lifecycle behavior into the CLI or change the CLI JSON result shape.

#### Scenario: Shared service behavior is preserved

- **WHEN** canonical CLI reassign runs against reset mock fixture state for a
  modifiable transport
- **THEN** its JSON payload is exactly the shared `ReassignTransportResult`
  shape produced by the service

#### Scenario: Facade parity uses the canonical command

- **WHEN** CLI↔MCP parity coverage exercises reassignment for a modifiable
  transport
- **THEN** it uses canonical `adt cts tr reassign <transport> <new-owner>
--json` and compares the exact facade `sap_transport/reassign` payload after
  resetting mock state

### Requirement: CLI reassign parity evidence is fixture-scoped

CLI↔MCP reassign parity evidence SHALL be limited to resettable mock fixtures
and static registration behavior. It SHALL NOT be represented as validation
against a live SAP or BTP system.

#### Scenario: Mock evidence boundary is explicit

- **WHEN** reassign parity or documentation evidence is reported
- **THEN** it is identified as mock/fixture/static-registration evidence rather
  than live SAP or BTP validation
