## ADDED Requirements

### Requirement: MCP direct registration validates explicit policy at startup

When an embedder uses the public direct MCP tool-registration helper with an explicit write-safety policy, the adapter SHALL resolve and validate that policy before registering the guarded tool surface. When no explicit policy is supplied, the helper SHALL continue to use the existing `MCP_WRITE_SAFETY_*` environment fallback.

#### Scenario: Malformed explicit policy fails before registration completes

- **WHEN** direct MCP tool registration receives an explicit policy containing malformed policy data, such as an unsupported package wildcard
- **THEN** registration fails loudly before the malformed policy can first surface as an invocation-time evaluator error

#### Scenario: Environment fallback remains the no-explicit-policy path

- **WHEN** direct MCP tool registration is called without an explicit policy
- **THEN** the adapter loads and validates the existing MCP write-safety environment configuration instead of silently using a different default

### Requirement: Comma-separated transport expansion has truthful members

For MCP operations whose transport input is comma-separated, write-safety expansion SHALL trim members and discard empty members before evaluating transport scope. Every non-empty member SHALL remain subject to transport deny and positive-scope evaluation. Input containing no non-empty members SHALL NOT bypass evaluation or become a valid empty transport scope.

#### Scenario: Trailing separator does not manufacture missing transport context

- **WHEN** `import_transport` receives `transportNumber` value `DEVK900001,`
- **THEN** write-safety evaluation evaluates the non-empty `DEVK900001` member and does not create an additional invocation with missing transport context for the trailing empty member

#### Scenario: Empty members do not hide a denied member

- **WHEN** a comma-separated transport input contains empty members and a non-empty transport member explicitly denied by policy
- **THEN** evaluation still reaches the denied non-empty member and denies the operation

#### Scenario: Malformed-only input is not a valid empty scope

- **WHEN** a comma-separated transport input contains only empty members
- **THEN** write-safety evaluation preserves the malformed non-empty input as transport evidence rather than treating it as missing context or skipping evaluation, so positive transport scope restrictions fail closed as outside the allow list
