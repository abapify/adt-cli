## ADDED Requirements

### Requirement: Canonical CLI creation uses the shared composite service

`adt cts tr create` SHALL remain the canonical CLI composite creation surface
and SHALL delegate business logic to the shared `@abapify/adt-services`
transport composite service. The command SHALL remain a thin CLI adapter for
argument parsing, interactive prompts, output rendering, and process error
handling.

#### Scenario: JSON behavior preserved

- **WHEN** `adt cts tr create` runs with `--json` against reset mock fixture
  state
- **THEN** its JSON payload has exactly the pre-existing top-level shape
  `transport`, `description`, `type`, `target`, `owner`, `status`, and `tasks`
  with task entries containing `number` and `owner`

#### Scenario: Interactive behavior preserved

- **WHEN** the command runs interactively
- **THEN** the existing prompts and non-JSON human-readable stream behavior are
  preserved, with business creation delegated to the shared service

### Requirement: Optional explicit owner supports deterministic parity

The CLI SHALL accept an optional explicit `--owner` value and pass it to the
shared service. When omitted, owner behavior SHALL remain the pre-existing
current-user resolution performed by ADK. The CLI SHALL NOT make owner
mandatory.

#### Scenario: Explicit owner passed through

- **WHEN** canonical CLI input supplies `--owner JOHN.DOE`
- **THEN** the shared service receives explicit owner `JOHN.DOE` and verifies
  the created initial task owner

#### Scenario: Owner omitted

- **WHEN** CLI input omits `--owner`
- **THEN** current-user behavior is preserved rather than replaced by a
  wildcard or fabricated default

### Requirement: Fine-grained MCP create boundary remains explicit

This change SHALL NOT silently rewrite the separate fine-grained MCP
`cts_create_transport` implementation into the ADK composite. Its current
non-composite implementation boundary SHALL remain explicit in documentation
and inventory evidence unless a separately specified change proves and updates
its behavior.

#### Scenario: Fine-grained implementation not rebound

- **WHEN** write-safety inventory is inspected after this slice
- **THEN** `cts_create_transport` is not bound to `sap.transport.task.create`
  unless its implementation has separately been proven to create an initial
  task
