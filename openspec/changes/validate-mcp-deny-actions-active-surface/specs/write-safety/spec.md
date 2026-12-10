## ADDED Requirements

### Requirement: MCP deny-action operation identity must be served by the active surface

Production MCP composition SHALL fail closed before serving when any exact `denyActions` operation identity is catalogued but cannot be served by the resolved active `MCP_TOOL_SURFACE`. Validation SHALL reuse the shared deny-action parser, run after static MCP catalogue validation, and leave action-qualified validation unchanged once the operation itself is served.

#### Scenario: Fine-grained operation is invalid for facade surface

- **WHEN** production MCP composition uses the `facade` surface
- **AND** `denyActions` contains `delete_object`
- **THEN** startup or server construction fails closed before serving
- **AND** the error identifies rule `delete_object`, operation `delete_object`, and active surface `facade`
- **AND** the error directs the operator to remove the rule or select a surface that serves `delete_object`

#### Scenario: Facade-qualified action is invalid for full surface

- **WHEN** production MCP composition uses the `full` surface
- **AND** `denyActions` contains `sap_write.delete_object`
- **THEN** startup or server construction fails closed before serving
- **AND** the error identifies rule `sap_write.delete_object`, operation `sap_write`, and active surface `full`
- **AND** the error directs the operator to remove the rule or select a surface that serves `sap_write`

#### Scenario: Exact facade and fine-grained identities are valid for both surface

- **WHEN** production MCP composition uses the `both` surface
- **AND** `denyActions` contains `delete_object` and `sap_write.delete_object`
- **THEN** active-surface validation accepts both exact identities
- **AND** facade/fine-grained identity semantics remain distinct

#### Scenario: Action matching remains unchanged on a served operation

- **WHEN** production MCP composition uses a surface that serves `sap_write`
- **AND** `denyActions` contains `sap_write.delete_object`
- **THEN** catalogue validation still requires `delete_object` to be a declared `sap_write` action
- **AND** direct invocation enforcement and discovery projection continue to use the unchanged exact action semantics

### Requirement: MCP surface membership is exact and centralized

Canonical facade operations are `sap_admin`, `sap_read`, `sap_search`, `sap_navigate`, `sap_quality`, `sap_activate`, `sap_write`, and `sap_transport`. The `facade` surface serves only those identities, `full` serves fine-grained identities only, and `both` serves their union. Membership SHALL be implemented through one central seam.

#### Scenario: Membership boundary is exact

- **WHEN** surface membership is evaluated for `facade`, `full`, or `both`
- **THEN** canonical facade operations and fine-grained operations remain distinct exact identities
- **AND** `both` contains exactly the union of the other two surfaces

### Requirement: Active-surface validation occurs at supported production composition boundaries

Canonical `createMcpServer`, direct `registerTools`, and HTTP listener startup SHALL validate the resolved policy/surface pair before registration or serving. Environment-loaded and explicit-policy inputs SHALL follow the same contract. HTTP session construction revalidation SHALL be deterministic and idempotent.

#### Scenario: Canonical server construction rejects an unserved exact identity

- **WHEN** `createMcpServer` resolves a deny rule whose operation is absent from its selected surface
- **THEN** construction throws before tool registration mutates the server
- **AND** no MCP session can be served with that configuration

#### Scenario: Direct registration rejects before mutating the server

- **WHEN** direct `registerTools` composition receives a deny rule whose operation is absent from its selected surface
- **THEN** it throws before registering ADT tools into the target server

#### Scenario: HTTP listener startup rejects before serving

- **WHEN** HTTP listener options or environment resolve to a deny rule whose operation is absent from the listener's selected surface
- **THEN** listener startup throws before the HTTP handler can serve MCP requests
- **AND** explicit-policy and environment-loaded paths produce equivalent validation outcomes for the same resolved pair

#### Scenario: Valid control starts successfully

- **WHEN** a deny rule names an operation served by the active surface
- **THEN** canonical construction, direct registration, and HTTP startup remain able to initialize using static/in-memory evidence

### Requirement: Low-level writeSafetyServer composition does not invent a surface

The low-level direct `writeSafetyServer` wrapper has no tool-surface parameter and SHALL NOT fabricate one for active-surface validation. Documentation SHALL state that active-surface validation belongs to supported production registration/server composition boundaries, or to an embedder's explicit validation against its actual registry when intentionally composing low-level primitives.

#### Scenario: Operator reads low-level composition guidance

- **WHEN** an operator or embedder reads MCP write-safety composition documentation
- **THEN** it distinguishes low-level `writeSafetyServer` from supported production `createMcpServer`, direct `registerTools`, and HTTP startup composition
- **AND** it does not describe unserved catalogued operations as valid production discovery no-ops
