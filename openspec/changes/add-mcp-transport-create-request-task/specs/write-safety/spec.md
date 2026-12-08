## ADDED Requirements

### Requirement: Composite creation binds both canonical mutation identities

The write-safety inventory SHALL bind `sap_transport` action
`create_request_with_task` to both existing canonical entries
`sap.transport.request.create` and `sap.transport.task.create`, without a
duplicate composite identity. Canonical CLI `cts tr create` SHALL also bind to
both entries because ADK sends the initial nested task owner. Fine-grained MCP
`cts_create_transport` SHALL NOT gain a task-creation binding in this slice.

#### Scenario: Exact facade dual binding

- **WHEN** inventory lookup resolves MCP operation `sap_transport` action
  `create_request_with_task`
- **THEN** the matched entry ids include exactly both
  `sap.transport.request.create` and `sap.transport.task.create` and no
  facade-specific duplicate identity

#### Scenario: Canonical CLI dual binding

- **WHEN** inventory lookup resolves CLI operation `cts tr create`
- **THEN** the matched entry ids include both `sap.transport.request.create`
  and `sap.transport.task.create` because the implementation sends the initial
  nested task owner through ADK

#### Scenario: Fine-grained MCP boundary remains truthful

- **WHEN** inventory lookup resolves MCP `cts_create_transport`
- **THEN** no binding to `sap.transport.task.create` is introduced unless its
  implementation has separately been proven to create a task

### Requirement: Default read-only posture denies composite creation before resolution

`sap_transport/create_request_with_task` SHALL be denied by the default
read-only write-safety posture before client resolution, handler execution, or
SAP I/O. Explicit write opt-in SHALL admit it only according to central
evaluator semantics, including transport-mutation enablement and configured
scope restrictions.

#### Scenario: Default posture denies before client resolution

- **GIVEN** the default MCP write-safety posture that permits reads but not
  writes
- **WHEN** a valid-shaped `create_request_with_task` invocation is evaluated
- **THEN** the decision is deny with the existing read-only/write-gate reason
  and no client resolution occurs

#### Scenario: Explicit opt-in admits intended composite creation

- **GIVEN** read-only mode disabled, general writes enabled, and transport
  mutation enabled without conflicting scope restrictions
- **WHEN** a valid-shaped `create_request_with_task` invocation is evaluated
- **THEN** the central evaluator admits the inventory-bound mutation

#### Scenario: Transport mutation gate remains separate

- **GIVEN** general writes enabled but transport mutation not enabled
- **WHEN** a valid-shaped `create_request_with_task` invocation is evaluated
- **THEN** the decision is denied by the transport-mutation gate

### Requirement: Server-generated transport evidence is not fabricated

Write-safety invocation construction for `create_request_with_task` SHALL NOT
fabricate transport, object, or package evidence. The transport number is
server-generated and does not exist before dispatch; therefore pre-dispatch
invocation evidence SHALL omit `transportRequest`, `objectType`, `objectName`,
and `packageName` unless a future separately specified input truthfully
supplies them.

#### Scenario: No transport evidence before dispatch

- **WHEN** write-safety invocation construction evaluates
  `create_request_with_task`
- **THEN** `transportRequest` remains absent because no server-generated
  transport number is knowable before dispatch

#### Scenario: No object or package evidence is fabricated

- **WHEN** write-safety invocation construction evaluates
  `create_request_with_task`
- **THEN** objectType, objectName, and packageName remain absent

### Requirement: Positive transport scope restrictions fail closed

When positive transport scope restrictions require transport context, composite
creation SHALL fail closed because required transport context is missing. It
SHALL NOT bypass the restriction by pretending the server-generated transport
is known before dispatch.

#### Scenario: Positive transport allowlist cannot admit creation

- **GIVEN** write and transport-mutation opt-ins plus a positive transport
  allowlist
- **WHEN** `create_request_with_task` is evaluated without caller-supplied
  transport evidence
- **THEN** positive transport scope evaluation denies the invocation for
  missing required transport context rather than allowing it with fabricated
  evidence

#### Scenario: Create-task still carries exact evidence

- **WHEN** `create_task` is evaluated with caller-supplied transport
- **THEN** exact transport evidence continues to be preserved and positive or
  negative transport scopes apply to that value

### Requirement: Projection-only transport mutations remain unknown or denied

Projection-only mutating facade actions such as `release` SHALL NOT become
implemented or inventory-bound by this change. Existing unknown-operation or
validation behavior SHALL continue to deny them before execution.

#### Scenario: Release remains unknown and denied

- **WHEN** `sap_transport` action `release` is evaluated under unknown-operation
  deny policy
- **THEN** no exact write-safety inventory binding exists for that facade
  action and the invocation remains unknown/denied

#### Scenario: Existing action classification regression remains exact

- **WHEN** `inspect_current`, `list`, `inspect`, `objects`, `metadata`, or
  `create_task` is evaluated
- **THEN** each continues to use its exact inventory binding and operation
  classification without being reclassified by composite creation
