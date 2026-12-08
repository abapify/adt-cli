## ADDED Requirements

### Requirement: Release is the only additional transport facade mutation

The server SHALL implement exactly one additional mutating `sap_transport`
action named `release`. The public implemented action enum SHALL be exactly
`inspect_current`, `list`, `inspect`, `objects`, `metadata`, `create_task`,
`create_request_with_task`, `release` in that order. Update, delete, reassign,
general filtered search, and every other transport mutation SHALL remain
projection-only and SHALL NOT be implemented or advertised as implemented
facade actions.

#### Scenario: Exact public action enum

- **WHEN** a caller inspects the implemented `sap_transport` input schema
  through tools/list on the unfiltered facade surface
- **THEN** the action enum is exactly `inspect_current`, `list`, `inspect`,
  `objects`, `metadata`, `create_task`, `create_request_with_task`, and
  `release` in that order

#### Scenario: Projection-only mutations remain absent

- **WHEN** a caller supplies update, delete, reassign, or another transport
  mutation action
- **THEN** the implemented facade does not accept or dispatch that action

#### Scenario: Existing facade actions remain unchanged

- **WHEN** regression tests invoke `inspect_current`, `list`, `inspect`,
  `objects`, `metadata`, `create_task`, or `create_request_with_task`
- **THEN** their behavior, output shapes, validation boundaries, and operation
  classifications remain unchanged

### Requirement: Release delegates exactly to the shared lifecycle service

`sap_transport/release` SHALL be a thin MCP operation wrapper over
`CtsTransportLifecycleService.release` exactly as fine-grained
`cts_release_transport` is. The facade SHALL NOT copy transport release,
task-release orchestration, verification, normalization, or ADK logic. On
success it SHALL return exactly the shared `ReleaseTransportResult` JSON shape
with no facade-specific payload fields.

#### Scenario: Successful facade dispatch

- **WHEN** a valid `sap_transport/release` invocation is admitted by
  destination and write-safety enforcement
- **THEN** the wrapper resolves the normal MCP client, delegates to the shared
  lifecycle service, and returns exactly the service result shape

#### Scenario: Fine-grained output parity

- **WHEN** facade `release` and fine-grained `cts_release_transport` execute
  against equivalent reset mock fixture state
- **THEN** their JSON payloads are the same

#### Scenario: CLI and MCP parity

- **WHEN** canonical input `adt cts tr release <transport> --json` and
  `sap_transport/release` execute for a modifiable transport against
  equivalent reset mock fixture state
- **THEN** their JSON payloads are the same

#### Scenario: Already-released CLI compatibility difference is explicit

- **WHEN** canonical CLI release targets an already-released transport
- **THEN** this change does not claim exact CLI↔MCP payload parity for that
  pre-existing compatibility case because CLI emits only `transport` and
  `status` while facade release returns the shared service shape

#### Scenario: No live SAP validation claim

- **WHEN** implementation, benchmark, or user documentation describes this
  coverage
- **THEN** it states or preserves the boundary that tests use mocks, fixtures,
  or static registration and are not live SAP/BTP validation

### Requirement: Release validation precedes client resolution

`release` SHALL require a path-safe `transport` using the same transport
selector validation style as the other transport-specific facade actions.
Validation SHALL run before MCP client resolution or SAP I/O. Blank,
whitespace-padded, path-significant, percent-encoded, query, fragment, or
otherwise unsafe transport values SHALL be rejected.

#### Scenario: Missing or malformed transport fails before client resolution

- **WHEN** `release` omits transport or supplies a blank, whitespace-padded,
  path-significant, percent-encoded, query, fragment, or otherwise unsafe
  transport value
- **THEN** validation rejects the call before `resolveClient` or SAP I/O

#### Scenario: Valid transport passes action validation

- **WHEN** `release` supplies a path-safe transport number and no irrelevant
  fields
- **THEN** action validation accepts the transport before normal client
  resolution and enforcement

### Requirement: ReleaseAll is optional only for release

