## ADDED Requirements

### Requirement: Opt-in partial quality facade ATC slice

The server SHALL implement `sap_quality` as an opt-in production facade over
existing quality behavior. After this slice it SHALL support exactly the
actions `syntax_check`, `lint`, `unit_tests`, and `atc_run`. The facade SHALL
NOT implement or advertise `lint_and_fix` or `list_rules` as facade actions.
The facade SHALL NOT replace, remove, or deprecate fine-grained quality tools,
and SHALL NOT be advertised in the default `full` surface.

#### Scenario: Exact action enum after ATC slice

- **WHEN** a client lists `sap_quality` in facade or both mode
- **THEN** the public zod action enum contains exactly `syntax_check`, `lint`,
  `unit_tests`, and `atc_run`

#### Scenario: Unimplemented quality actions remain projection-only

- **WHEN** benchmark or documentation describes complete quality behavior
- **THEN** `lint_and_fix` and `list_rules` remain projection-only and are not
  represented as implemented facade behavior

### Requirement: Facade ATC reuses fine-grained behavior

The facade SHALL delegate to the same ATC operation implementation used by the
fine-grained `atc_run` tool. It SHALL NOT copy divergent ATC logic or claim
unsupported behavior.

#### Scenario: ATC preserves fine-grained behavior

- **WHEN** a caller invokes `sap_quality` with action `atc_run`
- **THEN** the behavior matches `atc_run` exactly where practical, including
  canonical scope validation, object URI resolution, default/check variant
  resolution, worklist creation/run/fetch flow, canonical finding
  normalization, category enrichment and documentation resolution, URI-free
  output, `maxFindings` safe-execute limits, and outcome_unknown or
  non-deterministic error propagation

#### Scenario: Shared ATC implementation is authoritative

- **WHEN** ATC behavior changes
- **THEN** fine-grained `atc_run` and facade `atc_run` dispatch to the same
  implementation rather than copied divergent logic

### Requirement: Quality facade ATC input validation is deterministic

The public schema SHALL use an exact zod enum for `action`. Facade ATC input
SHALL match fine-grained ATC input: a canonical nested `scope` discriminated
union whose kind is `package`, `transport_request`, or `objects`, plus optional
`variant` and connection/session fields. It SHALL NOT expose raw `objectUri` or
`objectUris` escape hatches. Action-specific validation SHALL run before
client resolution or SAP I/O.

#### Scenario: ATC scope is required and canonical

- **WHEN** a caller invokes facade `atc_run` without `scope` or with an object
  that is not one of the canonical package, transport_request, or objects
  discriminated-union forms
- **THEN** validation returns an error before client resolution or SAP I/O

#### Scenario: ATC optional variant matches fine-grained input

- **WHEN** a caller invokes facade `atc_run` with optional `variant`
- **THEN** the accepted values and operational meaning match fine-grained
  `atc_run`

#### Scenario: ATC rejects other quality union fields

- **WHEN** facade `atc_run` receives action-irrelevant quality union fields
  such as `objectName`, `objectType`, `version`, `source`, `lintPreset`,
  `ruleOverrides`, `withCoverage`, `coverage`, or `coverageFormat`
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Syntax lint and AUnit reject ATC union fields

- **WHEN** facade `syntax_check`, `lint`, or `unit_tests` receives ATC-only
  union fields `scope` or `variant`
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Raw URI input is rejected for every quality action

- **WHEN** any facade quality action supplies `objectUri` or `objectUris`
- **THEN** validation rejects the call before client resolution or SAP I/O

### Requirement: Quality facade ATC authorization uses existing enforcement machinery

`sap_quality` SHALL be registered through the same write-safety,
destination-admission, and scoped-execution wrappers as all other MCP tools.
Its exact action enum SHALL be represented in the server-owned operation-class
catalogue. `syntax_check` and `lint` SHALL be classified as `read`;
`unit_tests` and `atc_run` SHALL be classified as `safe_execute`. Ordinary
read authority SHALL NOT dispatch either safe-execute action.

#### Scenario: Facade ATC requires safe-execute authority

- **GIVEN** trusted destination access containing only ordinary read authority
- **WHEN** a caller invokes `sap_quality` with action `atc_run`
- **THEN** admission denies dispatch before SAP I/O

#### Scenario: Exact signed ATC grant permits facade dispatch

- **GIVEN** a signed safe-execute envelope whose operation identity is exactly
  `atc_run`, whose public surface is exactly `sap_quality`, and whose exact
  canonical resource keys and count/variant limits match the invocation
- **WHEN** a caller invokes facade `atc_run` with exactly matching inputs
- **THEN** existing scoped execution admission may consume the grant and
  dispatch the shared implementation

#### Scenario: Scoped facade ATC mismatches fail closed

- **WHEN** the object keys, object count, variant/count policy dimensions,
  signed tool surface, operation identity, or operation class
  differs from the signed envelope
- **THEN** facade `atc_run` is denied before grant consumption or SAP I/O

#### Scenario: Package and transport scopes fail closed in scoped execution

- **WHEN** scoped facade or fine-grained ATC receives a package or
  transport-request scope, including a package object reference inside an
  `objects` scope, whose signed object expansion cannot be known before SAP
  I/O
- **THEN** admission is denied before grant consumption or SAP I/O

#### Scenario: ATC and AUnit grants are not interchangeable

- **GIVEN** a signed ATC safe-execute envelope whose operation identity is
  `atc_run`
- **WHEN** a caller attempts facade `unit_tests`
- **THEN** admission fails closed
- **GIVEN** a signed AUnit safe-execute envelope whose operation identity is
  `run_unit_tests`
- **WHEN** a caller attempts facade `atc_run`
- **THEN** admission fails closed

#### Scenario: Safe-execute surface names are exact

- **WHEN** safe-execute operation surface metadata is evaluated
- **THEN** operation identity `atc_run` is allowed on exactly `atc_run` and
  `sap_quality`, and operation identity `run_unit_tests` remains allowed on
  exactly `run_unit_tests` and `sap_quality`

#### Scenario: Scoped syntax and lint remain fail-closed

- **WHEN** scoped execution policy does not truthfully support the resource
  shape of `sap_quality` `syntax_check` or `lint`
- **THEN** those facade actions are not dispatched through that scoped policy
