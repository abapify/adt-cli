# adt-mcp Specification Delta

## ADDED Requirements

### Requirement: Partial Administration Facade Action Surface

The opt-in `sap_admin` facade SHALL include exactly two typed gCTS delete/commit actions, `gcts_delete_repo` and `gcts_commit`, in addition to the previously implemented administration actions. Coarse `gcts`, repository push, branch delete, every other mutating gCTS action, and generic `operation`/`parameters` dispatch SHALL remain unimplemented and SHALL fail closed.

#### Scenario: Typed delete and commit are the only added mutations

- **WHEN** the facade action catalog is inspected
- **THEN** `gcts_delete_repo` and `gcts_commit` are present
- **AND** coarse `gcts`, repository push, branch delete, other mutating gCTS actions, and generic operation dispatch remain absent or fail closed

#### Scenario: Unknown mutation fails closed

- **WHEN** `sap_admin` receives coarse `gcts` or another unimplemented mutating gCTS action name
- **THEN** write-safety and scope/destination classification treat it as write/unknown and do not admit execution

### Requirement: Partial Administration Facade Exact Delegation

For inputs valid under the stricter facade contract, the two typed actions SHALL invoke only the exact shared operations extracted from the fine-grained implementations. They SHALL preserve exact endpoint behavior, output JSON, endpoint ordering, success serialization, and each exact compatibility error prefix.

#### Scenario: Delete aliases the exact shared operation

- **WHEN** `sap_admin` executes valid `gcts_delete_repo` input
- **THEN** it calls `client.adt.gcts.repository.delete(rid)` through the same shared implementation as the fine-grained tool
- **AND** output is the full response exactly matching the fine-grained tool
- **AND** the endpoint is exactly `DELETE /sap/bc/cts_abapvcs/repository/<rid>`

#### Scenario: Commit aliases the exact shared operation

- **WHEN** `sap_admin` executes valid `gcts_commit` input
- **THEN** it calls `client.adt.gcts.commits.commit(rid, body)` through the same shared implementation as the fine-grained tool
- **AND** output is the full response exactly matching the fine-grained tool
- **AND** the endpoint is exactly `POST /sap/bc/cts_abapvcs/repository/<rid>/commit`
- **AND** truthy `corrnr` produces exactly `[{ object: corrnr, type: 'TRANSPORT' }]`, otherwise objects is exactly `[{ object: (devc ?? rid).toUpperCase(), type: 'FULL_PACKAGE' }]`
- **AND** the default message is `Transport <corrnr>` with truthy corrnr or `Export package <(devc ?? rid).toUpperCase()>` otherwise
- **AND** body is `message: args.message ?? defaultMsg`, `autoPush: 'true'`, `objects`, and `description` only when truthy

#### Scenario: Compatibility error prefixes are preserved

- **WHEN** either shared operation fails after validation
- **THEN** facade output uses the exact prefix `gcts_delete_repo failed:` or `gcts_commit failed:` matching the fine-grained tool

### Requirement: Partial Administration Facade Strict Validation

Delete SHALL require non-empty `rid`. Commit SHALL require non-empty `rid` and SHALL accept optional non-empty `message`, `description`, `corrnr`, and `devc`; `corrnr` and `devc` SHALL be mutually exclusive. Invalid fields SHALL be rejected before client resolution or SAP I/O.

#### Scenario: Missing or empty required input is rejected before client resolution

- **WHEN** either action is missing `rid` or `rid` is empty
- **THEN** validation rejects the call before a client factory or SAP endpoint is invoked

#### Scenario: Empty optional input is rejected before client resolution

- **WHEN** commit includes empty optional `message`, `description`, `corrnr`, or `devc`
- **THEN** validation rejects the call before a client factory or SAP endpoint is invoked
- **AND** the empty string is not silently treated as absent by the facade

#### Scenario: corrnr and devc are rejected together before client resolution

- **WHEN** commit includes both `corrnr` and `devc`
- **THEN** validation rejects the call before a client factory or SAP endpoint is invoked

#### Scenario: Cross-action and unknown fields are rejected before client resolution

- **WHEN** delete or commit includes another action's fields, a raw URI field, unrelated branch/config/repository-create/pull fields, generic control fields, or an unknown field
- **THEN** validation rejects the call before a client factory or SAP endpoint is invoked

### Requirement: Partial Administration Facade Scope Classification

`gcts_delete_repo` and `gcts_commit` SHALL classify as write operations. Read-only destination authority SHALL NOT admit them, and write authority/projections SHALL include them exactly. Unknown or coarse mutation actions SHALL fail closed as write/unknown without bypassing destination admission, audit recording, write-safety, or scoped execution.

#### Scenario: Read-only authority excludes delete and commit

- **WHEN** a projected read-only `sap_admin` schema or authority is evaluated
- **THEN** `gcts_delete_repo` and `gcts_commit` are not admitted

#### Scenario: Write authority includes delete and commit

- **WHEN** a projected write-enabled `sap_admin` schema or authority is evaluated
- **THEN** `gcts_delete_repo` and `gcts_commit` are included exactly once in the action enum

#### Scenario: Wrong destination is denied before write-safety

- **WHEN** delete or commit targets a destination outside admitted authority
- **THEN** destination/scope admission denies execution before write-safety or SAP I/O

### Requirement: Synthetic and Mock Evidence Boundary

gCTS delete/commit facade evidence SHALL use synthetic or mock-backed fixtures only. No live SAP validation SHALL be claimed, no CLI command SHALL be added for this facade slice, and static/idempotent mock delete behavior SHALL NOT be represented as stateful deletion proof.

#### Scenario: Mock parity evidence only

- **WHEN** parity evidence is reported
- **THEN** it identifies the shared mock/no-live/static-idempotent boundary and does not claim live SAP, real git, or stateful deletion validation
- **AND** it uses existing canonical CLI commands `gcts repo delete` and `gcts commit`
- **AND** facade evidence compares exact fine-grained MCP output for both actions
