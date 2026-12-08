## ADDED Requirements

### Requirement: Create-task is the first mutating transport facade action

The server SHALL implement exactly one additional mutating `sap_transport`
action named `create_task`. The public implemented action enum SHALL be exactly
`inspect_current`, `list`, `inspect`, `objects`, `metadata`, `create_task` in
that order. Composite `create_request_with_task`, `update`, `release`, delete,
reassign, and every other transport mutation SHALL remain projection-only and
SHALL NOT be implemented or advertised as implemented facade actions.

#### Scenario: Exact public action enum

- **WHEN** a caller inspects the implemented `sap_transport` input schema
  through tools/list on the unfiltered facade surface
- **THEN** the action enum is exactly `inspect_current`, `list`, `inspect`,
  `objects`, `metadata`, and `create_task` in that order

#### Scenario: Projection-only mutations remain absent

- **WHEN** a caller supplies `create_request_with_task`, `update`, `release`,
  a delete action, a reassign action, or another transport mutation action
- **THEN** the implemented facade does not accept or dispatch that action

#### Scenario: Existing read actions remain unchanged

- **WHEN** regression tests invoke `inspect_current`, `list`, `inspect`,
  `objects`, or `metadata`
- **THEN** their behavior, output shapes, and read operation classification
  remain unchanged

### Requirement: Create-task delegates exactly to the shared lifecycle service

`sap_transport/create_task` SHALL be a thin MCP operation wrapper over
`CtsTransportLifecycleService.createTask`. The facade SHALL NOT copy task
creation, verification, normalization, or ADK logic. On success it SHALL return
exactly the service result shape with top-level `status`, `transport`, `task`,
and `owner` fields and no additional facade-specific payload fields.

#### Scenario: Successful facade dispatch

- **WHEN** a valid `sap_transport/create_task` invocation is admitted by
  destination and write-safety enforcement
- **THEN** the wrapper resolves the normal MCP client, delegates to the shared
  lifecycle service, and returns exactly the service result shape

#### Scenario: CLI and MCP parity

- **WHEN** canonical input `adt cts tr task create <transport> <owner> --json`
  and `sap_transport/create_task` execute against equivalent reset mock fixture
  state
- **THEN** their JSON payloads are the same

#### Scenario: No live SAP validation claim

- **WHEN** implementation or benchmark documentation describes this coverage
- **THEN** it states or preserves the boundary that tests use mocks/fixtures
  and are not live SAP/BTP validation

### Requirement: Create-task validation precedes client resolution

`create_task` SHALL require a path-safe `transport` and a required SAP `owner`.
Validation SHALL run before MCP client resolution or SAP I/O. Transport
validation SHALL follow the existing path-safe transport validation style.

#### Scenario: Missing or malformed transport fails before client resolution

- **WHEN** `create_task` omits transport or supplies a blank, whitespace-padded,
  path-significant, percent-encoded, query, fragment, or otherwise unsafe
  transport value
- **THEN** validation rejects the call before `resolveClient` or SAP I/O

#### Scenario: Missing or malformed owner fails before client resolution

- **WHEN** `create_task` omits owner or supplies `*`, whitespace, a comma,
  path/query/fragment syntax, percent encoding, leading/trailing/consecutive
  dots, or an overlong value
- **THEN** validation rejects the call before `resolveClient` or SAP I/O

#### Scenario: Dotted owner remains valid

- **WHEN** `create_task` supplies a dotted SAP user name such as `JOHN.DOE`
  that otherwise satisfies the shared owner-token predicate
- **THEN** validation accepts the owner before normal client resolution

### Requirement: Create-task owner validation reuses the shared predicate

Owner validation SHALL reuse the shared owner-token predicate introduced for
`inspect_current` rather than duplicating rules. Dotted SAP user names such as
`JOHN.DOE` SHALL remain valid. Wildcard `*`, whitespace, commas,
path/query/fragment syntax, percent-encoding, leading/trailing/consecutive
dots, blank values, and overlong values SHALL be rejected.

#### Scenario: Owner predicate boundary applies

- **WHEN** `create_task` supplies wildcard, malformed, blank, or overlong owner
  input, or a syntactically valid dotted owner
- **THEN** the shared owner predicate rejects the malformed values and accepts
  the valid dotted value before client resolution

### Requirement: Create-task payload has no irrelevant or raw escape fields

For `create_task`, `transport` and `owner` SHALL be the only action-specific
payload fields besides connection/session fields. Object-list filters,
list/search filters, inspect-current filters, transport create/update-shaped
fields, raw `objectUri`/`objectUris`/`transportUri` fields, and every other
non-create_task payload field SHALL be rejected before execution.

#### Scenario: Read-action fields are rejected

- **WHEN** `create_task` receives `maxResults`, `objFunc`, `pgmid`, `type`,
  `alsoTransports`, `status`, or `trfunction`
- **THEN** validation rejects the call before execution

#### Scenario: Transport management fields are rejected

- **WHEN** `create_task` receives transport create/update-shaped fields such as
  `description`, `type` as transport type, `target`, `project`, `newOwner`,
  `releaseAll`, or `recursive`
- **THEN** validation rejects the call before execution

#### Scenario: Raw URI escape hatches are rejected

- **WHEN** `create_task` receives `objectUri`, `objectUris`, or `transportUri`
- **THEN** validation rejects the call before execution

#### Scenario: Unknown non-create_task payload fields are rejected

- **WHEN** `create_task` receives a payload field that is neither an allowed
  connection/session field nor `transport` or `owner`
- **THEN** validation rejects the call before execution

### Requirement: Create-task uses write operation classification

`create_task` SHALL be classified as `write` in the server-owned operation-class
catalogue. The action SHALL pass through normal registration,
destination-admission, write-safety, audit, and enforcement wrappers without a
special bypass. Authority-filtered destination projections MAY omit the write
action for read-only authority while the implemented unfiltered facade enum
remains exact.

#### Scenario: Read authority cannot dispatch create-task

- **GIVEN** trusted destination access containing only the `read` class
- **WHEN** a caller invokes `sap_transport` action `create_task`
- **THEN** destination admission denies dispatch before handler execution

#### Scenario: Mixed read/write catalogue remains explicit

- **WHEN** operation-class lookup evaluates `sap_transport` actions
- **THEN** `inspect_current`, `list`, `inspect`, `objects`, and `metadata` are
  `read`; `create_task` is `write`; and unknown actions fail closed as `write`

### Requirement: Default MCP surface remains unchanged

The default `full` MCP surface SHALL NOT gain `sap_transport` or any additional
facade tool. `sap_transport` remains available only through explicit `facade`
or `both` tool-surface configuration.

#### Scenario: Default surface does not advertise facade

- **WHEN** no opt-in facade surface is configured
- **THEN** `sap_transport` remains absent from the advertised default surface
