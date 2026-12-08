## ADDED Requirements

### Requirement: Shared transport composite creation service

`@abapify/adt-services` SHALL provide a transport-agnostic service operation
for creating one transport request with its initial task. The operation SHALL
delegate creation to `AdkTransportRequest.create` and SHALL NOT copy schema,
contract, XML, or ADK construction logic. It SHALL NOT use commander, process
control, interactive prompts, or console output.

#### Scenario: Delegates to ADK creation

- **WHEN** the shared service creates a transport request with task
- **THEN** creation is performed through `AdkTransportRequest.create` and its
  typed `useraction=newrequest` contract rather than a service-local XML body

#### Scenario: Transport agnostic service boundary

- **WHEN** the shared service implementation is inspected
- **THEN** it contains no commander dependency, process exit, interactive
  prompt, or user-facing console output

### Requirement: Created model is reloaded and verified

The shared service SHALL reload or inspect the created transport model after
creation and verify that at least one initial modifiable task exists. When an
owner is explicitly supplied, it SHALL verify that an initial modifiable task
is owned by that SAP user. Verification failure SHALL surface as an error
rather than returning unverified success.

#### Scenario: Initial task verified

- **GIVEN** creation succeeds and the reloaded request contains a modifiable
  initial task
- **WHEN** the service returns
- **THEN** the result includes that task in the canonical task list

#### Scenario: Explicit owner verified

- **GIVEN** explicit owner `JOHN.DOE`
- **WHEN** the reloaded request has no modifiable initial task owned by
  `JOHN.DOE`
- **THEN** the service rejects verification and does not return a success
  payload

#### Scenario: Missing initial task rejected

- **WHEN** the reloaded created request has no modifiable task
- **THEN** the service rejects creation verification

### Requirement: Shared service rejects unsafe blank or malformed creation input

Before delegating to ADK operations, the shared service SHALL reject a blank
description. When optional `target`, `project`, or `owner` is explicitly
supplied as whitespace-only input, the service SHALL reject it rather than
silently omitting the caller's value. An explicit owner SHALL satisfy the
shared SAP owner-token predicate before ADK invocation.

#### Scenario: Blank optional owner is not treated as omitted

- **WHEN** owner is explicitly supplied as whitespace-only input
- **THEN** the service rejects before ADK creation instead of falling back to
  current-user owner resolution

#### Scenario: Malformed explicit owner rejected

- **WHEN** owner is a wildcard, comma-separated value, or dotted token with
  leading, trailing, or consecutive dots
- **THEN** the service rejects before ADK creation

#### Scenario: Blank target or project rejected

- **WHEN** target or project is explicitly supplied as whitespace-only input
- **THEN** the service rejects before ADK creation

### Requirement: Canonical CLI-compatible result shape

The shared service SHALL return exactly the existing canonical CLI JSON shape:
top-level `transport`, `description`, `type`, `target`, `owner`, `status`, and
`tasks`; each task entry SHALL contain `number` and `owner`. It SHALL NOT add
facade-specific fields, nested diagnostics, verification metadata, or extra
transport-management data.

#### Scenario: Exact keys and task entries

- **WHEN** creation verification succeeds
- **THEN** the result top-level keys are exactly `transport`, `description`,
  `type`, `target`, `owner`, `status`, and `tasks`, and every task entry has
  exactly `number` and `owner`

#### Scenario: Compatibility values preserved

- **WHEN** the service maps the ADK model into the result
- **THEN** `status` remains the existing human-readable status text and `type`
  remains the existing CLI/ADK model value for compatibility rather than being
  redefined by the facade

### Requirement: Owner omission preserves current-user behavior

When owner is omitted, the shared service SHALL preserve
`AdkTransportRequest.create`'s existing current-user resolution behavior. It
SHALL NOT invent an owner, default to wildcard, or require an explicit owner
for the composite operation.

#### Scenario: Owner omitted

- **WHEN** the service input omits owner
- **THEN** ADK resolves the current SAP user according to its existing typed
  metadata path before creation