`release` SHALL accept optional boolean `releaseAll`. When omitted, the shared
service default of false SHALL apply. Non-boolean values SHALL be rejected by
schema validation before client resolution or SAP I/O. `releaseAll` SHALL be
rejected by every other `sap_transport` action.

#### Scenario: Explicit false and true reach shared behavior

- **WHEN** `release` supplies boolean `releaseAll` false or true
- **THEN** the facade passes that exact boolean to the shared lifecycle
  service input

#### Scenario: Omitted releaseAll uses shared false default

- **WHEN** `release` omits `releaseAll`
- **THEN** the returned shared result has `releaseAll` false through the
  existing service default rather than facade-specific normalization logic

#### Scenario: Non-boolean releaseAll fails before client resolution

- **WHEN** `release` supplies a string, number, object, null, or other
  non-boolean `releaseAll` value
- **THEN** schema validation rejects the call before `resolveClient` or SAP
  I/O

#### Scenario: Other actions reject releaseAll

- **WHEN** `inspect_current`, `list`, `inspect`, `objects`, `metadata`,
  `create_task`, or `create_request_with_task` receives `releaseAll`
- **THEN** validation rejects the call before execution

### Requirement: Release payload has no irrelevant or raw escape fields

For `release`, `transport` and optional `releaseAll` SHALL be the only
action-specific payload fields besides connection/session fields. Read/list
filters, object-list filters, inspect-current filters, creation/task fields,
update/reassign/delete-shaped fields, server-generated creation input where
irrelevant, raw `objectUri`/`objectUris`/`transportUri` fields, and unknown
payload fields SHALL be rejected before execution.

#### Scenario: Read and filter fields are rejected

- **WHEN** `release` receives `maxResults`, `objFunc`, `pgmid`, `type`,
  `alsoTransports`, `owner`, `status`, or `trfunction`
- **THEN** validation rejects the call before execution

#### Scenario: Creation and other mutation fields are rejected

- **WHEN** `release` receives `description`, `target`, `project`,
  `transportNumber`, `newOwner`, or `recursive`
- **THEN** validation rejects the call before execution

#### Scenario: Raw URI escape hatches are rejected

- **WHEN** `release` receives `objectUri`, `objectUris`, or `transportUri`
- **THEN** validation rejects the call before execution

#### Scenario: Unknown non-release payload fields are rejected

- **WHEN** `release` receives a payload field that is neither an allowed
  connection/session field nor `transport` or `releaseAll`
- **THEN** validation rejects the call before execution

### Requirement: Release uses write operation classification and normal wrappers

`release` SHALL be classified as `write` in the server-owned operation-class
catalogue. The action SHALL pass through normal registration,
destination-admission, write-safety, audit, and enforcement wrappers without a
special bypass. Authority-filtered destination projections SHALL include
`release` only for write-capable authority. Scoped execution SHALL remain
fail-closed unless it can truthfully represent the exact transport-release
operation and resource envelope.

#### Scenario: Read authority cannot dispatch release

- **GIVEN** trusted destination access containing only the `read` class
- **WHEN** a caller invokes `sap_transport` action `release`
- **THEN** destination admission denies dispatch before handler execution

#### Scenario: Mixed read/write catalogue remains explicit

- **WHEN** operation-class lookup evaluates `sap_transport` actions
- **THEN** `inspect_current`, `list`, `inspect`, `objects`, and `metadata` are
  `read`; `create_task`, `create_request_with_task`, and `release` are
  `write`; and unknown actions fail closed as `write`

#### Scenario: Scoped execution remains fail-closed without truthful release scope

- **GIVEN** scoped execution authority that cannot represent a write-capable
  exact transport-release envelope
- **WHEN** a caller attempts facade release through that scoped path
- **THEN** dispatch remains denied rather than weakening destination,
  write-safety, audit, or scoped execution guarantees

### Requirement: Default MCP surface remains unchanged

The default `full` MCP surface SHALL NOT gain `sap_transport` or any
additional facade tool. `sap_transport` remains available only through
explicit `facade` or `both` tool-surface configuration.

#### Scenario: Default surface does not advertise facade

- **WHEN** no opt-in facade surface is configured
- **THEN** `sap_transport` remains absent from the advertised default surface
