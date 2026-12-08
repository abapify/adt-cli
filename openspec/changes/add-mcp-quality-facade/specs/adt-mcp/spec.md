## ADDED Requirements

### Requirement: Opt-in partial quality facade

The server SHALL implement `sap_quality` as an opt-in production facade over
existing read-only/local quality behavior. It SHALL support exactly the actions
`syntax_check` and `lint` in this slice. The facade SHALL NOT implement or
advertise `atc_run`, `unit_tests`, `lint_and_fix`, or `list_rules` as facade
actions. The facade SHALL NOT replace, remove, or deprecate fine-grained
quality tools, and SHALL NOT be advertised in the default `full` surface.

#### Scenario: Default surface remains unchanged

- **WHEN** no tool-surface option or environment variable is configured
- **THEN** the advertised inventory does not contain `sap_quality` and retains
  the existing fine-grained quality tools

#### Scenario: Facade surface includes quality only when opted in

- **WHEN** the surface is explicitly configured as `facade`
- **THEN** the advertised inventory contains `sap_quality` together with the
  other implemented facade tools and no lifecycle tools

#### Scenario: Combined surface is additive

- **WHEN** the surface is explicitly configured as `both`
- **THEN** the advertised inventory contains both fine-grained quality tools
  and `sap_quality`

### Requirement: Quality actions reuse fine-grained behavior

The facade SHALL delegate to the same operation implementations used by the
corresponding fine-grained tools. It SHALL NOT copy divergent quality logic or
claim unsupported behavior.

#### Scenario: Syntax check preserves fine-grained behavior

- **WHEN** a caller invokes `sap_quality` with action `syntax_check`
- **THEN** the behavior matches `check_syntax`, including typed checkrun
  request construction, response parsing, success payload shape, and error
  payload shape where practical

#### Scenario: Lint preserves local fine-grained behavior

- **WHEN** a caller invokes `sap_quality` with action `lint`
- **THEN** the behavior matches the `lint` action of `lint_abap`, including
  filename context, preset handling, rule overrides, result shape, and local
  execution

#### Scenario: Fine-grained tools remain behaviorally compatible

- **WHEN** the implementation is refactored into shared operations
- **THEN** valid calls to `check_syntax` and `lint_abap` retain their existing
  behavior and output shapes

### Requirement: Syntax check contract is exact and URI-free

The `syntax_check` facade action SHALL require `objectName`. `objectType` SHALL
be optional acceleration for object URI resolution. `version` SHALL accept
exactly `active`, `inactive`, or `new` and SHALL default operationally to
`active`. The implementation SHALL use the typed checkrun contract for request
serialisation and response parsing. The facade SHALL NOT expose raw
`objectUri` or `objectUris` escape hatches.

#### Scenario: Syntax check uses requested version

- **WHEN** a caller supplies `inactive` or `new` as the syntax-check version
- **THEN** the typed checkrun request carries that exact version

#### Scenario: Syntax check defaults to active

- **WHEN** a caller omits the syntax-check version
- **THEN** the typed checkrun request carries `active`

#### Scenario: Raw URI input is rejected

- **WHEN** a facade call supplies `objectUri` or `objectUris`
- **THEN** validation rejects the call before client resolution or SAP I/O

### Requirement: Lint contract is local-only

The `lint` facade action SHALL require `source` and SHALL accept optional
`objectName` filename context, optional `lintPreset`, and optional
`ruleOverrides`. It SHALL execute locally without resolving an MCP/SAP client
and without SAP I/O. It SHALL NOT expose source-fixing behavior.

#### Scenario: Lint never resolves a client

- **WHEN** a caller invokes `sap_quality` with action `lint`
- **THEN** no client factory, session client lookup, destination client lookup,
  or SAP request occurs

#### Scenario: Missing lint source fails before execution

- **WHEN** a caller invokes `lint` without `source`
- **THEN** validation returns an error before client resolution or lint
  execution

#### Scenario: Fixing is unavailable through the facade

- **WHEN** a caller attempts to use fixing behavior through `sap_quality`
- **THEN** the exact facade action enum and schema do not admit that behavior

### Requirement: Quality facade input validation is deterministic

The public schema SHALL use an exact zod enum for `action`. Action-specific
required inputs SHALL be validated before client resolution or SAP I/O. Unknown
actions SHALL fail validation. Validation errors SHALL identify the invalid
action input without contacting SAP.

#### Scenario: Missing syntax object name fails before client resolution

- **WHEN** a caller invokes `syntax_check` without `objectName`
- **THEN** validation returns an error before `resolveClient` or SAP I/O

#### Scenario: Unknown facade action fails

- **WHEN** a caller supplies an action outside `syntax_check` and `lint`
- **THEN** validation rejects the call before client resolution or SAP I/O

### Requirement: ATC and AUnit facade actions are explicitly deferred

The complete quality facade's `atc_run` and `unit_tests` actions SHALL remain
unimplemented in this slice because they are safe-execute operations with
destination/scoped execution grant semantics. A future change SHALL design
those actions around signed scoped execution policy rather than weakening
existing enforcement.

#### Scenario: Projected quality facade is not represented as complete

- **WHEN** benchmark or documentation describes `sap_quality`
- **THEN** it distinguishes the implemented `syntax_check`/`lint` slice from
  projection-only ATC/AUnit behavior

### Requirement: Quality facade authorization uses existing enforcement machinery

`sap_quality` SHALL be registered through the same write-safety,
destination-admission, and scoped-execution wrappers as all other MCP tools.
Its exact action enum SHALL be represented in the server-owned operation-class
catalogue. Both implemented actions SHALL be classified as `read`.

#### Scenario: Destination catalogue validates quality actions exactly

- **WHEN** destination-mode tool-list projection inspects `sap_quality`
- **THEN** the public action enum exactly matches the server-owned catalogue

#### Scenario: Read credential can dispatch quality actions

- **GIVEN** trusted destination access containing the `read` class and an
  allowed destination
- **WHEN** a caller invokes a valid quality action
- **THEN** destination admission permits dispatch subject to existing
  destination and resource checks

#### Scenario: Unsupported scoped resources remain fail-closed

- **WHEN** scoped execution policy does not explicitly support the quality
  facade resource shape
- **THEN** the facade is not dispatched through that scoped policy

### Requirement: Benchmark truthfully distinguishes partial quality implementation

The benchmark SHALL measure the implemented facade surface through the real
registration path and SHALL represent it as a partial facade that includes
`sap_quality`. The full multi-tool facade MAY remain projection data as the
target end-state comparison, but artifacts SHALL NOT claim `sap_quality` is
wholly unimplemented. The complete quality facade, including ATC/AUnit, SHALL
remain explicitly projection-only.

#### Scenario: Implemented facade measurement includes quality

- **WHEN** benchmark artifacts are generated
- **THEN** the implemented facade measurement contains `sap_quality` from
  `createMcpServer({ toolSurface: 'facade' })` over in-memory MCP transport

#### Scenario: Projection boundary remains explicit

- **WHEN** a consumer reads benchmark JSON or Markdown
- **THEN** the artifact distinguishes implemented partial tools/actions from
  projection-only complete facade behavior and states that no live SAP
  validation occurred
