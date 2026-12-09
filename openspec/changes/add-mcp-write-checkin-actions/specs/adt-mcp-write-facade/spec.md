## ADDED Requirements

### Requirement: Write facade implements exactly two checkin actions

The opt-in `sap_write` facade SHALL implement `checkin_dry_run` and `checkin_apply` in addition to the previously implemented `update_source` and `edit_method` actions. The action enum SHALL be exactly `update_source`, `edit_method`, `checkin_dry_run`, `checkin_apply` in that order.

`create_object_with_source`, `delete_object`, `clone_object`, and all other facade write actions SHALL remain unimplemented.

#### Scenario: tools/list exposes the implemented write action set

- **WHEN** an MCP client lists the facade-capable server tools
- **THEN** `sap_write` advertises exactly `update_source`, `edit_method`, `checkin_dry_run`, and `checkin_apply` in that order
- **THEN** create, delete, and clone object facade actions are not advertised as implemented

### Requirement: Checkin facade actions share the fine-grained MCP behavior

Both checkin facade actions SHALL delegate through the same MCP operation helper used by fine-grained `checkin`. Business logic SHALL remain in shared `CheckinService`; the MCP layer SHALL NOT duplicate planning or apply logic.

The facade result SHALL reuse exactly the fine-grained MCP projection shape. Canonical CLI JSON SHALL remain the broader full `CheckinResult` compatibility shape.

#### Scenario: dry-run facade output equals fine-grained output

- **GIVEN** the same reset mock SAP server and local fixture directory
- **WHEN** fine-grained `checkin` runs with `dryRun=true` and `sap_write` runs `checkin_dry_run`
- **THEN** both successful MCP JSON projections are exactly equal

#### Scenario: apply facade input reaches shared service as apply

- **WHEN** `sap_write` runs `checkin_apply`
- **THEN** the shared checkin operation input carries `dryRun=false`
- **THEN** all other supported options pass through unchanged

### Requirement: Incomplete checkin apply is surfaced as an MCP error

Both MCP surfaces SHALL mark a completed-but-incomplete apply as a tool error when the result is aborted or reports failed saves. The JSON projection SHALL remain unchanged so clients can inspect partial outcome details.

#### Scenario: incomplete apply is surfaced as an MCP error

- **WHEN** fine-grained `checkin` or a facade checkin apply result is aborted or reports failed saves
- **THEN** the MCP tool result carries `isError=true`
- **THEN** both MCP surfaces still return the same structured JSON projection

### Requirement: Checkin execution uses a request-scoped ADK context

MCP checkin execution SHALL pass a request-scoped ADK context explicitly into `CheckinService`. The context SHALL carry the resolved request client plus its matching `FileLockStore`/lock service. Checkin transport validation and apply execution SHALL use that explicit context rather than reading a process-wide ADK context that another concurrent request can replace.

#### Scenario: facade checkin receives its own resolved client context

- **WHEN** fine-grained `checkin` or a facade checkin action resolves a client
- **THEN** `CheckinService` receives an explicit ADK context containing that resolved client and its matching lock services

#### Scenario: transport validation uses the explicit context

- **WHEN** checkin validates a transport during apply
- **THEN** the transport lookup receives the same explicit ADK context rather than falling back to process-global ADK state

### Requirement: Facade action names carry the checkin phase

Raw `dryRun` input SHALL be rejected for both checkin facade actions because the action name encodes the phase and contradictory input would be ambiguous.

#### Scenario: caller supplies raw dryRun

- **WHEN** `sap_write` runs `checkin_dry_run` or `checkin_apply` with a raw `dryRun` field
- **THEN** input validation rejects the call before client resolution or SAP/local I/O

### Requirement: Checkin facade validation is strict and action-specific

Before client resolution or SAP/local I/O, validation SHALL require nonblank `sourceDir` and SHALL validate the exact optional checkin fields with fine-grained input semantics.

Validation SHALL reject source-write-only fields, raw object URI fields, unknown fields, and irrelevant fields. Dispatch SHALL remain explicit and static.

#### Scenario: unknown or irrelevant input is supplied

- **WHEN** a checkin facade action receives an unknown field, a source-write-only field, or a raw object URI field
- **THEN** validation rejects it before client resolution or SAP/local I/O

#### Scenario: padded object type filter is supplied

- **WHEN** a checkin facade action receives an `objectTypes` entry with leading or trailing whitespace
- **THEN** validation rejects it before client resolution rather than silently filtering out every object of that type

### Requirement: Write-safety semantics match shared checkin inventory behavior

Both facade actions SHALL bind only to the existing `sap.repository.checkin` write-safety inventory identity. The identity SHALL NOT be duplicated.

Invocation construction SHALL synthesize boolean `dryRun=true` for `checkin_dry_run` and `dryRun=false` for `checkin_apply`, even though raw `dryRun` input is rejected. An explicit boolean `activate` SHALL be preserved as policy input.

#### Scenario: default read-only policy admits dry-run as documented read behavior

- **WHEN** `checkin_dry_run` is evaluated under the default read-only policy
- **THEN** write-safety treats mutation as input-suppressed and admits the invocation before client resolution

#### Scenario: default read-only policy denies apply

- **WHEN** `checkin_apply` is evaluated under the default read-only policy
- **THEN** write-safety denies it before client resolution

#### Scenario: activation remains separately gated

- **GIVEN** write operations are enabled but activation is not enabled
- **WHEN** `checkin_apply` omits `activate` or sets `activate=true`
- **THEN** write-safety denies activation before client resolution
- **WHEN** `checkin_apply` sets `activate=false`
- **THEN** activation risk is replaced by write risk exactly as for fine-grained checkin

#### Scenario: transport scope evidence is preserved

- **WHEN** a checkin facade action includes a transport
- **THEN** positive and negative transport scope behavior matches fine-grained checkin where input-suppressed dry-run semantics make that evidence exact

### Requirement: Irrelevant fields are not write-safety target evidence

Source-write union fields that are irrelevant to checkin SHALL NOT become object or package policy evidence for checkin facade invocations. Only the optional transport remains exact target evidence.

#### Scenario: source-write union fields are present

- **WHEN** a checkin facade invocation is constructed with irrelevant object or package union fields
- **THEN** write-safety object and package evidence remains absent
- **THEN** transport evidence is preserved when supplied

### Requirement: Destination admission remains conservative

Both checkin facade actions SHALL be classified as write operations in the operation-class catalogue, matching the conservative class semantics of fine-grained checkin. This classification SHALL apply even when write-safety admits `checkin_dry_run` as documented non-mutating behavior.

Scoped or destination execution SHALL fail closed when it cannot truthfully represent repository mutation; admission/write-safety ordering SHALL NOT be weakened.

#### Scenario: dry-run is write-class for destination admission

- **WHEN** `checkin_dry_run` is evaluated for operation class or destination admission
- **THEN** it remains write-class even though write-safety may admit it as input-suppressed non-mutating behavior

### Requirement: Evidence remains mock-only and truthful

Implementation evidence for this slice SHALL use unit, mock, or fixture execution only. No live SAP/BTP validation SHALL be claimed.

Empty-directory apply parity MAY be used as truthful no-object execution evidence. Rich object lock/save/activation apply parity SHALL be identified as limited by current mock coverage rather than fabricated.

#### Scenario: reporting validation evidence

- **WHEN** completion is reported
- **THEN** the report distinguishes mock/unit evidence from live SAP validation
- **THEN** the empty-directory apply boundary is stated explicitly
