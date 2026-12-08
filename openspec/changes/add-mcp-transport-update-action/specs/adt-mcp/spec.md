## ADDED Requirements

### Requirement: Update is one additional mutating transport facade action

The server SHALL implement exactly one additional mutating `sap_transport`
action named `update`. The public implemented action enum SHALL be exactly
`inspect_current`, `list`, `inspect`, `objects`, `metadata`, `create_task`,
`create_request_with_task`, `release`, `reassign`, `update` in that order.
Delete, general filtered transport search, owner updates, and every other
transport mutation SHALL remain projection-only and SHALL NOT be implemented
or advertised as implemented facade actions.

#### Scenario: Exact public action enum

- **WHEN** a caller inspects the implemented `sap_transport` input schema
  through tools/list on the unfiltered facade surface
- **THEN** the action enum is exactly `inspect_current`, `list`, `inspect`,
  `objects`, `metadata`, `create_task`, `create_request_with_task`, `release`,
  `reassign`, and `update` in that order

#### Scenario: Delete remains absent

- **WHEN** a caller supplies delete or another unimplemented transport mutation
  action
- **THEN** the implemented facade does not accept or dispatch that action

#### Scenario: Existing actions remain unchanged

- **WHEN** regression tests invoke actions other than update
- **THEN** their behavior, output shapes, validation, and operation
  classification remain unchanged except for explicit rejection of update-only
  fields where required

### Requirement: Update delegates exactly to the shared lifecycle service

`sap_transport/update` SHALL be a thin MCP operation wrapper over
`CtsTransportLifecycleService.update`, with behavior identical to fine-grained
`cts_update_transport` for equivalent input. The facade SHALL NOT copy
normalization, validation, lock orchestration, XML construction, or ADK logic.
On success it SHALL return exactly the shared `UpdateTransportResult` shape
and no additional facade-specific fields.

#### Scenario: Successful facade dispatch

- **WHEN** a valid `sap_transport/update` invocation is admitted by
  destination and write-safety enforcement
- **THEN** the wrapper resolves the normal MCP client, delegates to the shared
  lifecycle service, and returns exactly the service result shape

#### Scenario: Fine-grained adapter is also thin

- **WHEN** `cts_update_transport` handles equivalent input
- **THEN** it delegates to the same shared update behavior without manual XML
  construction or local lock orchestration

#### Scenario: Facade and fine-grained parity

- **WHEN** facade update and fine-grained `cts_update_transport` execute
  against equivalent reset mock fixture state with the same description,
  target, and project input
- **THEN** their JSON payloads are exactly the same

#### Scenario: No live SAP validation claim

- **WHEN** implementation or benchmark documentation describes this coverage
- **THEN** it states or preserves the boundary that tests use mocks, fixtures,
  and static registration and are not live SAP/BTP validation

### Requirement: Update validation precedes client resolution

`update` SHALL require a path-safe `transport` and at least one optional
`description`, `target`, or `project`. Each supplied update value SHALL be a
string that is neither blank nor whitespace-padded. All validation SHALL run
before MCP client resolution or SAP I/O.

#### Scenario: Missing or malformed transport fails before client resolution

- **WHEN** `update` omits transport or supplies a blank, whitespace-padded,
  path-significant, percent-encoded, query, fragment, or otherwise unsafe
  transport value
- **THEN** validation rejects the call before `resolveClient` or SAP I/O

#### Scenario: No update fields fail before client resolution

- **WHEN** `update` supplies no description, target, or project
- **THEN** validation rejects the call before `resolveClient` or SAP I/O

#### Scenario: Blank, padded, or non-string fields fail before client resolution

- **WHEN** an update field is blank, whitespace-padded, or not a string
- **THEN** validation rejects the call before `resolveClient` or SAP I/O

#### Scenario: Valid sparse update input is accepted

- **WHEN** `update` supplies a valid transport and only a valid description,
  only a valid target, or only a valid project
- **THEN** validation accepts that sparse input subject to destination and
  write-safety enforcement

### Requirement: Update fields are update-only outside creation input

The facade documentation and validation SHALL state and enforce that
`description`, `target`, and `project` are update fields for `update`. Actions
other than `update` and the existing creation action SHALL reject those
payload fields before execution. Creation semantics for those fields remain
unchanged.

#### Scenario: Update accepts its own fields

- **WHEN** `update` receives valid optional description, target, or project
  input
- **THEN** those fields are accepted subject to the rest of validation and
  safety enforcement

#### Scenario: Non-update non-creation actions reject update fields

- **WHEN** `inspect_current`, `list`, `inspect`, `objects`, `metadata`,
  `create_task`, `release`, or `reassign` receives description, target, or
  project
- **THEN** validation rejects the call before execution

### Requirement: Update payload has no irrelevant or raw escape fields

For `update`, `transport` and optional `description`, `target`, and `project`
SHALL be the only action-specific payload fields besides connection/session
fields. Read/list filters, object-list filters, inspect-current filters,
creation type/owner fields, release-shaped fields, reassign-shaped fields,
delete-shaped fields, server-generated creation input, raw
`objectUri`/`objectUris`/`transportUri` fields, and unknown payload fields
SHALL be rejected before execution.

#### Scenario: Read and filter fields are rejected

- **WHEN** `update` receives `maxResults`, `objFunc`, `pgmid`, `type`,
  `alsoTransports`, `owner`, `status`, or `trfunction`
- **THEN** validation rejects the call before execution

#### Scenario: Other mutation fields are rejected

- **WHEN** `update` receives `transportNumber`, `newOwner`, `releaseAll`, or
  `recursive`
- **THEN** validation rejects the call before execution

#### Scenario: Raw URI escape hatches are rejected

- **WHEN** `update` receives `objectUri`, `objectUris`, or `transportUri`
- **THEN** validation rejects the call before execution

#### Scenario: Unknown non-update payload fields are rejected

- **WHEN** `update` receives a payload field that is neither an allowed
  connection/session field nor `transport`, `description`, `target`, or
  `project`
- **THEN** validation rejects the call before execution

### Requirement: Update uses write operation classification and normal wrappers

`update` SHALL be classified as `write` in the server-owned operation-class
catalogue. The action SHALL pass through normal registration,
destination-admission, write-safety, audit, and enforcement wrappers without a
special bypass. Authority-filtered destination projections SHALL include
`update` only for write-capable authority. Scoped execution SHALL remain
fail-closed unless it can truthfully represent the exact write-class transport
mutation and resource envelope.

#### Scenario: Read authority cannot dispatch update

- **GIVEN** trusted destination access containing only the `read` class
- **WHEN** a caller invokes `sap_transport` action `update`
- **THEN** destination admission denies dispatch before handler execution

#### Scenario: Mixed read/write catalogue remains explicit

- **WHEN** operation-class lookup evaluates `sap_transport` actions
- **THEN** `inspect_current`, `list`, `inspect`, `objects`, and `metadata` are
  `read`; `create_task`, `create_request_with_task`, `release`, `reassign`,
  and `update` are `write`; and unknown actions fail closed as `write`

#### Scenario: No wrapper bypass

- **WHEN** facade update is dispatched through production registration
- **THEN** the normal destination-admission, write-safety, audit, and
  enforcement wrappers run in the same order as for other write-class facade
  actions
