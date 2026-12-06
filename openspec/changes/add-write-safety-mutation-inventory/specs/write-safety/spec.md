## ADDED Requirements

### Requirement: Shared versioned mutation inventory

The system SHALL provide a versioned machine-readable mutation inventory in the shared service layer for use by a later central write-safety policy evaluator.

#### Scenario: Inventory is self-describing

- **WHEN** a consumer loads the inventory
- **THEN** it exposes a schema version, derivation method, derivation boundary, risk-class vocabulary, and entries

#### Scenario: Shared layer is transport-neutral

- **WHEN** CLI and MCP policy code consume the inventory
- **THEN** both consume the same artifact without depending on each other

### Requirement: Mutating operations carry policy evidence

Every mutating inventory entry SHALL include a stable operation identity, at least one surface binding, a risk class, a mutation kind, object/package/transport relevance when knowable, side effects, confidence, and source evidence.

#### Scenario: Risk vocabulary is closed

- **WHEN** an entry is classified
- **THEN** its risk class is one of `read`, `write`, `activation`, `transport_mutation`, `destructive_delete`, or `external_side_effects`

#### Scenario: Operation identity is stable and unique

- **WHEN** the inventory is validated
- **THEN** entry identifiers are unique, stable machine-readable identifiers and surface bindings are unambiguous

#### Scenario: Evidence remains connected to source

- **WHEN** implementation source moves or is renamed
- **THEN** inventory validation fails rather than silently treating the entry as current

### Requirement: Inventory derivation is checked but honestly bounded

The inventory SHALL be guarded against actual MCP tool registration, the existing MCP operation-class catalogue, and the built-in CLI command tree. It SHALL document dynamic-discovery boundaries and SHALL NOT claim exhaustive coverage of configurable plugins or direct low-level SDK/REST callers.

#### Scenario: New MCP mutation lacks inventory coverage

- **WHEN** a registered MCP tool is classified as `write` or `safe_execute` but has no mutating inventory binding
- **THEN** validation fails

#### Scenario: New built-in CLI mutation lacks inventory coverage

- **WHEN** the built-in Commander tree gains a terminal command whose shape indicates mutation, execution, deletion, activation, transport mutation, or local state mutation
- **THEN** validation fails until the command is inventoried or explicitly classified as read-only

#### Scenario: Dynamic plugin appears

- **WHEN** a command is supplied only by user-configured dynamic plugin loading
- **THEN** the inventory identifies it as outside the static derivation boundary rather than claiming it was enumerated

### Requirement: Inventory does not enforce policy

This contract SHALL be evidence input only. It SHALL NOT change CLI behavior, MCP dispatch, scope enforcement, SAP requests, or local filesystem behavior by itself.

#### Scenario: Runtime behavior remains unchanged

- **WHEN** the inventory artifact is added
- **THEN** existing commands and tools execute with the same behavior as before unless a later policy-evaluator change explicitly consumes the artifact

### Requirement: Important mutation families are represented

The inventory SHALL cover representative and high-risk mutation families needed by the first policy evaluator: source create/write/update, activation, transport create/update/release/reassign/delete/task creation, object/package deletion, certificate deletion, changesets, checkin, arbitrary ABAP/RFC execution, ATC and unit-test execution, gCTS mutations, workspace/file materialization, session/lock mutation, and generic dynamic REST escape hatches where present.

#### Scenario: Source write is classified

- **WHEN** the inventory is queried for MCP `update_source` or CLI `source put`
- **THEN** a source-backed `write` entry is returned with object and transport relevance

#### Scenario: Activation is classified

- **WHEN** the inventory is queried for MCP `activate_object` or a built-in CLI object activation command
- **THEN** an `activation` entry is returned

#### Scenario: Transport mutation is classified

- **WHEN** the inventory is queried for transport create, update, release, reassign, delete, or task creation surfaces
- **THEN** transport-aware entries are returned with destructive deletes distinguished from non-destructive transport mutation

#### Scenario: External execution is classified

- **WHEN** the inventory is queried for ATC, unit-test, arbitrary ABAP, or RFC execution surfaces
- **THEN** `external_side_effects` entries are returned
