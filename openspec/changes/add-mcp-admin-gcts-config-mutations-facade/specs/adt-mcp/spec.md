# adt-mcp Specification Delta

## ADDED Requirements

### Requirement: Partial Administration Facade Action Surface

The opt-in `sap_admin` facade SHALL include exactly two typed gCTS repository configuration mutation actions, `gcts_config_set` and `gcts_config_unset`, in addition to the previously implemented administration actions. Coarse `gcts`, every other mutating gCTS action, and generic `operation`/`parameters` dispatch SHALL remain unimplemented and SHALL fail closed.

#### Scenario: Typed mutation actions are the only added gCTS mutations

- **WHEN** the facade action catalog is inspected
- **THEN** `gcts_config_set` and `gcts_config_unset` are present
- **AND** coarse `gcts`, other mutating gCTS actions, and generic operation dispatch remain absent or fail closed

#### Scenario: Unknown mutation fails closed

- **WHEN** `sap_admin` receives coarse `gcts` or another unimplemented mutating gCTS action name
- **THEN** write-safety and scope/destination classification treat it as write/unknown and do not admit execution

### Requirement: Partial Administration Facade Exact Delegation

For inputs valid under the stricter facade contract, `sap_admin` `gcts_config_set` and `gcts_config_unset` SHALL invoke only the existing shared `executeGctsConfig` operation with `action` fixed to `set` or `unset`. The facade SHALL preserve exact fine-grained endpoint behavior, output JSON, and `gcts_config failed:` error-prefix behavior and SHALL make no additional endpoint calls.

#### Scenario: Set aliases the exact shared operation

- **WHEN** `sap_admin` executes valid `gcts_config_set` input
- **THEN** it calls the same shared mixed-action implementation as fine-grained `gcts_config` with `action=set`
- **AND** output and endpoint behavior exactly match the fine-grained tool

#### Scenario: Unset aliases the exact shared operation

- **WHEN** `sap_admin` executes valid `gcts_config_unset` input
- **THEN** it calls the same shared mixed-action implementation as fine-grained `gcts_config` with `action=unset`
- **AND** output and endpoint behavior exactly match the fine-grained tool

### Requirement: Partial Administration Facade Strict Validation

`gcts_config_set` SHALL require non-empty `rid`, `key`, and `value`. `gcts_config_unset` SHALL require non-empty `rid` and `key` and SHALL reject `value`. Both actions SHALL reject malformed, unknown, cross-action, raw URI, unrelated mutation, or generic control fields before client resolution or SAP I/O. This facade-only hardening SHALL NOT change fine-grained compatibility behavior.

#### Scenario: Missing or empty required input is rejected before client resolution

- **WHEN** `gcts_config_set` is missing `value` or any required string is empty
- **THEN** validation rejects the call before a client factory or SAP endpoint is invoked

#### Scenario: Unset rejects value before client resolution

- **WHEN** `gcts_config_unset` includes `value`
- **THEN** validation rejects the call before a client factory or SAP endpoint is invoked

#### Scenario: Cross-action and unknown fields are rejected before client resolution

- **WHEN** either action includes another action's fields, a raw URI field, unrelated gCTS/mutation fields, or an unknown field
- **THEN** validation rejects the call before a client factory or SAP endpoint is invoked

### Requirement: Partial Administration Facade Scope Classification

`gcts_config_set` and `gcts_config_unset` SHALL classify as write operations. Read-only destination authority SHALL NOT admit them, and write authority/projections SHALL include them exactly.

#### Scenario: Read-only authority excludes typed config mutations

- **WHEN** a projected read-only `sap_admin` schema or authority is evaluated
- **THEN** `gcts_config_set` and `gcts_config_unset` are not admitted

#### Scenario: Write authority includes typed config mutations

- **WHEN** a projected write-enabled `sap_admin` schema or authority is evaluated
- **THEN** `gcts_config_set` and `gcts_config_unset` are included exactly once in the action enum

### Requirement: Synthetic and Mock Evidence Boundary

gCTS config mutation facade evidence SHALL use synthetic or mock-backed fixtures only. CLI/facade parity evidence SHALL be transitive mock evidence through exact fine-grained equality and existing canonical CLI commands. No live SAP validation SHALL be claimed.

#### Scenario: Mock parity evidence only

- **WHEN** parity evidence is reported
- **THEN** it identifies the shared mock boundary and does not claim live SAP validation
