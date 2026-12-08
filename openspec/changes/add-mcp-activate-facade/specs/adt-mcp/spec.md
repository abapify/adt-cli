## ADDED Requirements

### Requirement: Opt-in partial activation facade

The server SHALL implement `sap_activate` as an opt-in production facade over
existing activation behavior. It SHALL support exactly the actions `object`,
`objects`, and `package` in this slice. The facade SHALL NOT implement or
advertise any other activation action. The facade SHALL NOT replace, remove, or
deprecate fine-grained activation tools, SHALL NOT be advertised in the default
`full` surface, and SHALL NOT be represented as proof of live SAP/BTP behavior.

#### Scenario: Default surface remains unchanged

- **WHEN** no tool-surface option or environment variable is configured
- **THEN** the advertised inventory does not contain `sap_activate` and retains
  the existing fine-grained activation tools

#### Scenario: Facade surface includes activation only when opted in

- **WHEN** the surface is explicitly configured as `facade`
- **THEN** the advertised inventory contains `sap_activate` together with the
  other implemented facade tools and no lifecycle tools

#### Scenario: Combined surface is additive

- **WHEN** the surface is explicitly configured as `both`
- **THEN** the advertised inventory contains both fine-grained activation tools
  and `sap_activate`

### Requirement: Activation actions reuse fine-grained behavior

The facade SHALL delegate to the same operation implementations used by the
corresponding fine-grained tools. It SHALL NOT copy divergent activation logic
or claim unsupported behavior.

#### Scenario: Single object activation preserves fine-grained behavior

- **WHEN** a caller invokes `sap_activate` with action `object`
- **THEN** the behavior matches single-object `activate_object`, including
  object URI resolution, typed activation request construction, success payload
  shape, and error payload shape where practical

#### Scenario: Batch object activation preserves fine-grained behavior

- **WHEN** a caller invokes `sap_activate` with action `objects`
- **THEN** the behavior matches batch `activate_object`, including resolution of
  every object, one batch activation payload, success count/object payload
  shape, and error payload shape where practical

#### Scenario: Package activation preserves fine-grained behavior

- **WHEN** a caller invokes `sap_activate` with action `package`
- **THEN** the behavior matches `activate_package`, including inactive-object
  discovery, batch activation, activated payload shape, error payload shape
  where practical, and the explicit `no_inactive_objects` result

#### Scenario: Fine-grained tools remain behaviorally compatible

- **WHEN** the implementation is refactored into shared operations
- **THEN** valid calls to `activate_object` and `activate_package` retain their
  existing behavior and output shapes

### Requirement: Activation contract is exact and URI-free

The `object` facade action SHALL require `objectName` and `objectType`. The
`objects` facade action SHALL require a non-empty `objects` array, and every
array item SHALL require `objectName` and `objectType`. The `package` facade
action SHALL require `packageName`. The facade SHALL NOT expose raw `objectUri`
or `objectUris` escape hatches. The facade SHALL reject union fields that are
not inputs to the selected action rather than silently ignoring
security-relevant selectors.

#### Scenario: Raw URI input is rejected

- **WHEN** a facade call supplies `objectUri` or `objectUris`
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Irrelevant action selectors are rejected

- **WHEN** a facade call supplies an object selector for `package` activation,
  a package selector for `object` activation, or top-level object selectors for
  `objects` activation
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Empty batch is rejected

- **WHEN** a caller invokes `objects` with an empty or missing objects array
- **THEN** validation returns an error before client resolution or SAP I/O

#### Scenario: Incomplete batch item is rejected

- **WHEN** any item in the `objects` array lacks `objectName` or `objectType`
- **THEN** validation returns an error before client resolution or SAP I/O

### Requirement: Activation object selectors and package inventory references are safe

Activation object selectors SHALL reject empty `objectName` or `objectType`
values on both the facade and fine-grained activation tool surfaces. Package
activation SHALL fail closed when inactive-object discovery returns a
reference without an activation URI. Missing optional reference metadata SHALL
be omitted from the typed activation request rather than serialized as empty
`type` or `name` attributes.

#### Scenario: Empty object selectors are rejected

- **WHEN** a caller supplies an empty object name or type for single-object or
  batch activation
