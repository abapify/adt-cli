## ADDED Requirements

### Requirement: Inspect-current has exact read inventory control

The write-safety inventory SHALL contain a source-backed read control binding
for `sap_transport` action `inspect_current`. The entry SHALL classify the
action as read with mutation kind `none` and no mutating side effects. This
entry SHALL NOT alter enforcement for mutating CTS operations or any other
facade action.

#### Scenario: Read-only default admits inspect-current

- **GIVEN** the default MCP write-safety posture that permits reads but not
  writes
- **WHEN** a valid `sap_transport` action `inspect_current` is evaluated
- **THEN** the exact inventory binding classifies it as read and the invocation
  is not denied merely because write safety is enabled

#### Scenario: Discovered transport is not fabricated as input evidence

- **WHEN** write-safety invocation construction evaluates `inspect_current`
- **THEN** it does not fabricate a caller-supplied transport selector because
  the action consumes none before execution

#### Scenario: Missing or unknown transport action is not silently read-shaped

- **WHEN** a `sap_transport` invocation lacks a valid exact action binding
- **THEN** policy evaluation does not use a transport facade read inventory
  entry and existing validation or unknown-operation policy determines the
  outcome

#### Scenario: Mutating transport inventory remains separate

- **WHEN** a mutating CTS operation is evaluated
- **THEN** its existing transport-mutation inventory entry and write gate
  remain unchanged and no transport facade read control applies to it
