## ADDED Requirements

### Requirement: Read facade actions have exact inventory controls

The write-safety inventory SHALL contain source-backed read control entries for
every `sap_read` and `sap_search` action implemented by the partial MCP facade.
MCP invocation construction SHALL pass the facade action as exact policy
evidence. These entries SHALL classify the facade actions as read-only without
changing write, activation, transport, destructive, external-side-effect, or
unknown-operation enforcement for any other operation.

#### Scenario: Read-only default admits facade reads

- **GIVEN** the default MCP write-safety posture that permits reads but not writes
- **WHEN** a valid `sap_read` or `sap_search` action is evaluated
- **THEN** the exact inventory binding classifies it as read-only and no write
  opt-in is required

#### Scenario: Missing or unknown facade action is not silently read-shaped

- **WHEN** a facade invocation lacks a valid exact action binding
- **THEN** policy evaluation does not use a facade write-safe read inventory
  entry and existing validation or unknown-operation policy determines the
  outcome

#### Scenario: Write enforcement is unchanged

- **WHEN** any existing mutating operation is evaluated
- **THEN** its inventory match, risk gates, scope restrictions, and explicit
  write opt-in requirements are unchanged by the facade read controls
