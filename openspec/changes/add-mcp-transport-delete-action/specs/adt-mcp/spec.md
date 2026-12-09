## ADDED Requirements

### Requirement: Delete is one additional destructive transport facade action

The server SHALL implement exactly one additional mutating `sap_transport`
action named `delete`. The public action enum SHALL be exactly
`inspect_current`, `list`, `inspect`, `objects`, `metadata`, `create_task`,
`create_request_with_task`, `release`, `reassign`, `update`, `delete` in that
order. Broader task management, filtered transport search, object deletion,
and all other transport mutations SHALL remain outside the facade and SHALL
NOT be advertised as implemented facade actions.

#### Scenario: Exact public action enum

- **WHEN** a caller inspects the implemented `sap_transport` input schema
  through tools/list on the unfiltered facade surface
- **THEN** the action enum is exactly `inspect_current`, `list`, `inspect`,
  `objects`, `metadata`, `create_task`, `create_request_with_task`, `release`,
  `reassign`, `update`, and `delete` in that order

#### Scenario: No broader task management is added

- **WHEN** a caller supplies any task-management or transport mutation action
  other than the implemented enum actions
- **THEN** the implemented facade does not accept or dispatch that action

#### Scenario: Existing actions remain unchanged

- **WHEN** regression tests invoke actions other than delete
- **THEN** their behavior, output shapes, validation, and operation
  classification remain unchanged except for explicit rejection of
  delete-irrelevant fields where required

### Requirement: Delete delegates exactly to the shared lifecycle operation

`sap_transport/delete` SHALL be a thin MCP operation wrapper over
`executeTransportDelete`, which delegates to
`CtsTransportLifecycleService.delete`. Fine-grained `cts_delete_transport`
SHALL use the same operation implementation for equivalent input. The facade
and fine-grained adapters SHALL NOT copy normalization, endpoint construction,
or transport mutation logic. On success they SHALL return exactly the shared
`{status:'deleted', transport}` shape and no additional facade-specific
fields.

#### Scenario: Successful facade dispatch

- **WHEN** a valid `sap_transport/delete` invocation is admitted by
  destination and write-safety enforcement
- **THEN** the wrapper resolves the normal MCP client, delegates to the shared
  operation, and returns exactly the shared result shape

#### Scenario: Fine-grained adapter is also thin

- **WHEN** `cts_delete_transport` handles equivalent input
- **THEN** it delegates to the same shared delete behavior without a separate
  mutation implementation

#### Scenario: Facade and fine-grained parity

- **WHEN** facade delete and fine-grained `cts_delete_transport` execute
  against equivalent reset mock fixture state with the same transport input
- **THEN** their JSON payloads are exactly the same

#### Scenario: No live SAP validation claim

- **WHEN** implementation or benchmark documentation describes this coverage
- **THEN** it states or preserves the boundary that tests use mocks, fixtures,
  and static registration and are not live SAP/BTP validation

### Requirement: Delete validation precedes client resolution

`delete` SHALL require a path-safe string `transport`. Missing, blank,
whitespace-padded, non-string, path-significant, percent-encoded, query,
fragment, or otherwise unsafe values SHALL be rejected before MCP client
resolution or SAP I/O.

#### Scenario: Missing transport fails before client resolution

- **WHEN** `delete` omits transport
- **THEN** validation rejects the call before `resolveClient` or SAP I/O

#### Scenario: Malformed transport fails before client resolution

- **WHEN** `delete` supplies a blank, whitespace-padded, non-string,
  path-significant, percent-encoded, query, fragment, or otherwise unsafe
  transport value
- **THEN** validation rejects the call before `resolveClient` or SAP I/O

#### Scenario: Valid transport is accepted subject to safety enforcement

- **WHEN** `delete` supplies a valid path-safe transport string
- **THEN** validation accepts that input subject to destination and
  write-safety enforcement

### Requirement: Delete payload has no irrelevant or raw escape fields

For `delete`, `transport` SHALL be the only action-specific payload field
besides connection/session fields. Read/list filters, object-list filters,
inspect-current filters, creation fields, update fields, release-shaped
fields, reassign-shaped fields, server-generated creation input, raw
`objectUri`/`objectUris`/`transportUri` fields, unknown payload fields, and
other irrelevant fields SHALL be rejected before execution.

#### Scenario: Read and filter fields are rejected

- **WHEN** `delete` receives `maxResults`, `objFunc`, `pgmid`, `type`,
  `alsoTransports`, `owner`, `status`, or `trfunction`
- **THEN** validation rejects the call before execution

#### Scenario: Other mutation fields are rejected

- **WHEN** `delete` receives `description`, `target`, `project`,
  `transportNumber`, `newOwner`, `releaseAll`, or `recursive`
- **THEN** validation rejects the call before execution

#### Scenario: Raw URI escape hatches are rejected

- **WHEN** `delete` receives `objectUri`, `objectUris`, or `transportUri`
- **THEN** validation rejects the call before execution

#### Scenario: Unknown non-delete payload fields are rejected

- **WHEN** `delete` receives a payload field that is neither an allowed
  connection/session field nor `transport`
- **THEN** validation rejects the call before execution

### Requirement: Delete uses write classification and normal wrappers

`delete` SHALL be classified as `write` in the server-owned operation-class
catalogue. The action SHALL pass through normal registration,
destination-admission, write-safety, audit, and enforcement wrappers without a
special bypass. Authority-filtered destination projections SHALL include
`delete` only for write-capable authority. Scoped execution SHALL remain
fail-closed unless it can truthfully represent the exact destructive
write-class transport mutation and resource envelope.

#### Scenario: Read authority cannot dispatch delete

- **GIVEN** trusted destination access containing only the `read` class
- **WHEN** a caller invokes `sap_transport` action `delete`
- **THEN** destination admission denies dispatch before handler execution

#### Scenario: Mixed read/write catalogue remains explicit

- **WHEN** operation-class lookup evaluates `sap_transport` actions
- **THEN** `inspect_current`, `list`, `inspect`, `objects`, and `metadata` are
  `read`; `create_task`, `create_request_with_task`, `release`, `reassign`,
  `update`, and `delete` are `write`; and unknown actions fail closed as
  `write`

#### Scenario: No wrapper bypass

- **WHEN** facade delete is dispatched through production registration
- **THEN** the normal destination-admission, write-safety, audit, and
  enforcement wrappers run in the same order as for other write-class facade
  actions

### Requirement: Facade delete success and fixture evidence are exact

Facade delete coverage SHALL use resettable mock fixture state, assert the
exact shared JSON output, assert that a DELETE request was sent to
`/sap/bc/adt/cts/transportrequests/<transport>` for the addressed transport,
and assert that read-back no longer finds the deleted transport when read-back
is part of the assertion.

#### Scenario: Delete request evidence is recorded

- **WHEN** facade delete succeeds against the reset mock fixture server
- **THEN** the chronological mock request log contains a DELETE for the exact
  addressed transport path

#### Scenario: Deleted transport is absent on read-back

- **WHEN** a test reads the same transport after successful mock deletion
- **THEN** the mock fixture does not return the deleted transport as still
  present

#### Scenario: Mock deletion is not vacuous

- **WHEN** regression coverage inspects mock behavior for delete
- **THEN** the mock both records the DELETE request and changes resettable
  fixture state for the addressed transport rather than always returning 204
  while leaving state untouched
