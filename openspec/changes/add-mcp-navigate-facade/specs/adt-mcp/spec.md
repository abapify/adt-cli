## ADDED Requirements

### Requirement: Opt-in partial navigation facade

The server SHALL implement `sap_navigate` as an opt-in production facade over
existing read-only navigation behavior. It SHALL support exactly the actions
`definition`, `references`, `callers`, `callees`, `impact`, and
`type_hierarchy` in this slice. The facade SHALL NOT replace, remove, or
deprecate fine-grained navigation tools, and SHALL NOT be advertised in the
default `full` surface.

#### Scenario: Default surface remains unchanged

- **WHEN** no tool-surface option or environment variable is configured
- **THEN** the advertised inventory does not contain `sap_navigate` and retains
  the existing fine-grained navigation tools

#### Scenario: Facade surface includes navigation only when opted in

- **WHEN** the surface is explicitly configured as `facade`
- **THEN** the advertised inventory contains `sap_navigate` together with the
  other implemented facade tools and no lifecycle tools

#### Scenario: Combined surface is additive

- **WHEN** the surface is explicitly configured as `both`
- **THEN** the advertised inventory contains both fine-grained navigation tools
  and `sap_navigate`

### Requirement: Navigation actions reuse fine-grained behavior

The facade SHALL delegate to the same operation implementations used by the
corresponding fine-grained tools. It SHALL NOT copy divergent navigation logic
or claim unsupported protocol behavior.

#### Scenario: Definition action preserves repository-search behavior

- **WHEN** a caller invokes `sap_navigate` with action `definition`
- **THEN** the behavior matches `find_definition`, including repository-search
  resolution rather than the unsupported proprietary navigation/target POST
  protocol

#### Scenario: Parent input does not fabricate nested navigation

- **WHEN** a definition call supplies `parentObjectName`
- **THEN** the result preserves the existing parent-object URI limitation and
  explicit note that nested symbol navigation is unsupported

#### Scenario: Reference and hierarchy actions preserve behavior

- **WHEN** a caller invokes `references`, `callers`, `callees`, or
  `type_hierarchy`
- **THEN** the behavior matches `find_references`, `get_callers_of`,
  `get_callees_of`, or `get_type_hierarchy` respectively

### Requirement: Impact is a truthful deterministic composite

The `impact` action SHALL be implemented only as a deterministic client-side
composition of the existing references operation followed by the existing
callers operation over one resolved target client. Its result SHALL identify
the composition as non-native and bounded direct evidence. It SHALL NOT claim
to use a SAP-native composite endpoint or to compute a complete transitive
impact closure.

#### Scenario: Impact returns component evidence

- **WHEN** references and callers both complete successfully
- **THEN** `impact` returns both component payloads plus explicit composition
  metadata

#### Scenario: Impact does not hide component failure

- **WHEN** object resolution or either component operation fails
- **THEN** the action returns an error rather than silently presenting partial
  output as complete impact

### Requirement: Navigation facade input validation is deterministic and URI-free

The public schema SHALL use an exact zod enum for `action`. Action-specific
required inputs SHALL be validated before client resolution or SAP I/O. Unknown
actions SHALL fail validation. The schema SHALL reject raw SAP `objectUri` and
`objectUris` escape hatches. Optional parent and hierarchy-expansion inputs
SHALL be honestly documented according to the behavior that actually exists.

#### Scenario: Missing action-specific input fails before SAP I/O

- **GIVEN** a facade call whose action requires `objectName`
- **WHEN** `objectName` is absent
- **THEN** validation returns an error before client resolution or SAP I/O

#### Scenario: Raw URI input is rejected

- **WHEN** a facade call supplies `objectUri` or `objectUris`
- **THEN** validation rejects the call before client resolution or SAP I/O

### Requirement: Navigation result limits are bounded and action-applicable

`maxResults` SHALL be an integer from 1 through 1000 for references, callers,
callees, and impact. `type_hierarchy` SHALL reject `maxResults` because the
hierarchy response has no bounded result-list semantics.

#### Scenario: Invalid result bound is rejected before SAP I/O

- **WHEN** a caller supplies a non-integer `maxResults`, zero, a negative
  number, or a value above the documented upper bound
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Type hierarchy rejects irrelevant result bound

- **WHEN** a caller supplies `maxResults` with action `type_hierarchy`
- **THEN** validation rejects the call before client resolution or SAP I/O

### Requirement: Navigation facade authorization uses existing enforcement machinery

`sap_navigate` SHALL be registered through the same write-safety,
destination-admission, and scoped-execution wrappers as all other MCP tools.
Its exact action enum SHALL be represented in the server-owned operation-class
catalogue. Every implemented action SHALL be classified as `read`.

#### Scenario: Destination catalogue validates navigation actions exactly

- **WHEN** destination-mode tool-list projection inspects `sap_navigate`
- **THEN** the public action enum exactly matches the server-owned catalogue

#### Scenario: Read credential can dispatch navigation actions

- **GIVEN** trusted destination access containing the `read` class and an
  allowed destination
- **WHEN** a caller invokes a valid navigation action
- **THEN** destination admission permits dispatch subject to existing
  destination and resource checks

#### Scenario: Unsupported scoped resources remain fail-closed

- **WHEN** scoped execution policy does not explicitly support the navigation
  facade resource shape
- **THEN** the facade is not dispatched through that scoped policy

### Requirement: Benchmark truthfully distinguishes implemented navigation from projection

The benchmark SHALL measure the implemented facade surface through the real
registration path and SHALL represent it as a partial facade that includes
navigation. The full multi-tool facade MAY remain projection data as the target
end-state comparison, but artifacts SHALL NOT claim `sap_navigate` is
unimplemented. Write, activation, quality, transport, and administration
facades SHALL remain explicitly projection-only.

#### Scenario: Implemented facade measurement includes navigation

- **WHEN** benchmark artifacts are generated
- **THEN** the implemented facade measurement contains `sap_navigate` from
  `createMcpServer({ toolSurface: 'facade' })` over in-memory MCP transport

#### Scenario: Projection boundary remains explicit

- **WHEN** a consumer reads benchmark JSON or Markdown
- **THEN** the artifact distinguishes implemented partial tools from
  projection-only facade tools and states that no live SAP validation occurred
