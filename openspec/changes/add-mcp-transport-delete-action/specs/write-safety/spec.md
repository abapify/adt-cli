## ADDED Requirements

### Requirement: Facade delete binds only to canonical delete identity

The write-safety inventory SHALL bind `sap_transport` action `delete` to the
existing operation identity `sap.transport.request.delete`. The change SHALL
NOT duplicate that identity. The inventory SHALL carry truthful evidence for
the facade registration/operation wrapper, fine-grained MCP adapter, canonical
CLI adapter, and shared lifecycle service implementation.

#### Scenario: Facade delete binding resolves

- **WHEN** inventory lookup resolves MCP operation `sap_transport` action
  `delete`
- **THEN** the matched identity is exactly `sap.transport.request.delete` and
  the binding action is `delete`

#### Scenario: Identity remains singular

- **WHEN** inventory entries are inspected for `sap.transport.request.delete`
- **THEN** exactly one entry with that identity exists and it carries both
  fine-grained and facade MCP bindings

#### Scenario: Evidence is truthful

- **WHEN** inventory evidence is inspected for the delete identity
- **THEN** facade, fine-grained MCP, CLI, and shared-service evidence paths
  refer to implementation files that actually participate in delete

### Requirement: Delete is denied by default and destructive-risk gated

`sap_transport/delete` SHALL be denied by the default read-only write-safety
posture before client resolution. General write opt-in alone SHALL NOT admit
it. Admission SHALL require normal write plus destructive-delete opt-in
without conflicting scope restrictions. Transport-mutation enablement SHALL
NOT bypass the destructive-delete gate and SHALL NOT become an additional
prerequisite.

#### Scenario: Default read-only deny happens before client resolution

- **GIVEN** the default write-safety posture
- **WHEN** a valid-shaped `sap_transport/delete` invocation is attempted
- **THEN** the decision is denied as read-only before client resolution

#### Scenario: General write opt-in alone is insufficient

- **GIVEN** read-only mode disabled and general writes enabled but destructive
  delete not enabled
- **WHEN** a valid-shaped `sap_transport/delete` invocation is evaluated
- **THEN** the decision is denied by the destructive-delete gate

#### Scenario: Destructive delete gate remains independent

- **GIVEN** read-only mode disabled, general writes enabled, and transport
  mutation enabled but destructive delete not enabled
- **WHEN** a valid-shaped `sap_transport/delete` invocation is evaluated
- **THEN** the decision is denied by the destructive-delete gate before client
  resolution

#### Scenario: Explicit opt-ins admit intended delete

- **GIVEN** read-only mode disabled, general writes enabled, and destructive
  delete enabled without conflicting scope restrictions
- **WHEN** a valid-shaped `sap_transport/delete` invocation is evaluated
- **THEN** the central evaluator admits the exact inventory-bound mutation

### Requirement: Exact transport is evidence

Write-safety invocation construction for `sap_transport/delete` SHALL preserve
the caller-supplied exact `transport` string as pre-dispatch policy evidence.
It SHALL NOT trim, normalize, fabricate, or replace transport evidence and
SHALL NOT fabricate object or package evidence.

#### Scenario: Exact transport evidence is active pre-dispatch

- **WHEN** write-safety invocation construction evaluates `delete` with
  transport `devk900001`
- **THEN** the invocation contains operation `sap_transport`, action `delete`,
  and transportRequest exactly `devk900001`

#### Scenario: No object or package evidence is fabricated

- **WHEN** write-safety invocation construction evaluates delete
- **THEN** objectType, objectName, and packageName remain absent unless a
  future separately specified input truly supplies them

### Requirement: Delete transport scopes match fine-grained semantics

Positive and negative transport scope behavior for `sap_transport/delete`
SHALL match fine-grained `cts_delete_transport` evidence semantics for
equivalent input. Exact transport evidence SHALL participate in scope checks.

#### Scenario: Positive scope admits exact input

- **GIVEN** write and destructive-delete opt-ins plus a
  transport allowlist containing the caller-supplied transport
- **WHEN** facade delete is evaluated
- **THEN** positive transport scope evaluation admits the invocation

#### Scenario: Positive scope denies outside input

- **GIVEN** write and destructive-delete opt-ins plus a
  transport allowlist that does not include the caller-supplied transport
- **WHEN** facade delete is evaluated
- **THEN** positive transport scope evaluation denies the invocation

#### Scenario: Negative scope denies exact input

- **GIVEN** write and destructive-delete opt-ins plus a
  transport denylist containing the caller-supplied transport
- **WHEN** facade delete is evaluated
- **THEN** explicit transport scope evaluation denies the invocation

#### Scenario: Facade and fine-grained scope parity

- **WHEN** equivalent facade delete and fine-grained `cts_delete_transport`
  invocations are evaluated under the same positive or negative transport
  scope
- **THEN** their decisions and reason codes are the same

### Requirement: Delete enforcement uses normal audit and scoped wrappers

`sap_transport/delete` SHALL NOT bypass destination admission, write-safety
evaluation, audit recording, or scoped execution wrappers. Audit input SHALL
use the same transport-neutral invocation evidence as enforcement. Scoped
execution SHALL remain fail-closed when it cannot truthfully represent the
exact destructive write-class delete operation and resource envelope.

#### Scenario: Audit evidence matches invocation evidence

- **WHEN** a delete invocation is recorded through the normal MCP write-safety
  runtime path
- **THEN** the runtime invocation carries operation `sap_transport`, action
  `delete`, exact transport evidence, and no fabricated object or package
  evidence

#### Scenario: No wrapper bypass

- **WHEN** facade delete is dispatched through production registration
- **THEN** the normal destination-admission, write-safety, audit, and
  enforcement wrappers run in the same order as for other write-class facade
  actions

#### Scenario: Untruthful scoped delete remains closed

- **GIVEN** a scoped execution grant limited to read or safe-execute operation
  classes
- **WHEN** facade delete is attempted
- **THEN** scoped dispatch is denied because delete is a destructive
  write-class transport mutation outside the signed operation envelope
