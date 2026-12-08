## ADDED Requirements

### Requirement: Activation facade actions have exact inventory controls

The write-safety inventory SHALL contain source-backed activation controls for
every implemented `sap_activate` action: `object`, `objects`, and `package`.
These entries SHALL classify the facade actions as activation risk with
mutation kind activate without changing unrelated enforcement semantics.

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

### Requirement: Activation facade selector evidence is action-consumed

MCP invocation construction SHALL pass the facade action as exact policy
evidence and SHALL use only object, batch-object, and package selectors that
the selected facade action consumes.

#### Scenario: Batch policy evidence preserves every object

- **WHEN** the `objects` facade action is evaluated
- **THEN** write-safety invocation expansion evaluates every supplied object
  type/name rather than reducing the batch to only its first object

#### Scenario: Unused facade selectors are not policy evidence

- **WHEN** a `sap_activate` call supplies an object selector not consumed by
  `package` activation or a package selector not consumed by object activation
- **THEN** write-safety evaluation ignores that unused selector and fails
  closed when the applicable configured scope lacks truthful context

### Requirement: Activation policy uses runtime-normalized object types

Qualified activation object types SHALL be evaluated fail-closed both as the
exact supplied spelling and as the runtime-normalized base type used by object
URI resolution.

#### Scenario: Qualified activation types cannot escape base-type restrictions

- **WHEN** object or batch activation uses a qualified object type whose URI
  resolution normalizes to a base object type
- **THEN** policy evaluation applies restrictions to the runtime-normalized
  base type as well as the exact supplied spelling

#### Scenario: Fine-grained activation keeps shared enforcement semantics

- **WHEN** fine-grained `activate_object` or `activate_package` is evaluated
- **THEN** its inventory match, activation risk gate, scope restrictions,
  audit, explicit write opt-in requirements, and runtime-normalized activation
  type evaluation use the same shared write-safety semantics as the facade
