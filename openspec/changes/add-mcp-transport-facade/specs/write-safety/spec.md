## ADDED Requirements

### Requirement: Transport facade actions have exact read inventory controls

The write-safety inventory SHALL contain source-backed read controls for every
implemented `sap_transport` action: `list`, `inspect`, `objects`, and
`metadata`. These entries SHALL classify the facade actions as read with no
mutation kind without changing unrelated enforcement semantics.

#### Scenario: Read-only default permits transport facade inspection

- **GIVEN** the default MCP write-safety posture that permits reads but not
  writes
- **WHEN** a valid `sap_transport` action is evaluated
- **THEN** the exact inventory binding classifies it as read and the invocation
  is not denied merely because write safety is enabled

#### Scenario: Mutating transport inventory remains separate

- **WHEN** a mutating CTS operation is evaluated
- **THEN** its existing transport-mutation inventory entry and write gate
  remain unchanged and no transport facade read control applies to it

#### Scenario: Missing or unknown transport action is not silently read-shaped

- **WHEN** a `sap_transport` invocation lacks a valid exact action binding
- **THEN** policy evaluation does not use a transport facade read inventory
  entry and existing validation or unknown-operation policy determines the
  outcome

### Requirement: Transport facade selector evidence is action-consumed

MCP invocation construction SHALL pass the facade action as exact policy
evidence and SHALL use only transport selectors that the selected facade
action consumes.

#### Scenario: Direct transport evidence is preserved for inspection

- **WHEN** `inspect`, `objects`, or `metadata` is evaluated with a transport
  number
- **THEN** write-safety invocation construction carries that transport as
  direct-input policy evidence

#### Scenario: List carries no transport evidence

- **WHEN** `list` is evaluated
- **THEN** write-safety invocation construction does not infer a transport
  request because the action consumes none

#### Scenario: Unused facade selectors are not policy evidence

- **WHEN** a `sap_transport` call supplies a selector not consumed by the
  selected action
- **THEN** validation rejects it before dispatch and write-safety evaluation
  does not treat that unused selector as proof of scope compliance
