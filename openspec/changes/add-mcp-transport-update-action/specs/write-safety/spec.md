## ADDED Requirements

### Requirement: Update facade shares the canonical update mutation identity

The write-safety inventory SHALL bind `sap_transport` action `update` to the
existing canonical entry `sap.transport.request.update`. It SHALL NOT create a
duplicate inventory identity for the facade action. The facade binding,
fine-grained MCP `cts_update_transport` binding, canonical CLI `cts tr set`
binding, and SDK `CtsTransportLifecycleService.update` binding SHALL refer to
the same inventory entry.

#### Scenario: Exact facade binding

- **WHEN** inventory lookup resolves MCP operation `sap_transport` action
  `update`
- **THEN** the matched entry id is exactly `sap.transport.request.update`

#### Scenario: Shared surface binding

- **WHEN** inventory lookup resolves MCP `cts_update_transport`, CLI `cts tr
set`, or SDK `CtsTransportLifecycleService.update`
- **THEN** those bindings resolve to the same `sap.transport.request.update`
  inventory entry as facade `update`

#### Scenario: No duplicate identity

- **WHEN** the inventory is inspected
- **THEN** no separate transport update entry exists solely for
  `sap_transport/update`

### Requirement: Inventory evidence is truthful across the typed implementation

Inventory evidence for `sap.transport.request.update` SHALL identify the
shared service implementation, thin MCP operation wrapper, facade dispatch,
canonical CLI adapter, ADK lock/update behavior, and typed PUT contract where
those surfaces exist. It SHALL NOT claim that facade update is implemented by
manual XML, a low-level endpoint bypass, or an unrelated mutation.

#### Scenario: Shared mutation evidence

- **WHEN** the update inventory entry is inspected
- **THEN** its evidence names `CtsTransportLifecycleService.update` as the
  single shared mutation implementation

#### Scenario: Contract evidence

- **WHEN** the update inventory entry is inspected
- **THEN** its evidence identifies the typed contract lockHandle query and
  schema-built update body

### Requirement: Default read-only posture denies update before resolution

`sap_transport/update` SHALL be denied by the default read-only write-safety
posture before client resolution, handler execution, or SAP I/O. Explicit
write opt-in SHALL admit it only according to existing central evaluator
semantics, including transport-mutation enablement and configured scope
restrictions.

#### Scenario: Default posture denies before client resolution

- **GIVEN** the default MCP write-safety posture that permits reads but not
  writes
- **WHEN** a valid-shaped `sap_transport/update` invocation is evaluated
- **THEN** the decision is deny with the existing read-only reason and no
  client resolution occurs

#### Scenario: Transport mutation gate remains separate

- **GIVEN** read-only mode disabled and general writes enabled but transport
  mutation not enabled
- **WHEN** a valid-shaped `sap_transport/update` invocation is evaluated
- **THEN** the decision is denied by the transport-mutation gate before client
  resolution

#### Scenario: Explicit opt-in admits intended update

- **GIVEN** read-only mode disabled, general writes enabled, and transport
  mutation enabled without conflicting scope restrictions
- **WHEN** a valid-shaped `sap_transport/update` invocation is evaluated
- **THEN** the central evaluator admits the exact inventory-bound mutation

### Requirement: Exact transport and update fields are evidence

Write-safety invocation construction for `sap_transport/update` SHALL preserve
the caller-supplied exact `transport` string as pre-dispatch policy evidence.
It SHALL preserve supplied `description`, `target`, and `project` strings in
invocation input evidence. It SHALL NOT trim, normalize, fabricate, or replace
transport evidence and SHALL NOT fabricate object or package evidence.

#### Scenario: Exact transport evidence is active pre-dispatch

- **WHEN** write-safety invocation construction evaluates `update` with
  transport `devk900001`
- **THEN** the invocation contains operation `sap_transport`, action `update`,
  and transportRequest exactly `devk900001`

#### Scenario: Update field evidence is active pre-dispatch

- **WHEN** write-safety invocation construction evaluates facade or
  fine-grained update with description, target, or project strings
- **THEN** invocation input contains those exact supplied values without
  adding omitted optional fields

#### Scenario: No object or package evidence is fabricated

- **WHEN** write-safety invocation construction evaluates update
- **THEN** objectType, objectName, and packageName remain absent unless a
  future separately specified input truly supplies them

### Requirement: Update transport scopes match fine-grained semantics

Positive and negative transport scope behavior for `sap_transport/update`
SHALL match fine-grained `cts_update_transport` evidence semantics for
equivalent input. Exact transport evidence SHALL participate in scope checks.

#### Scenario: Positive scope admits exact input

- **GIVEN** write and transport-mutation opt-ins plus a transport allowlist
  containing the caller-supplied transport
- **WHEN** facade update is evaluated
- **THEN** positive transport scope evaluation admits the invocation

#### Scenario: Positive scope denies outside input

- **GIVEN** write and transport-mutation opt-ins plus a transport allowlist
  that does not include the caller-supplied transport
- **WHEN** facade update is evaluated
- **THEN** positive transport scope evaluation denies the invocation

#### Scenario: Negative scope denies exact input

- **GIVEN** write and transport-mutation opt-ins plus a transport denylist
  containing the caller-supplied transport
- **WHEN** facade update is evaluated
- **THEN** explicit transport scope evaluation denies the invocation

#### Scenario: Facade and fine-grained scope parity

- **WHEN** equivalent facade update and fine-grained `cts_update_transport`
  invocations are evaluated under the same positive or negative transport
  scope
- **THEN** their decisions and reason codes are the same

### Requirement: Update enforcement uses normal audit and scoped wrappers

`sap_transport/update` SHALL NOT bypass destination admission, write-safety
evaluation, audit recording, or scoped execution wrappers. Audit input SHALL
use the same transport-neutral invocation evidence as enforcement. Scoped
execution SHALL remain fail-closed when it cannot truthfully represent the
exact write-capable update operation and resource envelope.

#### Scenario: Audit evidence matches invocation evidence

- **WHEN** an update invocation is recorded through the normal MCP write-safety
  runtime path
- **THEN** the runtime invocation carries operation `sap_transport`, action
  `update`, exact transport evidence, and supplied update-field input without
  fabricated object or package evidence

#### Scenario: No wrapper bypass

- **WHEN** facade update is dispatched through production registration
- **THEN** the normal destination-admission, write-safety, audit, and
  enforcement wrappers run in the same order as for other write-class facade
  actions

#### Scenario: Untruthful scoped update remains closed

- **GIVEN** a scoped execution grant limited to read or safe-execute operation
  classes
- **WHEN** facade update is attempted
- **THEN** scoped dispatch is denied because update is a write-class transport
  mutation outside the signed operation envelope

### Requirement: Other transport mutations remain projection-only

Projection-only mutating facade actions such as delete SHALL NOT become
implemented or inventory-bound by this change. Existing unknown-operation or
validation behavior SHALL continue to deny them before execution.

#### Scenario: Delete remains unknown and denied

- **WHEN** `sap_transport` action `delete` is evaluated under
  unknown-operation deny policy
- **THEN** no exact write-safety inventory binding exists for that facade
  action and the invocation remains unknown/denied
