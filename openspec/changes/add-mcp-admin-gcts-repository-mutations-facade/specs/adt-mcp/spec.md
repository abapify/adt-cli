# adt-mcp Specification Delta

## ADDED Requirements

### Requirement: Partial Administration Facade Action Surface

The opt-in `sap_admin` facade SHALL include exactly three typed gCTS repository mutation actions, `gcts_create_repo`, `gcts_clone_repo`, and `gcts_pull`, in addition to the previously implemented administration actions. Coarse `gcts`, repository delete/push, branch delete, commit, every other mutating gCTS action, and generic `operation`/`parameters` dispatch SHALL remain unimplemented and SHALL fail closed.

#### Scenario: Typed repository mutation actions are the only added repository mutations

- **WHEN** the facade action catalog is inspected
- **THEN** `gcts_create_repo`, `gcts_clone_repo`, and `gcts_pull` are present
- **AND** coarse `gcts`, repository delete/push, branch delete, commit, other mutating gCTS actions, and generic operation dispatch remain absent or fail closed

#### Scenario: Unknown mutation fails closed

- **WHEN** `sap_admin` receives coarse `gcts` or another unimplemented mutating gCTS action name
- **THEN** write-safety and scope/destination classification treat it as write/unknown and do not admit execution

### Requirement: Partial Administration Facade Exact Delegation

For inputs valid under the stricter facade contract, the three typed gCTS repository mutation actions SHALL invoke only the exact shared operations extracted from the fine-grained implementations. They SHALL preserve exact endpoint behavior, output JSON, endpoint ordering, success serialization, and each exact compatibility error prefix.

#### Scenario: Create aliases the exact shared operation

- **WHEN** `sap_admin` executes valid `gcts_create_repo` input
- **THEN** it calls the same shared implementation as fine-grained `gcts_create_repo`
- **AND** output, POST endpoint, and request body exactly match the fine-grained tool
- **AND** the body uses `repository: rid`, `data.rid/data.name: rid`, nullish `vsid` default `6IT`, `role` default `SOURCE`, `type` default `GITHUB`, `connection: ssl`, and config entries only for truthy `startingFolder`/`vcsToken`
- **AND** output remains `res.repository ?? res.result ?? res`

#### Scenario: Clone aliases the exact shared operation

- **WHEN** `sap_admin` executes valid `gcts_clone_repo` input
- **THEN** it calls `client.adt.gcts.repository.clone(rid)` through the same shared implementation as the fine-grained tool
- **AND** output is the full response exactly matching the fine-grained tool

#### Scenario: Pull aliases the exact shared operation

- **WHEN** `sap_admin` executes valid `gcts_pull` input
- **THEN** it calls `client.adt.gcts.repository.pull(rid)` through the same shared implementation as the fine-grained tool
- **AND** output is the full response exactly matching the fine-grained tool

#### Scenario: Compatibility error prefixes are preserved

- **WHEN** any shared repository operation fails after validation
- **THEN** facade output uses the exact prefix `gcts_create_repo failed:`, `gcts_clone_repo failed:`, or `gcts_pull failed:` matching the fine-grained tool

### Requirement: Partial Administration Facade Strict Validation

Create SHALL require non-empty `rid`/`url`; clone and pull SHALL require non-empty `rid`. Create SHALL accept optional non-empty `vsid`/`startingFolder`/`vcsToken`, optional `role` enum `SOURCE|TARGET`, and optional `type` enum `GITHUB|GIT`. Malformed, unknown, cross-action, raw URI, unrelated mutation, and generic control fields SHALL be rejected before client resolution or SAP I/O. Fine-grained schemas remain compatibility schemas; both MCP surfaces share execution behavior.

#### Scenario: Missing or empty required input is rejected before client resolution

- **WHEN** any typed repository mutation is missing a required field or a required string is empty
- **THEN** validation rejects the call before a client factory or SAP endpoint is invoked

#### Scenario: Empty optional input is rejected before client resolution

- **WHEN** create includes empty optional `vsid`, `startingFolder`, or `vcsToken`
- **THEN** validation rejects the call before a client factory or SAP endpoint is invoked
- **AND** the empty string is not silently treated as absent by the facade

#### Scenario: Invalid enum input is rejected before client resolution

- **WHEN** create includes a `role` outside `SOURCE|TARGET` or a `type` outside `GITHUB|GIT`
- **THEN** validation rejects the call before a client factory or SAP endpoint is invoked

#### Scenario: Cross-action and unknown fields are rejected before client resolution

- **WHEN** a typed repository mutation includes another action's fields, a raw URI field, unrelated branch/config/commit/mutation fields, generic control fields, or an unknown field
- **THEN** validation rejects the call before a client factory or SAP endpoint is invoked

### Requirement: Partial Administration Facade Scope Classification

`gcts_create_repo`, `gcts_clone_repo`, and `gcts_pull` SHALL classify as write operations. Read-only destination authority SHALL NOT admit them, and write authority/projections SHALL include them exactly.

#### Scenario: Read-only authority excludes typed repository mutations

- **WHEN** a projected read-only `sap_admin` schema or authority is evaluated
- **THEN** the three typed repository mutation actions are not admitted

#### Scenario: Write authority includes typed repository mutations

- **WHEN** a projected write-enabled `sap_admin` schema or authority is evaluated
- **THEN** the three typed repository mutation actions are included exactly once in the action enum

#### Scenario: Wrong destination is denied before write-safety

- **WHEN** a typed repository mutation targets a destination outside admitted authority
- **THEN** destination/scope admission denies execution before write-safety or SAP I/O

### Requirement: Synthetic and Mock Evidence Boundary

gCTS repository mutation facade evidence SHALL use synthetic or mock-backed fixtures only. No live SAP validation SHALL be claimed and no CLI command SHALL be added for this facade slice.

#### Scenario: Mock parity evidence only

- **WHEN** parity evidence is reported
- **THEN** it identifies the shared mock/no-live boundary and does not claim live SAP validation
- **AND** it uses existing canonical CLI commands `gcts repo create`, `gcts repo clone`, and `gcts repo pull`
- **AND** clone/pull compare exact public output shapes where both transports expose the same full response
- **AND** create truthfully documents the intentional public-envelope boundary instead of fabricating equality
