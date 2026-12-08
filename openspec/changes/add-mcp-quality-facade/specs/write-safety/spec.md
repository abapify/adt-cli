## ADDED Requirements

### Requirement: Quality facade actions have exact inventory controls

The write-safety inventory SHALL contain source-backed read control entries for
every implemented `sap_quality` action: `syntax_check` and `lint`. MCP
invocation construction SHALL pass the facade action as exact policy evidence.
These entries SHALL classify quality facade actions as read-only/none-mutating
without changing write, activation, transport, destructive,
external-side-effect, safe-execute, or unknown-operation enforcement for any
other operation.

#### Scenario: Read-only default admits quality facade reads

- **GIVEN** the default MCP write-safety posture that permits reads but not
  writes
- **WHEN** a valid `sap_quality` action is evaluated
- **THEN** the exact inventory binding classifies it as read-only and no write
  opt-in is required

#### Scenario: Missing or unknown quality action is not silently read-shaped

- **WHEN** a `sap_quality` invocation lacks a valid exact action binding
- **THEN** policy evaluation does not use a quality read inventory entry and
  existing validation or unknown-operation policy determines the outcome

#### Scenario: Safe-execute enforcement is unchanged

- **WHEN** fine-grained `atc_run` or `run_unit_tests` is evaluated
- **THEN** its safe-execute classification, scoped execution requirements,
  resource validation, and authorization semantics are unchanged by the quality
  facade read controls

#### Scenario: Write enforcement is unchanged

- **WHEN** any existing mutating operation is evaluated
- **THEN** its inventory match, risk gates, scope restrictions, and explicit
  write opt-in requirements are unchanged by the quality read controls
