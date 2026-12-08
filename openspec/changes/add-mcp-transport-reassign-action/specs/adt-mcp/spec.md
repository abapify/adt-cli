## ADDED Requirements

### Requirement: Reassign is one additional mutating transport facade action

The server SHALL implement exactly one additional mutating `sap_transport`
action named `reassign`. The public implemented action enum SHALL be exactly
`inspect_current`, `list`, `inspect`, `objects`, `metadata`, `create_task`,
`create_request_with_task`, `release`, `reassign` in that order. Update,
delete, general filtered transport search, and every other transport mutation
SHALL remain projection-only and SHALL NOT be implemented or advertised as
implemented facade actions.

#### Scenario: Exact public action enum

- **WHEN** a caller inspects the implemented `sap_transport` input schema
  through tools/list on the unfiltered facade surface
- **THEN** the action enum is exactly `inspect_current`, `list`, `inspect`,
  `objects`, `metadata`, `create_task`, `create_request_with_task`, `release`,
  and `reassign` in that order

#### Scenario: Update and delete remain absent

- **WHEN** a caller supplies update, delete, or another transport mutation
  action
- **THEN** the implemented facade does not accept or dispatch that action

#### Scenario: Existing actions remain unchanged

- **WHEN** regression tests invoke `inspect_current`, `list`, `inspect`,
  `objects`, `metadata`, `create_task`, `create_request_with_task`, or
  `release`
- **THEN** their behavior, output shapes, validation, and operation
  classification remain unchanged

### Requirement: Reassign delegates exactly to the shared lifecycle service

`sap_transport/reassign` SHALL be a thin MCP operation wrapper over
`CtsTransportLifecycleService.reassign`, with behavior identical to the
fine-grained `cts_reassign_transport` adapter for equivalent input. The facade
SHALL NOT copy reassignment, verification, normalization, recursive task
handling, or ADK logic. On success it SHALL return exactly the shared
`ReassignTransportResult` shape and no additional facade-specific payload
fields.

#### Scenario: Successful facade dispatch

- **WHEN** a valid `sap_transport/reassign` invocation is admitted by
  destination and write-safety enforcement
- **THEN** the wrapper resolves the normal MCP client, delegates to the shared
  lifecycle service, and returns exactly the service result shape

#### Scenario: Recursive input follows fine-grained semantics

- **WHEN** facade reassign omits `recursive` or supplies boolean false or true
- **THEN** the shared service receives the same effective recursive semantics
  as fine-grained `cts_reassign_transport`, with omission defaulting to false

#### Scenario: Mock fixture preserves the recursive boundary

- **WHEN** facade reassign is exercised with `recursive` false and true
  against reset mock fixture state
- **THEN** read-back evidence shows the request owner changed in both cases,
  the modifiable child task owner changed only for `recursive` true, and the
  released child task owner remained unchanged

#### Scenario: CLI and MCP parity

- **WHEN** canonical input `adt cts tr reassign <transport> <new-owner> --json`
  and `sap_transport/reassign` execute against equivalent reset mock fixture
  state
- **THEN** their JSON payloads are the same

#### Scenario: No live SAP validation claim

- **WHEN** implementation or benchmark documentation describes this coverage
- **THEN** it states or preserves the boundary that tests use mocks, fixtures,
  and static registration and are not live SAP/BTP validation

### Requirement: Reassign validation precedes client resolution

`reassign` SHALL require a path-safe `transport` and a required `newOwner`.
Transport validation SHALL follow the existing path-safe transport validation
style. `newOwner` SHALL use the same bounded SAP user-name validation as other
transport owner fields. Optional `recursive` SHALL be a boolean when present.
All validation SHALL run before MCP client resolution or SAP I/O.

#### Scenario: Missing or malformed transport fails before client resolution

- **WHEN** `reassign` omits transport or supplies a blank, whitespace-padded,
  path-significant, percent-encoded, query, fragment, or otherwise unsafe
  transport value
- **THEN** validation rejects the call before `resolveClient` or SAP I/O

#### Scenario: Missing, blank, or malformed owner fails before client resolution

- **WHEN** `reassign` omits `newOwner`, supplies a blank string, or supplies a
  value outside the bounded SAP user-name token shape