- **THEN** validation rejects the call before activation I/O

#### Scenario: Missing package activation URI fails closed

- **WHEN** inactive-object discovery returns a reference without an activation
  URI
- **THEN** package activation returns an explicit error and does not submit an
  activation request containing an empty URI

#### Scenario: Missing optional reference metadata is omitted

- **WHEN** inactive-object discovery returns a reference with an activation URI
  but without type or name metadata
- **THEN** package activation omits those optional attributes instead of
  sending empty attributes

### Requirement: Activation facade input validation is deterministic

The public schema SHALL use an exact zod enum for `action`. Action-specific
required inputs SHALL be validated before client resolution or SAP I/O. Unknown
actions SHALL fail validation. Validation errors SHALL identify the invalid
action input without contacting SAP.

#### Scenario: Missing object target fails before client resolution

- **WHEN** a caller invokes `object` without `objectName` or `objectType`
- **THEN** validation returns an error before `resolveClient` or SAP I/O

#### Scenario: Missing package target fails before client resolution

- **WHEN** a caller invokes `package` without `packageName`
- **THEN** validation returns an error before `resolveClient` or SAP I/O

#### Scenario: Unknown facade action fails

- **WHEN** a caller supplies an action outside `object`, `objects`, and
  `package`
- **THEN** validation rejects the call before client resolution or SAP I/O

### Requirement: Activation facade authorization uses existing enforcement machinery

`sap_activate` SHALL be registered through the same write-safety,
destination-admission, and scoped-execution wrappers as all other MCP tools.
Its exact action enum SHALL be represented in the server-owned operation-class
catalogue. All implemented actions SHALL be classified as `write` because they
mutate SAP repository state.

#### Scenario: Destination catalogue validates activation actions exactly

- **WHEN** destination-mode tool-list projection inspects `sap_activate`
- **THEN** the public action enum exactly matches the server-owned catalogue

#### Scenario: Write credential can dispatch activation actions

- **GIVEN** trusted destination access containing the `write` class and an
  allowed destination
- **WHEN** a caller invokes a valid activation action
- **THEN** destination admission permits dispatch subject to existing
  destination, write-safety, audit, and resource checks

#### Scenario: Unsupported scoped resources remain fail-closed

- **WHEN** scoped execution policy does not explicitly support the mutating
  object, batch, or package activation resource shape
- **THEN** the facade is not dispatched through that scoped policy

### Requirement: Activation facade is explicitly write-gated

Because activation mutates SAP repository state, default read-only write safety
SHALL deny `sap_activate` actions before client resolution or SAP I/O. Ordinary
write opt-in alone SHALL remain insufficient; the activation risk gate SHALL
also be explicitly enabled. This requirement SHALL NOT weaken the existing
fine-grained activation gates.

#### Scenario: Default read-only mode denies facade activation

- **GIVEN** the default MCP write-safety posture
- **WHEN** a caller invokes any valid `sap_activate` action
- **THEN** write safety returns a bounded denial before client resolution or
  SAP I/O

#### Scenario: Explicit activation policy permits policy evaluation to continue

- **GIVEN** write opt-in and activation opt-in are both enabled
- **WHEN** a caller invokes a valid `sap_activate` action without additional
  restrictive scopes
- **THEN** the call is allowed to proceed to action validation and the shared
  activation implementation

### Requirement: Benchmark truthfully distinguishes partial activation implementation

The benchmark SHALL measure the implemented facade surface through the real
registration path and SHALL represent it as a partial facade that includes
write-gated `sap_activate`. The full multi-tool facade MAY remain projection
data as the target end-state comparison, but artifacts SHALL NOT claim live SAP
validation occurred or that activation is available by default.

#### Scenario: Implemented facade measurement includes activation

- **WHEN** benchmark artifacts are generated
- **THEN** the implemented facade measurement contains `sap_activate` from
  `createMcpServer({ toolSurface: 'facade' })` over in-memory MCP transport

#### Scenario: Projection boundary remains explicit

- **WHEN** a consumer reads benchmark JSON or Markdown
- **THEN** the artifact distinguishes implemented partial tools/actions from
  projection-only complete facade behavior, states that activation is mutating
  and write-gated, and states that no live SAP validation occurred
