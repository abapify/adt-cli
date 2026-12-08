## ADDED Requirements

### Requirement: One shared transport update mutation exists

`CtsTransportLifecycleService.update` SHALL be the single shared mutation
implementation for canonical CLI `adt cts tr set`, fine-grained MCP
`cts_update_transport`, and facade `sap_transport/update`. It SHALL normalize
the transport, require and validate at least one supported update field,
perform the ADK update, and return the canonical sparse result. Owner updates
SHALL NOT be implemented.

#### Scenario: Shared service performs one ADK mutation

- **WHEN** update receives a valid transport and one or more supported update
  fields
- **THEN** it loads the transport and invokes exactly one ADK update with only
  the caller-supplied update fields

#### Scenario: Missing update fields fail before loading

- **WHEN** update receives no description, target, or project
- **THEN** it rejects before loading the transport or performing SAP I/O

#### Scenario: Blank or padded values fail before loading

- **WHEN** any supplied update field is blank or has leading/trailing
  whitespace
- **THEN** it rejects before loading the transport or performing SAP I/O

#### Scenario: Canonical result shape is sparse

- **WHEN** update succeeds with a subset of supported fields
- **THEN** the result is exactly `{status:'updated', transport, ...supplied
fields}` and omits optional fields the caller did not supply

### Requirement: Update uses typed contract and schema serialization

The transport update body SHALL be represented by typed contracts/schemas. A
narrow update-body schema MAY delegate serialization to the generated
transport-management schema, but implementation code SHALL NOT copy manual XML
string construction into `adt-services` or the MCP adapter. The typed PUT
contract SHALL represent the `lockHandle` query parameter explicitly. No
low-level endpoint bypass SHALL be used because the contract layer can
represent both body and query.

#### Scenario: Typed body contains supported mutable metadata

- **WHEN** the update schema serializes a body with description, target, or
  CTS project
- **THEN** the generated XML contains the corresponding typed transport
  management request attributes without hand-built XML strings

#### Scenario: Lock handle is part of the typed contract

- **WHEN** ADK performs the transport update PUT
- **THEN** the typed contract invocation includes the active lock handle as a
  query parameter rather than an untyped raw URL concatenation

### Requirement: ADK lock propagation and release are regression-tested

The ADK transport update SHALL propagate the lock handle acquired by the
existing `@requiresLock()` decorator to the PUT request and SHALL release the
lock through the decorator's finally-equivalent path. Mock/fixture regression
coverage SHALL prove lock-handle propagation when the harness can observe it.

#### Scenario: Lock precedes update and unlock follows it

- **WHEN** shared update executes against the resettable mock fixture server
- **THEN** observed requests show transport lock acquisition before the PUT and
  unlock after the PUT

#### Scenario: PUT and unlock use the same handle

- **WHEN** the mock fixture server records a successful update
- **THEN** the PUT `lockHandle` query value is present and matches the handle
  used by the subsequent unlock request

#### Scenario: Missing or mismatched lock is denied by fixture protocol

- **WHEN** a transport metadata PUT lacks the active lock handle
- **THEN** the mock fixture server rejects it rather than treating an unlocked
  update as valid SAP evidence

### Requirement: Replacement metadata is refreshed under the lock

After lock acquisition and before replacement-body construction, ADK SHALL
refresh the transport metadata so sibling values carried forward into the PUT
are current under the lock rather than stale pre-lock reads.

#### Scenario: Metadata is refreshed under the lock

- **WHEN** shared update executes against the resettable mock fixture server
- **THEN** observed requests show transport lock acquisition, then a transport
  metadata read, then the PUT, then unlock

### Requirement: PUT metadata replacement does not clear sibling fields

Because the ADT update endpoint is a PUT for mutable transport-header metadata,
the ADK update SHALL carry forward post-lock refreshed `desc`, `target`, and
`cts_project` values for fields the caller did not change. This compatibility
decision SHALL be documented as fixture-backed design intent, not live SAP
validation.

#### Scenario: One-field update preserves siblings in request body

- **WHEN** a caller updates only the description of a loaded transport with
  existing target or project metadata
- **THEN** the typed PUT body carries forward those loaded sibling values
  rather than emitting empty replacement attributes

### Requirement: Update evidence remains fixture-scoped

Shared-service, CLI, and MCP evidence for update SHALL be limited to unit
tests, resettable mock fixtures, typed contract tests, and static registration
unless separately validated. It SHALL NOT be represented as live SAP or BTP
validation.

#### Scenario: Documentation and benchmark evidence boundary

- **WHEN** update implementation evidence is reported
- **THEN** it identifies mock/fixture/static-registration evidence and does not
  claim live SAP/BTP validation
