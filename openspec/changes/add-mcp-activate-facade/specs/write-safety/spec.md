## ADDED Requirements

### Requirement: Activation facade actions have exact inventory controls

The write-safety inventory SHALL contain source-backed activation controls for
every implemented `sap_activate` action: `object`, `objects`, and `package`.
MCP invocation construction SHALL pass the facade action as exact policy
evidence. These entries SHALL classify the facade actions as activation risk
with mutation kind activate without changing write, transport, destructive,
external-side-effect, safe-execute, or unknown-operation enforcement for any
other operation.

#### Scenario: Read-only default denies activation facade mutations

- **GIVEN** the default MCP write-safety posture that permits reads but not
  writes
- **WHEN** a valid `sap_activate` action is evaluated
- **THEN** the exact inventory binding classifies it as activation and the
  invocation is denied before client resolution or SAP I/O

#### Scenario: General write opt-in does not bypass activation risk control

- **GIVEN** ordinary writes are enabled but activation is not enabled
- **WHEN** a valid `sap_activate` action is evaluated
- **THEN** policy evaluation denies it with the activation-not-enabled reason

#### Scenario: Explicit activation and write policy can allow activation

- **GIVEN** ordinary writes and activation are both enabled without additional
  restrictive scopes
- **WHEN** a valid `sap_activate` action is evaluated
- **THEN** policy evaluation allows dispatch subject to the remaining exact
  object, package, transport, audit, and effective-write enforcement

#### Scenario: Missing or unknown activation action is not silently activation-shaped

- **WHEN** a `sap_activate` invocation lacks a valid exact action binding
- **THEN** policy evaluation does not use an activation facade inventory entry
  and existing validation or unknown-operation policy determines the outcome

#### Scenario: Batch policy evidence preserves every object

- **WHEN** the `objects` facade action is evaluated
- **THEN** write-safety invocation expansion evaluates every supplied object
  type/name rather than reducing the batch to only its first object

#### Scenario: Fine-grained activation enforcement is unchanged

- **WHEN** fine-grained `activate_object` or `activate_package` is evaluated
- **THEN** its inventory match, activation risk gate, scope restrictions, audit,
  and explicit write opt-in requirements are unchanged by the facade bindings
