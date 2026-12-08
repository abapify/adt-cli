## ADDED Requirements

### Requirement: Canonical CLI release remains the shared release surface

`adt cts tr release` SHALL remain the canonical CLI release surface and SHALL
delegate transport-release business logic to the shared
`CtsTransportLifecycleService.release` implementation. This slice SHALL NOT
copy lifecycle behavior into the CLI or change the CLI JSON result shape.

#### Scenario: Shared service behavior is preserved

- **WHEN** canonical CLI release runs against reset mock fixture state for a
  modifiable transport
- **THEN** its JSON payload is the shared `ReleaseTransportResult` shape with
  exactly `status`, `transport`, `releaseAll`, and `result`

#### Scenario: Facade parity uses the canonical command

- **WHEN** CLI↔MCP parity coverage exercises release for a modifiable
  transport
- **THEN** it uses canonical `adt cts tr release` in JSON mode and compares
  the exact facade `sap_transport/release` payload after resetting mock state

#### Scenario: Already-released CLI compatibility output remains distinct

- **WHEN** canonical CLI release is invoked for a transport that is already
  released
- **THEN** the existing CLI compatibility payload contains only `transport`
  and `status`, while the facade and shared service retain the full
  `ReleaseTransportResult` shape

### Requirement: CLI release parity evidence is fixture-scoped

CLI↔MCP release parity evidence SHALL be limited to resettable mock fixtures
and static registration behavior. It SHALL NOT be represented as validation
against a live SAP or BTP system.

#### Scenario: Mock evidence boundary is explicit

- **WHEN** release parity or documentation evidence is reported
- **THEN** it is identified as mock/fixture/static-registration evidence rather
  than live SAP or BTP validation
