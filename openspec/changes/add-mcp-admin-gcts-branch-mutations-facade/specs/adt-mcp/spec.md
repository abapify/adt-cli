# adt-mcp Specification Delta

## ADDED Requirements

### Requirement: Partial Administration Facade Action Surface

The opt-in `sap_admin` facade SHALL include exactly three typed gCTS branch mutation actions, `gcts_create_branch`, `gcts_checkout_branch`, and `gcts_switch_branch`, in addition to the previously implemented administration actions. Coarse `gcts`, branch delete, repository create/clone/delete/pull/push, commit, every other mutating gCTS action, and generic `operation`/`parameters` dispatch SHALL remain unimplemented and SHALL fail closed.

#### Scenario: Typed branch mutation actions are the only added gCTS mutations

- **WHEN** the facade action catalog is inspected
- **THEN** `gcts_create_branch`, `gcts_checkout_branch`, and `gcts_switch_branch` are present
- **AND** coarse `gcts`, branch delete, repository mutations, commit, other mutating gCTS actions, and generic operation dispatch remain absent or fail closed

#### Scenario: Unknown mutation fails closed

- **WHEN** `sap_admin` receives coarse `gcts` or another unimplemented mutating gCTS action name
- **THEN** write-safety and scope/destination classification treat it as write/unknown and do not admit execution

### Requirement: Partial Administration Facade Exact Delegation

For inputs valid under the stricter facade contract, the three typed gCTS branch mutation actions SHALL invoke only the exact shared operations extracted from the fine-grained implementations. They SHALL preserve exact endpoint behavior, output JSON, endpoint ordering, success serialization, and each exact compatibility error prefix. No additional endpoint calls SHALL occur beyond preserved `currentBranch` auto-detection.

#### Scenario: Create aliases the exact shared operation

- **WHEN** `sap_admin` executes valid `gcts_create_branch` input
- **THEN** it calls the same shared implementation as fine-grained `gcts_create_branch`
- **AND** output, POST endpoint, and request body exactly match the fine-grained tool

#### Scenario: Checkout aliases the exact shared operation

- **WHEN** `sap_admin` executes valid `gcts_checkout_branch` input
- **THEN** it calls the same shared implementation as fine-grained `gcts_checkout_branch`
- **AND** output and endpoint/query behavior exactly match the fine-grained tool

#### Scenario: Switch aliases the exact shared operation

- **WHEN** `sap_admin` executes valid `gcts_switch_branch` input
- **THEN** it calls the same shared implementation as fine-grained `gcts_switch_branch`
- **AND** output and endpoint/query behavior exactly match the fine-grained tool

#### Scenario: Auto-detection is fail-closed for repository-read errors

- **WHEN** checkout or switch omits `currentBranch`
- **THEN** the shared operation reads the repository first, uses non-empty `result.branch` when present, and falls back to `main` only when the branch field is missing or empty
- **WHEN** repository reading fails
- **THEN** the error is propagated through the exact operation error prefix and no checkout or switch mutation endpoint is invoked
- **WHEN** checkout or switch provides non-empty `currentBranch`
- **THEN** the repository auto-detection read is avoided

### Requirement: Partial Administration Facade Strict Validation

Create SHALL require non-empty `rid`/`name`; checkout SHALL require non-empty `rid`/`branch`; switch SHALL require non-empty `rid`/`target`. Checkout/switch SHALL accept optional non-empty `currentBranch`. Malformed, unknown, cross-action, raw URI, unrelated mutation, and generic control fields SHALL be rejected before client resolution or SAP I/O. Fine-grained schemas remain compatibility schemas; both MCP surfaces share hardened execution.

#### Scenario: Missing or empty required input is rejected before client resolution

- **WHEN** any typed branch mutation is missing a required field or a required string is empty
- **THEN** validation rejects the call before a client factory or SAP endpoint is invoked

#### Scenario: Empty optional currentBranch is rejected before client resolution

- **WHEN** checkout or switch includes empty `currentBranch`
- **THEN** validation rejects the call before a client factory or SAP endpoint is invoked
- **AND** the empty string is not silently treated as absent by the facade

#### Scenario: Cross-action and unknown fields are rejected before client resolution

- **WHEN** a typed branch mutation includes another action's fields, a raw URI field, unrelated gCTS/mutation fields, generic control fields, or an unknown field
- **THEN** validation rejects the call before a client factory or SAP endpoint is invoked

### Requirement: Partial Administration Facade Scope Classification

`gcts_create_branch`, `gcts_checkout_branch`, and `gcts_switch_branch` SHALL classify as write operations. Read-only destination authority SHALL NOT admit them, and write authority/projections SHALL include them exactly.

#### Scenario: Read-only authority excludes typed branch mutations

- **WHEN** a projected read-only `sap_admin` schema or authority is evaluated
- **THEN** the three typed branch mutation actions are not admitted

#### Scenario: Write authority includes typed branch mutations

- **WHEN** a projected write-enabled `sap_admin` schema or authority is evaluated
- **THEN** the three typed branch mutation actions are included exactly once in the action enum

### Requirement: Synthetic and Mock Evidence Boundary

gCTS branch mutation facade evidence SHALL use synthetic or mock-backed fixtures only. CLI/facade parity evidence SHALL be transitive mock evidence through exact fine-grained equality and existing canonical CLI commands `gcts branch create`, `gcts branch switch`, and `gcts repo checkout`. No live SAP validation SHALL be claimed and no CLI command SHALL be added for this facade slice.

#### Scenario: Mock parity evidence only

- **WHEN** parity evidence is reported
- **THEN** it identifies the shared mock/no-live boundary and does not claim live SAP validation
