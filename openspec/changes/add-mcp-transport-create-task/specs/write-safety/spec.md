## ADDED Requirements

### Requirement: Create-task facade shares the canonical task mutation identity

The write-safety inventory SHALL bind `sap_transport` action `create_task` to
the existing canonical entry `sap.transport.task.create`. It SHALL NOT create a
duplicate inventory identity for the facade action. The facade binding,
fine-grained MCP `cts_create_task` binding, CLI `cts tr task create` binding,
and SDK `CtsTransportLifecycleService.createTask` binding SHALL refer to the
same inventory entry.

#### Scenario: Exact facade binding

- **WHEN** inventory lookup resolves MCP operation `sap_transport` action
  `create_task`
- **THEN** the matched entry id is exactly `sap.transport.task.create`

#### Scenario: Shared surface binding

- **WHEN** inventory lookup resolves MCP `cts_create_task` or CLI `cts tr task
create`
- **THEN** those bindings resolve to the same `sap.transport.task.create`
  inventory entry as facade `create_task`

#### Scenario: No duplicate identity

- **WHEN** the inventory is inspected
- **THEN** no separate transport task creation entry exists solely for
  `sap_transport/create_task`

### Requirement: Default read-only posture denies create-task before resolution

`sap_transport/create_task` SHALL be denied by the default read-only write-
safety posture before client resolution, handler execution, or SAP I/O.
Explicit write opt-in SHALL admit it only according to existing central
evaluator semantics, including transport-mutation enablement and configured
scope restrictions.

#### Scenario: Default posture denies before client resolution

- **GIVEN** the default MCP write-safety posture that permits reads but not
  writes
- **WHEN** a valid-shaped `sap_transport/create_task` invocation is evaluated
- **THEN** the decision is deny with the existing read-only/write-gate reason
  and no client resolution occurs

#### Scenario: Explicit opt-in admits intended task creation

- **GIVEN** read-only mode disabled, general writes enabled, and transport
  mutation enabled without conflicting scope restrictions
- **WHEN** a valid-shaped `sap_transport/create_task` invocation is evaluated
- **THEN** the central evaluator admits the exact inventory-bound mutation

#### Scenario: Transport mutation gate remains separate

- **GIVEN** general writes enabled but transport mutation not enabled
- **WHEN** a valid-shaped `sap_transport/create_task` invocation is evaluated
- **THEN** the decision is denied by the transport-mutation gate

### Requirement: Exact transport is preserved as policy evidence

Write-safety invocation construction for `sap_transport/create_task` SHALL
preserve the caller-supplied exact `transport` string as pre-dispatch policy
evidence. It SHALL NOT trim, normalize, fabricate, or replace that evidence and
SHALL NOT fabricate object or package evidence. This differs truthfully from
`inspect_current`, which consumes no caller-supplied transport before
execution.

#### Scenario: Exact transport evidence is active pre-dispatch

- **WHEN** write-safety invocation construction evaluates `create_task` with
  transport `DEVK900001`
- **THEN** the invocation contains operation `sap_transport`, action
  `create_task`, and transportRequest exactly `DEVK900001`

#### Scenario: No object or package evidence is fabricated

- **WHEN** write-safety invocation construction evaluates `create_task`
- **THEN** objectType, objectName, and packageName remain absent unless a future
  separately specified input truly supplies them

#### Scenario: Transport scopes apply to the exact evidence

- **GIVEN** write and transport-mutation opt-ins plus a transport allowlist
  that does not include the caller-supplied transport
- **WHEN** `create_task` is evaluated
- **THEN** positive transport scope evaluation denies the invocation

### Requirement: Projection-only transport mutations remain unknown or denied

Projection-only mutating facade actions such as `release` SHALL NOT become
implemented or inventory-bound by this change. Existing unknown-operation or
validation behavior SHALL continue to deny them before execution.

#### Scenario: Release remains unknown and denied

- **WHEN** `sap_transport` action `release` is evaluated under unknown-operation
  deny policy
- **THEN** no exact write-safety inventory binding exists for that facade
  action and the invocation remains unknown/denied

#### Scenario: Read facade regression remains exact

- **WHEN** `inspect_current`, `list`, `inspect`, `objects`, or `metadata` is
  evaluated
- **THEN** each continues to use its exact read inventory binding and is not
  reclassified as a transport mutation
