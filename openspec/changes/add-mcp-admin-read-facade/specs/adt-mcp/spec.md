## ADDED Requirements

### Requirement: Opt-in partial read-only administration facade

The server SHALL implement `sap_admin` as an experimental opt-in partial read-only administration facade whose public action enum is exactly `system_info` and `discovery` in that order. The facade SHALL be registered only for `facade`/`both`, SHALL remain absent from default `full`, and SHALL NOT remove or alter fine-grained `system_info`, fine-grained `discovery`, or compatibility `sap_read/system_info`.

#### Scenario: Exact administration action enum

- **WHEN** a client lists `sap_admin` in facade or both mode without a narrower authorization projection
- **THEN** the public action enum contains exactly `system_info` and `discovery` in that order

#### Scenario: Facade surface is opt-in

- **WHEN** tools are listed in the default `full` mode
- **THEN** `sap_admin` is absent
- **WHEN** tools are listed in facade or both mode
- **THEN** `sap_admin` is present

#### Scenario: Unimplemented administration actions are absent

- **WHEN** a client inspects the production `sap_admin` action enum
- **THEN** `connect`, `disconnect`, `gcts`, `rfc`, `flp`, `certificates`, and generic `operation`/`parameters` are not exposed as implemented behavior

### Requirement: Administration facade reuses exact fine-grained read behavior

Facade `system_info` SHALL delegate to the exact shared `executeSystemInfoRead` implementation used by fine-grained `system_info` and compatibility `sap_read/system_info`. Facade `discovery` SHALL delegate to the exact shared discovery read operation used by fine-grained `discovery`. The fine-grained tools SHALL remain thin adapters over those shared implementations with unchanged success JSON, filtering, output-shape distinction, and error prefixes.

#### Scenario: System info default output parity

- **WHEN** fine-grained `system_info` and facade `sap_admin` action `system_info` are invoked with equivalent connection input and no explicit scope
- **THEN** both return the same JSON payload containing the default `both` scope result

#### Scenario: System info explicit scope output parity

- **WHEN** fine-grained `system_info` and facade `sap_admin` action `system_info` are invoked with scope `system`
- **THEN** both return the same JSON payload containing system information and no session member

#### Scenario: Discovery unfiltered output parity

- **WHEN** fine-grained `discovery` and facade `sap_admin` action `discovery` are invoked without `filter`
- **THEN** both return the same JSON object of the form `{ workspaces }`

#### Scenario: Discovery filtered output parity

- **WHEN** fine-grained `discovery` and facade `sap_admin` action `discovery` are invoked with the same non-empty `filter`
- **THEN** both return the same bare filtered workspace array using the exact case-insensitive title substring behavior

#### Scenario: Discovery blank filter compatibility

- **WHEN** fine-grained `discovery` or facade `sap_admin` action `discovery` receives an empty or whitespace-only string filter
- **THEN** the behavior exactly matches the fine-grained compatibility implementation rather than introducing new normalization semantics

#### Scenario: Error prefixes remain exact

- **WHEN** shared system-info or discovery execution fails
- **THEN** fine-grained and facade adapters preserve the respective `System info failed:` or `Discovery failed:` error prefix

### Requirement: Administration actions outside the slice stay unimplemented

The facade SHALL NOT implement `connect`, `disconnect`, `gcts`, `rfc`, `flp`, `certificates`, generic `operation`/`parameters`, or any other administration action in this slice.

#### Scenario: Deferred administration actions are not bound

- **WHEN** production `sap_admin` input and implementation are inspected
- **THEN** no connect, disconnect, ancillary-service, certificate, or generic operation dispatch is implemented or claimed

### Requirement: Administration input validation is exact and ordered

Facade `system_info` SHALL accept only optional `scope` (`session`, `system`, or `both`) plus supported routing fields. Facade `discovery` SHALL accept only optional string `filter` plus supported routing fields. Validation SHALL run before client resolution or SAP I/O.

#### Scenario: Cross-action fields fail before client resolution

- **WHEN** facade `system_info` receives `filter` or facade `discovery` receives `scope`
- **THEN** validation returns an error before any client factory, destination lease, credential resolution, or SAP request is invoked

#### Scenario: Unknown fields fail before client resolution

- **WHEN** either facade action receives an undeclared field
- **THEN** validation rejects the input before client resolution or SAP I/O rather than silently stripping the field

#### Scenario: Raw URI fields are rejected

- **WHEN** either facade action supplies `objectUri` or `objectUris`
- **THEN** the call is rejected before client resolution or SAP I/O

#### Scenario: Connection routing shape remains consistent

- **WHEN** a valid facade action uses explicit connection fields, a resolvable system id, an MCP session, or destination mode routing
- **THEN** the same connection/destination resolution rules used by other strict facades apply without adding endpoint-specific routing behavior

### Requirement: Administration facade uses explicit static dispatch

The facade SHALL dispatch only through explicit static branches for `system_info` and `discovery`. It SHALL NOT use arbitrary dynamic dispatch, endpoint-name interpolation, generic `operation`/`parameters`, or fabricated administration metadata. Each action SHALL perform at most one client resolution for one invocation and SHALL NOT add endpoint calls beyond the exact fine-grained behavior.

#### Scenario: One client resolution per action

- **WHEN** a valid facade `system_info` or `discovery` invocation executes in the mock-backed test harness
- **THEN** exactly one client resolution occurs for that invocation

#### Scenario: Static dispatch only

- **WHEN** the facade implementation is inspected
- **THEN** dispatch is an explicit static branch for each implemented action and no arbitrary dynamic dispatch mechanism is used

### Requirement: CLI and MCP parity evidence is truthful

Existing CLI↔MCP parity coverage for `info` and `discovery` SHALL also exercise facade `sap_admin` actions. Evidence SHALL state that CLI output is human-oriented while MCP output is JSON text. Tests SHALL compare behavioral success and compatible result content where meaningful but SHALL NOT fabricate exact stdout JSON parity or create/change CLI commands.

#### Scenario: Info parity boundary

- **WHEN** CLI `adt info`, fine-grained MCP `system_info`, and facade `sap_admin/system_info` are exercised against the mock harness
- **THEN** all succeed against the same mock behavior while the test documentation preserves the human-output versus JSON-output boundary

#### Scenario: Discovery parity boundary

- **WHEN** CLI `adt discovery`, fine-grained MCP `discovery`, and facade `sap_admin/discovery` are exercised against the mock harness
- **THEN** all succeed against the same mock behavior while the test documentation preserves the human-output versus JSON-output boundary

### Requirement: Mock-only evidence boundary

All validation for this slice SHALL use unit tests, in-process MCP SDK registration, or mock/fixture-backed servers. The implementation and documentation SHALL NOT claim live SAP/BTP validation.

#### Scenario: No live validation claim

- **WHEN** benchmark, documentation, test, or change artifacts describe validation
- **THEN** they identify mock/fixture/unit evidence and do not claim that a live SAP or BTP system was contacted
