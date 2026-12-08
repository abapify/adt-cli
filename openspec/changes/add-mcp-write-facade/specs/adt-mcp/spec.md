## ADDED Requirements

### Requirement: Opt-in partial source-write facade

The server SHALL implement `sap_write` as an opt-in production facade over
existing fine-grained source-write behavior. It SHALL support exactly
`update_source` and `edit_method` in this slice. It SHALL NOT implement or
advertise other write actions, replace fine-grained `update_source`, appear in
default `full`, or represent proof of live SAP/BTP behavior.

#### Scenario: Default surface remains unchanged

- **WHEN** no tool-surface option or environment variable is configured
- **THEN** the advertised inventory does not contain `sap_write` and retains
  the existing fine-grained `update_source` tool

#### Scenario: Facade surface includes source writing only when opted in

- **WHEN** the surface is explicitly configured as `facade`
- **THEN** the advertised inventory contains `sap_write` together with the
  other implemented facade tools and no lifecycle tools

#### Scenario: Combined surface is additive

- **WHEN** the surface is explicitly configured as `both`
- **THEN** the advertised inventory contains both fine-grained `update_source`
  and `sap_write`

### Requirement: Source-write actions reuse fine-grained behavior

The facade SHALL delegate to the same operation implementation used by
fine-grained `update_source`. It SHALL NOT copy divergent source-write logic or
claim unsupported behavior.

#### Scenario: Full-source update preserves fine-grained behavior

- **WHEN** a caller invokes `sap_write` with action `update_source`
- **THEN** the behavior matches fine-grained `update_source` action `update`,
  including object URI resolution, lock acquisition, source PUT, lock release
  and error cleanup, optional transport correlation, optional lint gate,
  success payload shape, and error payload shape where practical

#### Scenario: Method edit preserves fine-grained behavior

- **WHEN** a caller invokes `sap_write` with action `edit_method`
- **THEN** the behavior matches fine-grained `update_source` action
  `editMethod`, including lock acquisition before the current-source read,
  class/interface boundary validation, method replacement, optional lint gate,
  lock release and error cleanup, success payload shape, and error payload
  shape where practical

#### Scenario: Fine-grained tool remains behaviorally compatible

- **WHEN** the implementation is refactored into a shared operation
- **THEN** valid calls to fine-grained `update_source` retain their existing
  behavior and output shapes, including the existing `update` and `editMethod`
  action values in success payloads

### Requirement: Source-write facade contract is exact and URI-free

Both actions SHALL require present `sourceCode`. `update_source` SHALL require
non-empty `objectName`; `edit_method` SHALL require non-empty `objectName` and
`methodName`. Both MAY use non-empty `objectType` as a type hint. Raw
`objectUri`/`objectUris` escape hatches and union fields irrelevant to the
selected action, including `methodName` for `update_source`, SHALL be rejected.

#### Scenario: Raw URI input is rejected

- **WHEN** a facade call supplies `objectUri` or `objectUris`
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Irrelevant method selector is rejected

- **WHEN** a caller invokes `update_source` with `methodName`
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Method edit requires a method name

- **WHEN** a caller invokes `edit_method` without `methodName` or with an
  empty `methodName`
- **THEN** validation returns an error before client resolution or SAP I/O

#### Scenario: Empty object selectors are rejected

- **WHEN** a facade call supplies an empty object name, an empty object type,
  or an empty method name where those values are invalid for the selected
  action
- **THEN** validation rejects the call before client resolution or SAP I/O

### Requirement: Source-write facade input validation is deterministic

The public schema SHALL use an exact zod enum for `action` containing only
`update_source` and `edit_method`. Action-specific required inputs SHALL be
validated before client resolution or SAP I/O. Unknown actions SHALL fail
validation. Validation errors SHALL identify the invalid action input without
contacting SAP.

#### Scenario: Missing source fails before client resolution

- **WHEN** a caller invokes either implemented action without `sourceCode`
- **THEN** validation returns an error before `resolveClient` or SAP I/O

#### Scenario: Missing object target fails before client resolution

- **WHEN** a caller invokes either implemented action without `objectName`
- **THEN** validation returns an error before `resolveClient` or SAP I/O

#### Scenario: Unknown facade action fails

- **WHEN** a caller supplies an action outside `update_source` and
  `edit_method`
- **THEN** validation rejects the call before client resolution or SAP I/O

### Requirement: Source-write facade authorization uses existing enforcement machinery

`sap_write` SHALL be registered through the same write-safety,
destination-admission, and scoped-execution wrappers as all other MCP tools.
Its exact action enum SHALL be represented in the server-owned operation-class
catalogue. Both implemented actions SHALL be classified as `write` because they
mutate SAP repository state.

#### Scenario: Destination catalogue validates source-write actions exactly

- **WHEN** destination-mode tool-list projection inspects `sap_write`
- **THEN** the public action enum exactly matches the server-owned catalogue

#### Scenario: Write credential can dispatch source-write actions

- **GIVEN** trusted destination access containing the `write` class and an
  allowed destination
- **WHEN** a caller invokes a valid source-write action
- **THEN** destination admission permits dispatch subject to existing
  destination, write-safety, audit, resource, and effective-transport checks

#### Scenario: Unsupported scoped resources remain fail-closed

- **WHEN** scoped execution policy does not explicitly support the mutating
  source-write resource shape
- **THEN** the facade is not dispatched through that scoped policy

### Requirement: Source-write facade is explicitly write-gated

Because source writing mutates SAP repository state and uses SAP locks and
transport correlation, default read-only write safety SHALL deny `sap_write`
actions before client resolution or SAP I/O. Explicit write opt-in SHALL be
required. This requirement SHALL NOT weaken the existing fine-grained
`update_source` gates.

#### Scenario: Default read-only mode denies facade source writes

- **GIVEN** the default MCP write-safety posture
- **WHEN** a caller invokes any valid `sap_write` action
- **THEN** write safety returns a bounded denial before client resolution or
  SAP I/O

#### Scenario: Explicit write policy permits policy evaluation to continue

- **GIVEN** write opt-in is enabled
- **WHEN** a caller invokes a valid `sap_write` action without additional
  restrictive scopes
- **THEN** the call is allowed to proceed to action validation and the shared
  source-write implementation

### Requirement: Benchmark truthfully distinguishes partial source-write implementation

The benchmark SHALL measure the real facade registration path and represent it
as a partial facade including write-gated `sap_write` with exactly
`update_source` and `edit_method`. Full end-state facade behavior MAY remain
projection data. Artifacts SHALL NOT claim live SAP validation, unimplemented
write actions, or default source-write availability.

#### Scenario: Implemented facade measurement includes source writing

- **WHEN** benchmark artifacts are generated
- **THEN** the implemented facade measurement contains `sap_write` from
  `createMcpServer({ toolSurface: 'facade' })` over in-memory MCP transport

#### Scenario: Projection boundary remains explicit

- **WHEN** a consumer reads benchmark JSON or Markdown
- **THEN** the artifact distinguishes implemented partial tools/actions from
  projection-only complete facade behavior, states that source writing is
  mutating and write-gated, keeps create/delete/clone/checkin write behavior
  projection-only, and states that no live SAP validation occurred
