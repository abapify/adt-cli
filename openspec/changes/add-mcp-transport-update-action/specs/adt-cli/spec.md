## ADDED Requirements

### Requirement: Canonical CLI update remains a thin shared-service surface

`adt cts tr set` SHALL remain the canonical CLI transport-update surface and
SHALL delegate transport-update business logic to the shared
`CtsTransportLifecycleService.update` implementation. The CLI SHALL be
responsible only for argument parsing, JSON file loading, progress, and output
and SHALL NOT copy lock orchestration, normalization, validation, XML
construction, or ADK mutation logic.

#### Scenario: Shared service behavior is used

- **WHEN** canonical CLI update runs against reset mock fixture state for a
  modifiable transport
- **THEN** its JSON payload is exactly the shared `UpdateTransportResult`
  shape produced by the service

#### Scenario: CLI parsing compatibility is preserved

- **WHEN** CLI update uses `--description`, `--target`, `--project`, or
  `--from-json`
- **THEN** those inputs are passed to the shared update implementation and the
  existing JSON `desc` alias remains accepted as description input

#### Scenario: Owner updates are not added

- **WHEN** CLI update input is defined
- **THEN** no owner-update option or behavior is introduced by this slice

### Requirement: CLI JSON output intentionally matches shared parity shape

Canonical CLI JSON output for update SHALL use the exact canonical shape
`{status:'updated', transport, ...supplied update fields}` for equivalent
input. This intentionally expands the previous sparse CLI JSON output for
cross-surface parity. Optional `description`, `target`, and `project` SHALL
appear only when supplied.

#### Scenario: Description-only output is exact

- **WHEN** CLI update supplies only a valid description and `--json`
- **THEN** output contains status `updated`, the normalized transport, and
  `description`, with no `target` or `project` keys

#### Scenario: Supplied fields are echoed exactly

- **WHEN** CLI update supplies description, target, or project through flags
  or supported JSON input
- **THEN** the output contains exactly those supplied optional fields in
  addition to status and transport

### Requirement: CLI update preserves persistent lock recovery behavior

Canonical CLI `adt cts tr set` SHALL configure the shared lifecycle service
with the CLI file-backed lock store so a lock handle registered by a
successful LOCK remains available to `adt locks cleanup` when process exit or
UNLOCK failure prevents normal deregistration. MCP and programmatic service
use SHALL remain free to use their own lock-store policy.

#### Scenario: CLI update wires file-backed lock persistence

- **WHEN** canonical CLI update constructs its shared lifecycle service
- **THEN** it supplies the CLI file-backed lock store while keeping the shared
  service responsible for lock orchestration and mutation behavior

### Requirement: CLI facade parity evidence is fixture-scoped

CLI↔MCP update parity SHALL compare canonical `adt cts tr set <transport>
--description <text> --json` with facade `sap_transport/update` against
equivalent reset mock fixture state. Evidence SHALL NOT be represented as
validation against a live SAP or BTP system.

#### Scenario: Facade parity uses the canonical command

- **WHEN** CLI↔MCP parity coverage exercises update for a modifiable transport
- **THEN** it uses canonical `adt cts tr set` and compares the exact facade
  `sap_transport/update` payload after resetting mock state

#### Scenario: Mock evidence boundary is explicit

- **WHEN** update parity or documentation evidence is reported
- **THEN** it is identified as mock/fixture/static-registration evidence rather
  than live SAP or BTP validation
