## ADDED Requirements

### Requirement: Navigation facade actions have exact inventory controls

The write-safety inventory SHALL contain source-backed read control entries for
every implemented `sap_navigate` action: `definition`, `references`, `callers`,
`callees`, `impact`, and `type_hierarchy`. MCP invocation construction SHALL
pass the facade action as exact policy evidence. These entries SHALL classify
navigation actions as read-only without changing write, activation, transport,
destructive, external-side-effect, or unknown-operation enforcement for any
other operation.

#### Scenario: Read-only default admits navigation facade reads

- **GIVEN** the default MCP write-safety posture that permits reads but not
  writes
- **WHEN** a valid `sap_navigate` action is evaluated
- **THEN** the exact inventory binding classifies it as read-only and no write
  opt-in is required

#### Scenario: Missing or unknown navigation action is not silently read-shaped

- **WHEN** a `sap_navigate` invocation lacks a valid exact action binding
- **THEN** policy evaluation does not use a navigation read inventory entry and
  existing validation or unknown-operation policy determines the outcome

#### Scenario: Write enforcement is unchanged

- **WHEN** any existing mutating operation is evaluated
- **THEN** its inventory match, risk gates, scope restrictions, and explicit
  write opt-in requirements are unchanged by the navigation read controls
