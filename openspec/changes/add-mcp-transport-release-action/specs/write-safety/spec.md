## ADDED Requirements

### Requirement: Release facade shares the canonical release mutation identity

The write-safety inventory SHALL bind `sap_transport` action `release` to the
existing canonical entry `sap.transport.request.release`. It SHALL NOT create
a duplicate inventory identity for the facade action. The facade binding,
fine-grained MCP `cts_release_transport` binding, canonical CLI `cts tr
release` binding, and SDK `CtsTransportLifecycleService.release` binding SHALL
refer to the same inventory entry.

#### Scenario: Exact facade binding

- **WHEN** inventory lookup resolves MCP operation `sap_transport` action
  `release`
- **THEN** the matched entry id is exactly `sap.transport.request.release`

#### Scenario: Shared surface binding

- **WHEN** inventory lookup resolves MCP `cts_release_transport`, CLI `cts tr
release`, or SDK `CtsTransportLifecycleService.release`
- **THEN** those bindings resolve to the same `sap.transport.request.release`
  inventory entry as facade `release`

#### Scenario: No duplicate identity

- **WHEN** the inventory is inspected
- **THEN** no separate transport release entry exists solely for
  `sap_transport/release`

### Requirement: Default read-only posture denies release before resolution

`sap_transport/release` SHALL be denied by the default read-only write-safety
posture before client resolution, handler execution, or SAP I/O. Explicit
write opt-in SHALL admit it only according to existing central evaluator
semantics, including transport-mutation enablement, external side-effect
semantics where applicable, and configured scope restrictions.

#### Scenario: Default posture denies before client resolution

- **GIVEN** the default MCP write-safety posture that permits reads but not
  writes
- **WHEN** a valid-shaped `sap_transport/release` invocation is evaluated
- **THEN** the decision is deny with the existing read-only reason and no
  client resolution occurs

#### Scenario: Transport mutation gate remains separate

- **GIVEN** read-only mode disabled and general writes enabled but transport
  mutation not enabled
- **WHEN** a valid-shaped `sap_transport/release` invocation is evaluated
- **THEN** the decision is denied by the transport-mutation gate before client
  resolution

#### Scenario: Explicit opt-in admits intended release

- **GIVEN** read-only mode disabled, general writes enabled, and transport
  mutation enabled without conflicting scope restrictions
- **WHEN** a valid-shaped `sap_transport/release` invocation is evaluated
- **THEN** the central evaluator admits the exact inventory-bound mutation

### Requirement: Exact transport and releaseAll input are preserved as evidence

Write-safety invocation construction for `sap_transport/release` SHALL
preserve the caller-supplied exact `transport` string as pre-dispatch policy
evidence. It SHALL preserve boolean `releaseAll` in the invocation input
flags. It SHALL NOT trim, normalize, fabricate, or replace transport evidence
and SHALL NOT fabricate object or package evidence.

#### Scenario: Exact transport evidence is active pre-dispatch

- **WHEN** write-safety invocation construction evaluates `release` with
  transport `devk900001`
- **THEN** the invocation contains operation `sap_transport`, action
  `release`, and transportRequest exactly `devk900001`

#### Scenario: Boolean releaseAll evidence is active pre-dispatch

- **WHEN** write-safety invocation construction evaluates `release` with
  `releaseAll` false or true
- **THEN** the invocation input contains that exact boolean flag

#### Scenario: No object or package evidence is fabricated

- **WHEN** write-safety invocation construction evaluates `release`
- **THEN** objectType, objectName, and packageName remain absent unless a
  future separately specified input truly supplies them

### Requirement: Release transport scopes match fine-grained semantics

Positive and negative transport scope behavior for `sap_transport/release`
SHALL match the existing fine-grained `cts_release_transport` evidence
semantics for equivalent input. Exact transport evidence SHALL participate in
scope checks when `releaseAll` is false or omitted.

#### Scenario: Positive scope admits exact non-releaseAll input

- **GIVEN** write and transport-mutation opt-ins plus a transport allowlist
  containing the caller-supplied transport
- **WHEN** facade `release` is evaluated with `releaseAll` false or omitted
- **THEN** positive transport scope evaluation admits the invocation

#### Scenario: Positive scope denies outside non-releaseAll input

- **GIVEN** write and transport-mutation opt-ins plus a transport allowlist
  that does not include the caller-supplied transport
- **WHEN** facade `release` is evaluated with `releaseAll` false or omitted
- **THEN** positive transport scope evaluation denies the invocation

#### Scenario: Negative scope denies exact non-releaseAll input

- **GIVEN** write and transport-mutation opt-ins plus a transport denylist
  containing the caller-supplied transport
- **WHEN** facade `release` is evaluated with `releaseAll` false or omitted
- **THEN** explicit transport scope evaluation denies the invocation

### Requirement: ReleaseAll transport context remains fail-closed when inexact

Because `releaseAll=true` can first release modifiable child tasks whose exact
transport identifiers are not known before dispatch, existing input-dependent
policy behavior SHALL omit inexact transport context and fail closed when a
transport scope requires exact context.

#### Scenario: ReleaseAll positive scope fails closed for inexact child context

- **GIVEN** write and transport-mutation opt-ins plus any positive transport
  allowlist
- **WHEN** facade `release` is evaluated with `releaseAll` true
- **THEN** the decision matches fine-grained `cts_release_transport` and fails
  closed for missing exact child-task transport context rather than treating
  the parent request alone as sufficient evidence

#### Scenario: Facade and fine-grained scope parity

- **WHEN** equivalent facade `release` and fine-grained `cts_release_transport`
  invocations are evaluated under the same positive or negative transport
  scope and the same `releaseAll` value
- **THEN** their decisions and reason codes are the same

### Requirement: Release enforcement uses normal audit and scoped wrappers

`sap_transport/release` SHALL NOT bypass destination admission, write-safety
evaluation, audit recording, or scoped execution wrappers. Audit input SHALL
use the same transport-neutral invocation evidence as enforcement. Scoped
execution SHALL remain fail-closed when it cannot truthfully represent the
exact write-capable release operation and resource envelope.

#### Scenario: Audit evidence matches invocation evidence

- **WHEN** a release invocation is recorded through the normal MCP write-safety
  runtime path
- **THEN** the runtime invocation carries operation `sap_transport`, action
  `release`, exact transport evidence, and boolean `releaseAll` input without
  fabricated object or package evidence

#### Scenario: No wrapper bypass

- **WHEN** facade release is dispatched through production registration
- **THEN** the normal destination-admission, write-safety, audit, and
  enforcement wrappers run in the same order as for other write-class facade
  actions

#### Scenario: Untruthful scoped release remains closed

- **GIVEN** a scoped execution grant limited to read or safe-execute operation
  classes
- **WHEN** facade release is attempted
- **THEN** scoped dispatch is denied because release is a write-class transport
  mutation outside the signed operation envelope

### Requirement: Other transport mutations remain projection-only

Projection-only mutating facade actions such as update, delete, and reassign
SHALL NOT become implemented or inventory-bound by this change. Existing
unknown-operation or validation behavior SHALL continue to deny them before
execution.

#### Scenario: Update remains unknown and denied

- **WHEN** `sap_transport` action `update` is evaluated under
  unknown-operation deny policy
- **THEN** no exact write-safety inventory binding exists for that facade
  action and the invocation remains unknown/denied

#### Scenario: Read facade regression remains exact

- **WHEN** `inspect_current`, `list`, `inspect`, `objects`, or `metadata` is
  evaluated
- **THEN** each continues to use its exact read inventory binding and is not
  reclassified as a transport mutation
