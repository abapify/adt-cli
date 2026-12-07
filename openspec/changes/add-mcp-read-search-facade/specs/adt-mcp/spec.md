## ADDED Requirements

### Requirement: Explicit MCP tool-surface selection

The MCP server SHALL support exactly three tool-surface modes: `full`,
`facade`, and `both`. `full` SHALL be the default when neither server options
nor `MCP_TOOL_SURFACE` select a mode. Invalid configured values SHALL fail
fast during server construction or HTTP startup. The default `full` surface
SHALL preserve the pre-facade production tool inventory exactly.

#### Scenario: Default surface remains unchanged

- **GIVEN** no tool-surface option or environment variable is configured
- **WHEN** the server registers tools
- **THEN** the advertised inventory contains the existing fine-grained tools
  and does not contain `sap_read` or `sap_search`

#### Scenario: Facade-only surface is opt-in

- **WHEN** the surface is explicitly configured as `facade`
- **THEN** the advertised inventory contains exactly the implemented facade
  tools `sap_read` and `sap_search`

#### Scenario: Combined surface is opt-in

- **WHEN** the surface is explicitly configured as `both`
- **THEN** the advertised inventory contains the existing fine-grained tools
  plus `sap_read` and `sap_search`

#### Scenario: Invalid surface fails fast

- **WHEN** server options or `MCP_TOOL_SURFACE` contain a value other than
  `full`, `facade`, or `both`
- **THEN** server construction or HTTP startup fails with a configuration error
  before serving MCP requests

### Requirement: Partial read facade

The server SHALL implement `sap_read` as a production facade over existing
read behavior. It SHALL support exactly the actions `source`, `object`,
`object_structure`, `package_overview`, and `system_info` in this slice. The
facade SHALL delegate to the same operation implementations used by the
corresponding fine-grained tools.

#### Scenario: Source action preserves read semantics

- **WHEN** a caller invokes `sap_read` with action `source`
- **THEN** version, include, method, maxBytes, format, and grep semantics match
  the existing `get_source` behavior

#### Scenario: Object and structure actions reuse existing behavior

- **WHEN** a caller invokes `sap_read` with action `object` or
  `object_structure`
- **THEN** the behavior matches `get_object` or `get_object_structure`
  respectively

#### Scenario: Package overview includes objects

- **WHEN** a caller invokes `sap_read` with action `package_overview`
- **THEN** the behavior matches `get_package` with `includeObjects=true`,
  including metadata, objects, and count when the read succeeds

#### Scenario: System info action reuses existing behavior

- **WHEN** a caller invokes `sap_read` with action `system_info`
- **THEN** the behavior matches the existing `system_info` tool, including its
  scope selection semantics

### Requirement: Partial search facade

The server SHALL implement `sap_search` as a production facade over existing
search behavior. It SHALL support exactly the actions `objects`,
`object_source`, and `packages` in this slice. The facade SHALL delegate to the
same operation implementations used by `search_objects`, `grep_objects`, and
`grep_packages`.

#### Scenario: Object search action reuses quick search behavior

- **WHEN** a caller invokes `sap_search` with action `objects`
- **THEN** the behavior matches `search_objects`

#### Scenario: Object source search uses canonical object inputs

- **WHEN** a caller invokes `sap_search` with action `object_source`
- **THEN** the caller supplies canonical object name/type pairs and the behavior
  matches `grep_objects` after server-side object resolution

#### Scenario: Package search action reuses package grep behavior

- **WHEN** a caller invokes `sap_search` with action `packages`
- **THEN** the behavior matches `grep_packages`

### Requirement: Facade input validation is deterministic and URI-free

Facade input schemas SHALL use zod consistently with the package. The `action`
field SHALL be an exact enum. Action-specific required inputs SHALL be
validated before a client is resolved or SAP I/O occurs. Unknown actions SHALL
fail validation. Facade schemas SHALL reject raw SAP `objectUri` and
`objectUris` escape hatches.

#### Scenario: Missing action-specific input fails before SAP I/O

- **GIVEN** a facade call whose action requires `objectName` and `objectType`
- **WHEN** either field is absent
- **THEN** validation returns an error before client resolution or SAP I/O

#### Scenario: Unknown action is rejected

- **WHEN** a facade call supplies an action outside the exact enum
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Raw URI input is rejected

- **WHEN** a facade call supplies `objectUri` or `objectUris`
- **THEN** validation rejects the call before client resolution or SAP I/O

### Requirement: Facade authorization uses existing enforcement machinery

The facade tools SHALL be registered through the same write-safety,
destination-admission, and scoped-execution wrappers as all other MCP tools.
Their exact action enums SHALL be represented in the server-owned operation
class catalogue. All actions implemented in this slice SHALL be classified as
`read`.

#### Scenario: Destination catalogue validates facade actions exactly

- **WHEN** destination-mode tool-list projection inspects `sap_read` or
  `sap_search`
- **THEN** the public action enum exactly matches the server-owned catalogue

#### Scenario: Read credential can dispatch read facade actions

- **GIVEN** trusted destination access containing the `read` class and an
  allowed destination
- **WHEN** a caller invokes a valid facade read action
- **THEN** destination admission permits dispatch subject to the existing
  destination and resource checks

#### Scenario: Scoped execution remains fail-closed for unsupported facade resources

- **WHEN** scoped execution policy does not explicitly support a facade action
  and resource shape
- **THEN** the facade is not listed or dispatched through that scoped policy

### Requirement: Benchmark distinguishes implemented and projected facade surfaces

The MCP ergonomics benchmark SHALL measure the default surface and the
implemented read/search facade surface through the real registration path. It
SHALL separately label the full multi-tool facade as projection-only and SHALL
NOT claim that unimplemented facade tools exist in production.

#### Scenario: Facade surface is measured through real registration

- **WHEN** benchmark artifacts are generated
- **THEN** the implemented facade measurement comes from
  `createMcpServer({ toolSurface: 'facade' })` over in-memory MCP transport

#### Scenario: Projection boundary remains explicit

- **WHEN** a consumer reads benchmark JSON or Markdown
- **THEN** the artifact distinguishes the implemented partial facade from the
  projection-only full facade and states that no live SAP validation occurred
