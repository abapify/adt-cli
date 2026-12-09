## ADDED Requirements

### Requirement: Canonical CLI delete remains a thin shared-service surface

`adt cts tr delete` SHALL remain the canonical CLI transport-delete surface
and SHALL delegate the mutation to shared `CtsTransportLifecycleService.delete`.
The CLI SHALL be responsible only for argument parsing, pre-delete detail
lookup, warning display, interactive confirmation or `-y/--yes`, progress, and
output. It SHALL NOT copy normalization, endpoint construction, or transport
mutation logic.

#### Scenario: Shared service behavior is used

- **WHEN** canonical CLI delete runs against reset mock fixture state for an
  existing transport with confirmation bypassed by `-y`
- **THEN** the mutation is performed through the shared lifecycle service
  rather than a CLI-local transport delete implementation

#### Scenario: Detail lookup and warning remain CLI-owned

- **WHEN** canonical CLI delete runs
- **THEN** it performs the existing pre-delete detail lookup and displays the
  existing irreversible-action warning before mutation

#### Scenario: Confirmation behavior is preserved

- **WHEN** canonical CLI delete runs without `-y/--yes` in an interactive
  context
- **THEN** it requires the user to type the transport number using the existing
  case-insensitive exact confirmation semantics before mutation

#### Scenario: Not-found and failure behavior is preserved

- **WHEN** the pre-delete detail lookup cannot find or access the transport or
  the shared mutation fails
- **THEN** the command preserves the existing error message and non-zero exit
  behavior

### Requirement: CLI JSON output intentionally remains compatibility shape

Canonical CLI JSON output for delete SHALL remain
`{deleted: transport, success: true}`. This compatibility decision is explicit
because changing the existing public CLI JSON shape would be breaking. Shared
service, fine-grained MCP, and facade delete SHALL use
`{status:'deleted', transport}`; the CLI adapter MAY render its compatibility
shape after the shared mutation succeeds.

#### Scenario: CLI JSON remains compatible

- **WHEN** canonical CLI delete succeeds with `--json`
- **THEN** output is exactly the compatibility object containing `deleted` and
  `success`, not the MCP shared result shape

#### Scenario: CLI mutation still uses shared behavior

- **WHEN** canonical CLI delete emits the compatibility JSON shape
- **THEN** the underlying mutation has already been performed by the shared
  lifecycle service

### Requirement: CLI facade parity evidence is fixture-scoped

CLI↔MCP delete parity SHALL exercise canonical `adt cts tr delete DEVK900001
-y` and facade `sap_transport/delete` against equivalent reset mock fixture
state. Evidence SHALL NOT be represented as validation against a live SAP or
BTP system.

#### Scenario: Facade parity uses the canonical command

- **WHEN** CLI↔MCP parity coverage exercises delete for a fixture transport
- **THEN** it uses canonical `adt cts tr delete DEVK900001 -y` and verifies
  the facade delete mutation and fixture evidence after resetting mock state

#### Scenario: Mock evidence boundary is explicit

- **WHEN** delete parity or documentation evidence is reported
- **THEN** it is identified as mock/fixture/static-registration evidence rather
  than live SAP or BTP validation
