## ADDED Requirements

### Requirement: Composite creation is the second mutating transport facade action

The server SHALL implement exactly one additional mutating `sap_transport`
action named `create_request_with_task`. The public implemented action enum
SHALL be exactly `inspect_current`, `list`, `inspect`, `objects`, `metadata`,
`create_task`, `create_request_with_task` in that order. `update`, `release`,
delete, reassign, and every other transport mutation SHALL remain
projection-only and SHALL NOT be implemented or advertised as implemented
facade actions.

#### Scenario: Exact public action enum

- **WHEN** a caller inspects the implemented `sap_transport` input schema
  through tools/list on the unfiltered facade surface
- **THEN** the action enum is exactly `inspect_current`, `list`, `inspect`,
  `objects`, `metadata`, `create_task`, and `create_request_with_task` in that
  order

#### Scenario: Other mutations remain absent

- **WHEN** a caller supplies `update`, `release`, a delete action, a reassign
  action, or another transport mutation action
- **THEN** the implemented facade does not accept or dispatch that action

#### Scenario: Existing actions remain unchanged

- **WHEN** regression tests invoke `inspect_current`, `list`, `inspect`,
  `objects`, `metadata`, or `create_task`
- **THEN** their behavior, output shapes, validation boundaries, and operation
  classification remain unchanged

### Requirement: Facade delegates to the shared composite service

`create_request_with_task` SHALL be a thin MCP adapter over the shared
`@abapify/adt-services` composite service. It SHALL NOT copy ADK creation,
verification, normalization, or XML/schema logic. On success it SHALL return
exactly the canonical CLI JSON payload shape with top-level `transport`,
`description`, `type`, `target`, `owner`, `status`, and `tasks`; task entries
SHALL contain `number` and `owner`; it SHALL NOT add facade-specific fields.

#### Scenario: Successful facade dispatch

- **WHEN** a valid `create_request_with_task` invocation is admitted by
  destination and write-safety enforcement
- **THEN** the wrapper resolves the normal MCP client, delegates to the shared
  service, verifies the initial task through service behavior, and returns the
  exact CLI-compatible payload

#### Scenario: CLI and MCP parity

- **WHEN** canonical explicit-owner input `adt cts tr create -d <description>
--owner <owner> --no-interactive --json` and
  `sap_transport/create_request_with_task` execute against equivalent reset
  mock fixture state
- **THEN** their JSON payloads are the same

#### Scenario: No live SAP validation claim

- **WHEN** implementation, benchmark, or user documentation describes this
  coverage
- **THEN** it states or preserves the boundary that tests use mocks/fixtures
  and are not live SAP/BTP validation

### Requirement: Composite input validation precedes client resolution

`create_request_with_task` SHALL require `description`; optional `type` SHALL
be limited to `K|W`; optional `target`, `project`, and `owner` MAY be supplied.
Validation SHALL run before MCP client resolution or SAP I/O, SHALL reject the
malformed values enumerated in scenarios, SHALL accept dotted owners through
the shared predicate, and SHALL NOT over-validate description XML text beyond
blank/whitespace safety.

#### Scenario: Missing or malformed description fails before resolution

- **WHEN** description is omitted, empty, blank, or whitespace-padded
- **THEN** validation rejects the call before `resolveClient` or SAP I/O

#### Scenario: Invalid type target or project fails before resolution

- **WHEN** type is not `K` or `W`, or target/project is blank
- **THEN** validation rejects the call before `resolveClient` or SAP I/O

#### Scenario: Malformed owner fails before resolution

- **WHEN** owner is `*`, whitespace-padded, contains a comma, contains
  path/query/fragment syntax or percent encoding, has leading/trailing or
  consecutive dots, or is overlong
- **THEN** validation rejects the call before `resolveClient` or SAP I/O

#### Scenario: Dotted owner remains valid

- **WHEN** owner is a dotted SAP user name such as `JOHN.DOE` satisfying the
  shared owner predicate
- **THEN** validation accepts the owner before normal client resolution

### Requirement: Server-generated transport and irrelevant fields are rejected

`transport` is server-generated for `create_request_with_task` and SHALL be
rejected as input. Read/list/inspect filters, create-task fields belonging to
another action, raw `objectUri`/`objectUris`/`transportUri` fields,
update/release/delete/reassign-shaped fields, and every other irrelevant or
unknown field SHALL be rejected before execution through the existing strict
schema/action validation architecture.

#### Scenario: Server-generated transport input rejected

- **WHEN** `create_request_with_task` receives `transport`
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Other-action fields rejected

- **WHEN** `create_request_with_task` receives `maxResults`, `objFunc`,
  `pgmid`, `alsoTransports`, `status`, `trfunction`, `transportNumber`,
  `newOwner`, `releaseAll`, or `recursive`
- **THEN** validation rejects the call before execution

#### Scenario: Raw URI escape hatches rejected

- **WHEN** `create_request_with_task` receives `objectUri`, `objectUris`, or
  `transportUri`
- **THEN** validation rejects the call before execution

#### Scenario: Unknown payload fields rejected

- **WHEN** `create_request_with_task` receives a field that is neither an
  allowed connection/session field nor `description`, `type`, `target`,
  `project`, or `owner`
- **THEN** strict schema or action validation rejects the call before execution

### Requirement: Owner omission means current SAP user

When `owner` is omitted, `create_request_with_task` SHALL preserve the shared
service/ADK current-user behavior. It SHALL NOT use wildcard matching or
fabricate a facade-level owner. Mock-based tests SHALL cover this behavior only
to the extent the typed current-user fixture supports it and SHALL document
that boundary.

#### Scenario: Owner omitted in mock parity boundary

- **WHEN** owner is omitted against the typed mock whose current user metadata
  is available
- **THEN** ADK current-user resolution supplies the nested initial task owner
  and the result reflects that mock fixture behavior

### Requirement: Write operation classification and destination projection

`create_request_with_task` SHALL be classified as `write` in the server-owned
operation-class catalogue. The action SHALL pass through normal registration,
destination-admission, write-safety, audit, and enforcement wrappers without a
special bypass. Authority-filtered destination projections MAY omit write
actions for read-only authority while the implemented unfiltered facade enum
remains exact.

#### Scenario: Read authority cannot dispatch composite creation

- **GIVEN** trusted destination access containing only the `read` class
- **WHEN** a caller invokes `sap_transport` action `create_request_with_task`
- **THEN** destination admission denies dispatch before handler execution

#### Scenario: Mixed read/write catalogue remains explicit

- **WHEN** operation-class lookup evaluates `sap_transport` actions
- **THEN** inspection/read actions remain `read`, `create_task` is `write`,
  `create_request_with_task` is `write`, and unknown actions fail closed as
  `write`

### Requirement: Default MCP surface remains unchanged

The default `full` MCP surface SHALL NOT gain `sap_transport` or any additional
facade tool. `sap_transport` remains available only through explicit `facade`
or `both` tool-surface configuration.

#### Scenario: Default surface does not advertise facade

- **WHEN** no opt-in facade surface is configured
- **THEN** `sap_transport` remains absent from the advertised default surface
