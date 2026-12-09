# adt-mcp Specification Delta

## ADDED Requirements

### Requirement: Fine-grained and Partial Administration Facade Action Surface

The MCP surface SHALL include fine-grained `gcts_push` and `gcts_delete_branch` tools, and the opt-in `sap_admin` facade SHALL include exactly the same typed action names. Coarse `gcts`, all other unimplemented mutating gCTS actions, and generic `operation`/`parameters` dispatch SHALL remain unimplemented and SHALL fail closed.

#### Scenario: Typed actions are the only added gCTS mutations

- **WHEN** the MCP tool catalog and facade action catalog are inspected
- **THEN** `gcts_push` and `gcts_delete_branch` are present exactly once in each relevant surface
- **AND** coarse `gcts`, unlisted mutating gCTS actions, and generic operation dispatch remain absent or fail closed

#### Scenario: Unknown mutation fails closed

- **WHEN** `sap_admin` receives coarse `gcts` or another unimplemented mutating gCTS action name
- **THEN** write-safety and scope/destination classification treat it as write/unknown and do not admit execution

### Requirement: Exact Delegation Through Shared Operations

For inputs valid under each input schema, fine-grained and facade push/branch-delete execution SHALL invoke only the exact shared operations in `gcts-operations.ts`. They SHALL preserve normal session/connection resolution, exact typed contract behavior, full-response output JSON, success serialization, and exact compatibility error prefixes.

#### Scenario: Push aliases the exact shared operation

- **WHEN** either MCP surface executes valid `gcts_push` input
- **THEN** it resolves the client through the normal session/connection path
- **AND** calls exactly `client.adt.gcts.repository.push(rid)`
- **AND** returns full `res` exactly matching the other MCP surface

#### Scenario: Branch delete aliases the exact shared operation

- **WHEN** either MCP surface executes valid `gcts_delete_branch` input
- **THEN** it resolves the client through the normal session/connection path
- **AND** calls exactly `client.adt.gcts.branches.delete(rid, name)`
- **AND** returns full `res` exactly matching the other MCP surface

#### Scenario: Typed endpoints are not hand-constructed

- **WHEN** endpoint evidence is inspected
- **THEN** push uses the typed contract endpoint GET `/sap/bc/cts_abapvcs/repository/<rid>/push`
- **AND** branch delete uses the typed contract endpoint DELETE `/sap/bc/cts_abapvcs/repository/<rid>/branches/<name>`
- **AND** neither surface hand-constructs a URL or bypasses contracts

#### Scenario: Compatibility error prefixes are preserved

- **WHEN** shared push or branch-delete execution fails after validation
- **THEN** output uses exact prefix `gcts_push failed:` or `gcts_delete_branch failed:` respectively on both fine-grained and facade surfaces

### Requirement: gCTS Path Segment Safety

Shared MCP push/branch-delete operations SHALL validate repository and branch path input before client resolution. Typed gCTS contracts SHALL enforce the same path-safety boundary for every caller. Valid repository ids, config keys, and branch path segments SHALL be URI-encoded without encoding branch hierarchy slashes.

#### Scenario: Traversal-like input fails before MCP client resolution

- **WHEN** push or branch delete receives `rid` or `name` containing empty, raw-dot, encoded-dot, or backslash path segments
- **THEN** execution returns the exact operation error prefix before client resolution
- **AND** no SAP request is sent

#### Scenario: Contract paths cannot be redirected by input segments

- **WHEN** any caller constructs a typed gCTS repository, branch, commit, or config path
- **THEN** repository ids are exactly one non-empty path segment
- **AND** branch path segments are non-empty and reject raw or case-insensitive `%2e` dot segments and backslash
- **AND** config keys cannot alter the endpoint hierarchy
- **AND** valid slash-bearing branch names preserve their hierarchy in the typed endpoint path

### Requirement: Partial Administration Facade Strict Validation

Facade push SHALL accept connection/session routing fields plus required non-empty `rid` only. Facade branch delete SHALL accept connection/session routing fields plus required non-empty `rid` and `name` only. Malformed, empty, unknown, cross-action, raw URI, unrelated mutation, and generic control fields SHALL be rejected before client resolution or SAP I/O. Fine-grained schemas remain compatibility schemas requiring strings.

#### Scenario: Missing or empty required input is rejected before client resolution

- **WHEN** either facade action is missing a required field or a required string is empty
- **THEN** validation rejects the call before a client factory or SAP endpoint is invoked

#### Scenario: Cross-action and unknown fields are rejected before client resolution

- **WHEN** either facade action includes another action's fields, a raw URI field, unrelated branch/config/repository/commit fields, generic control fields, or an unknown field
- **THEN** validation rejects the call before a client factory or SAP endpoint is invoked

### Requirement: Partial Administration Facade Scope Classification

`gcts_push` and `gcts_delete_branch` SHALL classify as write operations in the scope catalogue and destination/write-authority projections. Read-only destination authority SHALL NOT admit them.

#### Scenario: Read-only authority excludes typed actions

- **WHEN** a projected read-only `sap_admin` schema or authority is evaluated
- **THEN** `gcts_push` and `gcts_delete_branch` are not admitted

#### Scenario: Write authority includes typed actions

- **WHEN** a projected write-enabled `sap_admin` schema or authority is evaluated
- **THEN** `gcts_push` and `gcts_delete_branch` are included exactly once in the action enum

#### Scenario: Wrong destination is denied before write-safety

- **WHEN** either action targets a destination outside admitted authority
- **THEN** destination/scope admission denies execution before write-safety or SAP I/O

### Requirement: Synthetic and Mock Evidence Boundary

Push and branch-delete evidence SHALL use synthetic or mock-backed fixtures only. No live SAP validation or stateful git validation SHALL be claimed and no CLI command SHALL be added for this facade slice.

#### Scenario: Mock parity evidence only

- **WHEN** parity evidence is reported
- **THEN** it identifies the shared static/idempotent mock and no-live/no-stateful-git boundary
- **AND** it uses existing canonical CLI commands `gcts repo push` and `gcts branch delete`
- **AND** exact output equality is asserted only where the static mock shapes support it