- **THEN** validation rejects the call before `resolveClient` or SAP I/O

#### Scenario: Non-boolean recursive fails before client resolution

- **WHEN** `reassign` supplies `recursive` as a string, number, object, null,
  or any non-boolean value
- **THEN** schema validation rejects the call before `resolveClient` or SAP I/O

### Requirement: NewOwner and recursive are reassign-only fields

The facade documentation and validation SHALL state and enforce that
`newOwner` and `recursive` are accepted only for `reassign`. Every other
implemented action SHALL reject both fields before execution.

#### Scenario: Reassign accepts its own fields

- **WHEN** `reassign` receives valid `newOwner` and optional boolean
  `recursive`
- **THEN** those fields are accepted subject to the rest of validation and
  safety enforcement

#### Scenario: Other actions reject reassign fields

- **WHEN** `inspect_current`, `list`, `inspect`, `objects`, `metadata`,
  `create_task`, `create_request_with_task`, or `release` receives `newOwner`
  or `recursive`
- **THEN** validation rejects the call before execution

### Requirement: Reassign payload has no irrelevant or raw escape fields

For `reassign`, `transport`, `newOwner`, and optional `recursive` SHALL be the
only action-specific payload fields besides connection/session fields.
Read/list filters, object-list filters, inspect-current filters,
creation/task fields, release-shaped fields, update/delete-shaped fields,
server-generated creation input, raw `objectUri`/`objectUris`/`transportUri`
fields, and unknown payload fields SHALL be rejected before execution.

#### Scenario: Read and filter fields are rejected

- **WHEN** `reassign` receives `maxResults`, `objFunc`, `pgmid`, `type`,
  `alsoTransports`, `owner`, `status`, or `trfunction`
- **THEN** validation rejects the call before execution

#### Scenario: Creation, release, and other mutation fields are rejected

- **WHEN** `reassign` receives `description`, `target`, `project`,
  `transportNumber`, or `releaseAll`
- **THEN** validation rejects the call before execution

#### Scenario: Raw URI escape hatches are rejected

- **WHEN** `reassign` receives `objectUri`, `objectUris`, or `transportUri`
- **THEN** validation rejects the call before execution

#### Scenario: Unknown non-reassign payload fields are rejected

- **WHEN** `reassign` receives a payload field that is neither an allowed
  connection/session field nor `transport`, `newOwner`, or `recursive`
- **THEN** validation rejects the call before execution

### Requirement: Reassign uses write operation classification and normal wrappers

`reassign` SHALL be classified as `write` in the server-owned operation-class
catalogue. The action SHALL pass through normal registration,
destination-admission, write-safety, audit, and enforcement wrappers without a
special bypass. Authority-filtered destination projections SHALL include
`reassign` only for write-capable authority. Scoped execution SHALL remain
fail-closed unless it can truthfully represent the exact transport-reassign
operation and resource envelope.

#### Scenario: Read authority cannot dispatch reassign

- **GIVEN** trusted destination access containing only the `read` class
- **WHEN** a caller invokes `sap_transport` action `reassign`
- **THEN** destination admission denies dispatch before handler execution

#### Scenario: Mixed read/write catalogue remains explicit

- **WHEN** operation-class lookup evaluates `sap_transport` actions
- **THEN** `inspect_current`, `list`, `inspect`, `objects`, and `metadata` are
  `read`; `create_task`, `create_request_with_task`, `release`, and `reassign`
  are `write`; and unknown actions fail closed as `write`

#### Scenario: Scoped execution remains fail-closed without truthful reassign scope

- **GIVEN** scoped execution authority that cannot represent a write-capable
  exact transport-reassignment envelope
- **WHEN** a caller attempts facade reassign through that scoped path
- **THEN** dispatch remains denied rather than weakening destination,
  write-safety, audit, or scoped execution guarantees

### Requirement: Default MCP surface remains unchanged

The default `full` MCP surface SHALL NOT gain `sap_transport` or any
additional facade tool. `sap_transport` remains available only through
explicit `facade` or `both` tool-surface configuration.

#### Scenario: Default surface does not advertise facade

- **WHEN** no opt-in facade surface is configured
- **THEN** `sap_transport` remains absent from the advertised default surface
