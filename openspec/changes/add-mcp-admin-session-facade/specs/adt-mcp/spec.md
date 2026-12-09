## ADDED Requirements

### Requirement: Administration facade session-control action slice

The server SHALL extend the opt-in partial `sap_admin` facade with exactly the session-control actions `connect` and `disconnect`. The public action enum SHALL be exactly `connect`, `disconnect`, `system_info`, and `discovery` in that order. The facade SHALL remain opt-in for `facade`/`both`; default `full` registration SHALL remain unchanged. Fine-grained `sap_connect` and `sap_disconnect` SHALL remain registered production compatibility tools with unchanged registration and public behavior.

#### Scenario: Exact administration action enum

- **WHEN** a client lists `sap_admin` in facade or both mode without a narrower authorization projection
- **THEN** the public action enum contains exactly `connect`, `disconnect`, `system_info`, and `discovery` in that order

#### Scenario: Fine-grained lifecycle tools remain available

- **WHEN** tools are listed in full or both mode
- **THEN** fine-grained `sap_connect` and `sap_disconnect` remain registered
- **AND** no compatibility behavior is removed or renamed

#### Scenario: Deferred administration actions remain absent

- **WHEN** production `sap_admin` input and implementation are inspected
- **THEN** `gcts`, `rfc`, `flp`, `certificates`, generic `operation`/`parameters`, ancillary-service administration, and all other administration actions remain unimplemented

### Requirement: Session lifecycle uses exact shared operation implementations

Fine-grained `sap_connect` and `sap_disconnect` SHALL be thin registration adapters over shared MCP operation helpers. Facade session actions SHALL delegate to the same helpers for valid inputs without duplicated facade logic. Delegation SHALL preserve exact fine-grained registry/destination ordering, lifecycle decisions, success JSON keys, and covered error prefixes.

#### Scenario: Explicit baseUrl facade connect parity

- **WHEN** fine-grained `sap_connect` and facade `sap_admin/connect` are invoked on equivalent fresh HTTP MCP sessions with the same explicit mock baseUrl credentials
- **THEN** both succeed with semantically identical JSON keys and values except dynamic MCP session ids
- **AND** both report the same resolution source and discovery verification metadata

#### Scenario: Multi-system facade connect parity

- **WHEN** facade `sap_admin/connect` is invoked with a systemId resolvable by server multi-system configuration
- **THEN** it succeeds with the same source and systemId behavior as fine-grained `sap_connect`

#### Scenario: Idempotent reconnect parity

- **WHEN** facade `sap_admin/connect` is repeated on the same MCP session for the same system
- **THEN** it returns the exact idempotent already-connected behavior produced by fine-grained `sap_connect`

#### Scenario: Mismatched system rebind rejection parity

- **WHEN** facade `sap_admin/connect` attempts to rebind an active MCP session to a mismatching systemId
- **THEN** it returns the same refusal semantics as fine-grained `sap_connect` and does not rebind the session

#### Scenario: Cross-target rebind fails closed

- **WHEN** facade or fine-grained connect attempts to rebind an active MCP session across explicit-baseUrl and systemId target modes, or to a different explicit baseUrl
- **THEN** the connect is rejected before rebinding
- **AND** an exact same-target reconnect remains idempotent

#### Scenario: Concurrent connects do not overwrite an active session

- **WHEN** two connect calls for the same MCP session pass the initial empty-registry check and both await asynchronous verification
- **THEN** the operation re-checks the registry after verification before synchronous registration
- **AND** a losing same-target call returns the idempotent already-connected result instead of overwriting the winning session or losing its cleanup handler

#### Scenario: Disconnect active and empty sessions

- **WHEN** facade `sap_admin/disconnect` runs after a successful facade connect
- **THEN** it releases the active session and reports `hadSession: true` with the same contextual shape as fine-grained `sap_disconnect`
- **WHEN** facade `sap_admin/disconnect` runs without an active session
- **THEN** it remains idempotent and reports `ok: true` and `hadSession: false`

#### Scenario: Connect error boundary parity

- **WHEN** facade `sap_admin/connect` receives both `baseUrl` and `systemId`, or runs without an HTTP MCP session
- **THEN** the error text and resolution ordering match the corresponding fine-grained `sap_connect` behavior exactly for that boundary

### Requirement: Administration session input validation is exact and ordered

