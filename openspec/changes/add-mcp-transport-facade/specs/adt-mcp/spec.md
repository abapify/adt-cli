## ADDED Requirements

### Requirement: Opt-in partial read-only transport facade

The server SHALL implement `sap_transport` as an opt-in production facade over
existing read-only CTS transport inspection behavior. It SHALL support exactly
`list`, `inspect`, `objects`, and `metadata`. The facade SHALL NOT replace,
remove, or deprecate fine-grained CTS tools, SHALL NOT be advertised in the
default `full` surface, and SHALL NOT be represented as proof of live SAP/BTP
behavior.

#### Scenario: Default surface remains unchanged

- **WHEN** no tool-surface option or environment variable is configured
- **THEN** the advertised inventory does not contain `sap_transport` and
  retains the existing fine-grained CTS tools

#### Scenario: Facade surface includes transport inspection only when opted in

- **WHEN** the surface is explicitly configured as `facade`
- **THEN** the advertised inventory contains `sap_transport` together with the
  other implemented facade tools and no lifecycle tools

#### Scenario: Combined surface is additive

- **WHEN** the surface is explicitly configured as `both`
- **THEN** the advertised inventory contains both fine-grained CTS tools and
  `sap_transport`

### Requirement: Projection-only transport actions remain unimplemented

The facade SHALL NOT implement or advertise any transport action outside the
four implemented read actions. `inspect_current`,
`create_request_with_task`, `create_task`, `update`, `release`, delete
operations, and task-management operations remain projection-only.

#### Scenario: Composite current-state inspection is absent

- **WHEN** a caller or tools/list consumer looks for `inspect_current`
- **THEN** it is not an accepted or advertised `sap_transport` action

#### Scenario: Mutating transport management is absent

- **WHEN** a caller or tools/list consumer looks for create, update, release,
  delete, or task-management facade actions
- **THEN** they are not accepted or advertised `sap_transport` actions

### Requirement: Transport actions reuse fine-grained behavior

The facade SHALL delegate to the same operation implementations used by the
corresponding fine-grained tools. It SHALL NOT copy divergent transport logic
or claim unsupported behavior.

#### Scenario: List preserves fine-grained list behavior

- **WHEN** a caller invokes `sap_transport` with action `list`
- **THEN** the behavior matches `cts_list_transports`, including the default
  maximum of 50, maxResults slicing, count semantics, success payload shape,
  and error payload shape where practical

#### Scenario: List is not transport search

- **WHEN** a caller invokes `sap_transport` with action `list`
- **THEN** the implementation does not silently switch to
  `cts_search_transports` behavior and does not accept owner, status, or
  trfunction filters as meaningful inputs

#### Scenario: Inspect preserves fine-grained behavior

- **WHEN** a caller invokes `sap_transport` with action `inspect`
- **THEN** the behavior matches `cts_get_transport`, including transport
  resolution, success payload shape, and error payload shape where practical

#### Scenario: Objects preserves fine-grained behavior

- **WHEN** a caller invokes `sap_transport` with action `objects`
- **THEN** the behavior matches `cts_transport_objects`, including
  comma-separated objFunc/pgmid/type selector parsing, additional transport
  merging, first-win deduplication, source_transport mapping, filter echo
  shape, success payload shape, and error payload shape where practical

#### Scenario: Comma-only object selectors are absent filters

- **WHEN** a caller supplies an objFunc, pgmid, or type selector containing
  only commas or whitespace
- **THEN** both facade and fine-grained object inspection treat that selector
  as absent, return unfiltered objects, and echo the corresponding wildcard
  filter rather than an empty active filter

#### Scenario: Metadata preserves fine-grained behavior

- **WHEN** a caller invokes `sap_transport` with action `metadata`
- **THEN** the behavior matches `cts_transport_metadata`, including typed CTS
  metadata projection, task-vs-request behavior, success payload shape, and
  error payload shape where practical

#### Scenario: Fine-grained tools remain behaviorally compatible

- **WHEN** the implementation is refactored into shared operations
- **THEN** valid calls to `cts_list_transports`, `cts_get_transport`,
  `cts_transport_objects`, and `cts_transport_metadata` retain their existing
  behavior and output shapes

### Requirement: Transport facade contract is exact and URI-free

The public schema SHALL use an exact zod enum for `action`. `transport` SHALL
be required and non-empty for `inspect`, `objects`, and `metadata` and SHALL
NOT be accepted as meaningful input for `list`. The facade SHALL NOT expose
raw URI escape hatches and SHALL reject union fields irrelevant to the
selected action.