Facade `connect` SHALL accept only `action` plus connection/session routing fields. Facade `disconnect` SHALL accept only `action` plus optional destination-mode `destination`. Irrelevant connection-selection fields on `disconnect` SHALL be rejected. Existing read-action behavior SHALL remain unchanged. Validation SHALL run before client resolution, destination lease creation, credential resolution, or SAP I/O.

#### Scenario: Connect rejects cross-action fields before resolution

- **WHEN** facade `connect` receives `scope`, `filter`, raw URI fields, or unknown fields
- **THEN** validation returns an error before any client resolution or SAP request

#### Scenario: Disconnect rejects irrelevant connection selection before resolution

- **WHEN** facade `disconnect` receives `baseUrl`, `client`, `username`, `password`, `systemId`, `scope`, `filter`, raw URI fields, or unknown fields
- **THEN** validation returns an error before any client resolution or SAP request
- **AND** the input is not silently stripped or reinterpreted as a session selector

#### Scenario: Valid inputs reach shared behavior unchanged

- **WHEN** facade `connect` or `disconnect` input passes action-specific validation
- **THEN** the shared operation observes the same effective fields as the equivalent fine-grained invocation
- **AND** validation adds no additional endpoint call, registry operation, destination lease, or fabricated metadata

#### Scenario: Strictness is intentional facade hardening

- **WHEN** documentation or specifications describe facade validation
- **THEN** they state that rejection of irrelevant fields is intentional facade hardening rather than compatibility fine-grained permissiveness

### Requirement: Administration facade uses explicit static dispatch

The facade SHALL dispatch only through explicit static branches for `connect`, `disconnect`, `system_info`, and `discovery`. It SHALL NOT use arbitrary dynamic dispatch, endpoint-name interpolation, generic `operation`/`parameters`, or fabricated administration metadata. Facade lifecycle actions SHALL NOT add endpoint calls beyond exact fine-grained behavior.

#### Scenario: Static dispatch only

- **WHEN** the facade implementation is inspected
- **THEN** every implemented action has an explicit static branch and no arbitrary dynamic dispatch mechanism exists

#### Scenario: Shared-service destination ordering is preserved

- **WHEN** destination-mode facade connect or disconnect is invoked
- **THEN** destination admission and write-safety ordering remain governed by the existing scoped execution machinery
- **AND** the shared operation uses the exact destination registry interactions used by the fine-grained tools

### Requirement: HTTP facade session lifecycle evidence

Mock/fixture-backed HTTP integration tests SHALL exercise facade or both surface registration and prove the facade lifecycle. Facade connect SHALL bind a session, facade `system_info` SHALL reuse that bound session without resupplying connection input, and facade disconnect SHALL release it. Tests SHALL compare semantically exact output shapes while permitting dynamic MCP session ids and SHALL NOT fabricate exact equality where reconnect state legitimately differs.

#### Scenario: Facade session bind-use-release chain

- **WHEN** facade connect succeeds against the mock ADT server over HTTP transport
- **THEN** facade system_info without connection input succeeds through the bound session
- **AND** facade disconnect reports release of that session

#### Scenario: Fine-grained versus facade shapes

- **WHEN** equivalent fine-grained and facade lifecycle calls are compared in mock-backed tests
- **THEN** stable output keys and values match while dynamic session ids are compared only for presence/type as appropriate

### Requirement: No CLI counterpart for MCP session lifecycle

`connect` and `disconnect` SHALL be documented as MCP transport/session control-plane lifecycle actions, not CLI operations. This slice SHALL NOT create CLI commands and SHALL NOT fabricate CLI↔MCP parity. HTTP integration behavior tests are the correct parity evidence for fine-grained versus facade MCP surfaces.

#### Scenario: No CLI command is created

- **WHEN** the CLI command tree is inspected after this slice
- **THEN** no new connect or disconnect command is introduced for this MCP lifecycle feature

#### Scenario: Parity evidence boundary is explicit

- **WHEN** documentation or tests describe session lifecycle parity
- **THEN** they compare fine-grained MCP and facade MCP behavior only and do not claim CLI equivalence

### Requirement: Mock-only evidence boundary

All validation for this slice SHALL use unit tests, in-process MCP SDK registration, or mock/fixture-backed servers. The implementation and documentation SHALL NOT claim live SAP/BTP validation.

#### Scenario: No live validation claim

- **WHEN** benchmark, documentation, test, or change artifacts describe validation
- **THEN** they identify mock/fixture/unit evidence and do not claim that a live SAP or BTP system was contacted