#### Scenario: Missing transport fails before client resolution

- **WHEN** a caller invokes `inspect`, `objects`, or `metadata` without a
  non-empty transport value
- **THEN** validation returns an error before `resolveClient` or SAP I/O

#### Scenario: Transport is rejected for list

- **WHEN** a caller invokes `list` with a transport value
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Search filters are rejected for list

- **WHEN** a caller invokes `list` with owner, status, or trfunction input
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Irrelevant object filters are rejected

- **WHEN** a caller supplies objFunc, pgmid, type, or alsoTransports for an
  action other than `objects`
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Raw URI input is rejected

- **WHEN** a facade call supplies objectUri, objectUris, or a transport URI
  escape hatch
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Unknown facade action fails

- **WHEN** a caller supplies an action outside `list`, `inspect`, `objects`,
  and `metadata`
- **THEN** validation rejects the call before client resolution or SAP I/O

### Requirement: Transport selector evidence remains exact

Transport selector validation SHALL reject empty or path-unsafe values rather
than silently trimming, encoding, or canonicalizing them, so dispatch input
cannot diverge from policy evidence or escape the transport endpoint path.

#### Scenario: Path-unsafe transport input fails before client resolution

- **WHEN** a caller supplies a transport or additional transport containing
  whitespace, path separators, dot traversal, percent encoding, query, or
  fragment characters
- **THEN** validation rejects the call before `resolveClient` or SAP I/O

### Requirement: Transport facade authorization uses existing enforcement machinery

`sap_transport` SHALL be registered through the same write-safety,
destination-admission, and scoped-execution wrappers as all other MCP tools.
Its exact action enum SHALL be represented in the server-owned operation-class
catalogue. All implemented actions SHALL be classified as `read` because they
do not mutate SAP repository or transport state.

#### Scenario: Destination catalogue validates transport actions exactly

- **WHEN** destination-mode tool-list projection inspects `sap_transport`
- **THEN** the public action enum exactly matches the server-owned catalogue

#### Scenario: Read credential can dispatch transport inspection actions

- **GIVEN** trusted destination access containing the `read` class and an
  allowed destination
- **WHEN** a caller invokes a valid transport inspection action
- **THEN** destination admission permits dispatch subject to existing
  destination, write-safety, audit, and resource checks

#### Scenario: Unsupported scoped resources remain fail-closed

- **WHEN** scoped execution policy does not explicitly support these
  transport-inspection resource shapes
- **THEN** the facade is not dispatched through that scoped policy

### Requirement: Transport facade remains allowed in read-only posture

Because the implemented actions are read-only, default read-only write safety
SHALL NOT deny valid `sap_transport` actions merely because write safety is
enabled. Exact inventory bindings SHALL classify every implemented facade
action as read. This requirement SHALL NOT weaken existing write gates for
mutating CTS tools.

#### Scenario: Default read-only mode permits facade transport reads

- **GIVEN** the default MCP write-safety posture that permits reads but not
  writes
- **WHEN** a valid `sap_transport` action is evaluated
- **THEN** write safety allows dispatch subject to the remaining destination,
  scoped-resource, audit, and input-validation checks

#### Scenario: Mutating CTS tools remain write-gated

- **WHEN** fine-grained transport creation, update, release, deletion, or task
  creation is evaluated
- **THEN** existing transport-mutation write-safety behavior remains unchanged

### Requirement: Benchmark truthfully distinguishes partial transport implementation

The benchmark SHALL measure the implemented facade surface through the real
registration path and SHALL represent it as a partial facade that includes
read-only `sap_transport`. The full multi-tool facade MAY remain projection
data as the target end-state comparison, but artifacts SHALL NOT claim live
SAP validation occurred, SHALL keep transport-management actions
projection-only, and SHALL NOT claim the complete transport facade exists.

#### Scenario: Implemented facade measurement includes transport inspection

- **WHEN** benchmark artifacts are generated
- **THEN** the implemented facade measurement contains `sap_transport` from
  `createMcpServer({ toolSurface: 'facade' })` over in-memory MCP transport

#### Scenario: Projection boundary remains explicit

- **WHEN** a consumer reads benchmark JSON or Markdown
- **THEN** the artifact distinguishes implemented partial read-only transport
  actions from projection-only `inspect_current` and mutating
  transport-management behavior, and states that no live SAP validation
  occurred
