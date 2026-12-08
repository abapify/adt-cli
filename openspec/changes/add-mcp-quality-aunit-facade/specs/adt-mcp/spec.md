## ADDED Requirements

### Requirement: Opt-in partial quality facade AUnit slice

The server SHALL implement `sap_quality` as an opt-in production facade over
existing quality behavior. After this slice it SHALL support exactly the
actions `syntax_check`, `lint`, and `unit_tests`. The facade SHALL NOT
implement or advertise `atc_run`, `lint_and_fix`, or `list_rules` as facade
actions. The facade SHALL NOT replace, remove, or deprecate fine-grained
quality tools, and SHALL NOT be advertised in the default `full` surface.

#### Scenario: Exact action enum after AUnit slice

- **WHEN** a client lists `sap_quality` in facade or both mode
- **THEN** the public zod action enum contains exactly `syntax_check`, `lint`,
  and `unit_tests`

#### Scenario: ATC remains projection-only

- **WHEN** benchmark or documentation describes complete quality behavior
- **THEN** ATC remains projection-only and is not represented as implemented
  facade behavior

### Requirement: Facade AUnit reuses fine-grained behavior

The facade SHALL delegate to the same operation implementations used by the
corresponding fine-grained tools. It SHALL NOT copy divergent quality logic or
claim unsupported behavior.

#### Scenario: AUnit preserves fine-grained behavior

- **WHEN** a caller invokes `sap_quality` with action `unit_tests`
- **THEN** the behavior matches `run_unit_tests` exactly where practical,
  including typed AUnit contract use, object URI resolution, result
  normalization/counts/output shape, coverage measurement and statement fetch
  behavior, JaCoCo and sonar-generic formats, warning/failure behavior when
  coverage fetch fails outside safe-execute, safe-execute limit behavior, and
  outcome_unknown/non-deterministic error propagation

#### Scenario: Shared implementation is authoritative

- **WHEN** AUnit behavior changes
- **THEN** fine-grained `run_unit_tests` and facade `unit_tests` dispatch to
  the same implementation rather than copied divergent logic

### Requirement: Quality facade AUnit input validation is deterministic

The public schema SHALL use an exact zod enum for `action`. Action-specific
required inputs SHALL be validated before client resolution or SAP I/O. Unknown
actions SHALL fail validation. Validation errors SHALL identify the invalid
action input without contacting SAP. The facade SHALL NOT expose raw
`objectUri` or `objectUris` escape hatches.

#### Scenario: AUnit object name is required and non-empty

- **WHEN** a caller invokes facade `unit_tests` without `objectName` or with
  an empty objectName
- **THEN** validation returns an error before client resolution or SAP I/O

#### Scenario: AUnit optional inputs match fine-grained inputs

- **WHEN** a caller invokes facade `unit_tests`
- **THEN** optional `objectType`, `withCoverage`, `coverage`, and
  `coverageFormat` have the same accepted values and operational meaning as
  fine-grained `run_unit_tests`

#### Scenario: Coverage aliases disagree

- **WHEN** `withCoverage` and `coverage` are both present with different
  boolean values
- **THEN** the exact fine-grained coverage-options disagreement error behavior
  is preserved before SAP I/O

#### Scenario: Irrelevant union fields are rejected

- **WHEN** facade `unit_tests` receives action-irrelevant quality union fields
  such as `source`, `version`, `lintPreset`, or `ruleOverrides`
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Syntax and lint reject AUnit-only union fields

- **WHEN** facade `syntax_check` or `lint` receives AUnit-only union fields
  such as `withCoverage`, `coverage`, or `coverageFormat`, or `lint` receives
  syntax-only `objectType`/`version`
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Raw URI input is rejected for AUnit

- **WHEN** facade `unit_tests` supplies `objectUri` or `objectUris`
- **THEN** validation rejects the call before client resolution or SAP I/O

### Requirement: Quality facade ATC action remains deferred after AUnit slice

The complete quality facade's `atc_run` action SHALL remain unimplemented in
this slice because it has distinct safe-execute scope semantics. `lint_and_fix`
and `list_rules` also remain unimplemented through the facade.

#### Scenario: Projection boundary remains explicit

- **WHEN** a consumer reads benchmark JSON, Markdown, or generated docs
- **THEN** the artifact distinguishes implemented `unit_tests` from
  projection-only complete quality behavior and states that no live SAP
  validation occurred

### Requirement: Quality facade AUnit authorization uses existing enforcement machinery

`sap_quality` SHALL be registered through the same write-safety,
destination-admission, and scoped-execution wrappers as all other MCP tools.
Its exact action enum SHALL be represented in the server-owned operation-class
catalogue. `syntax_check` and `lint` SHALL be classified as `read`; `unit_tests`
SHALL be classified as `safe_execute`. Ordinary read authority SHALL NOT
dispatch facade `unit_tests`.

#### Scenario: Facade AUnit requires safe-execute authority

- **GIVEN** trusted destination access containing only ordinary read authority
- **WHEN** a caller invokes `sap_quality` with action `unit_tests`
- **THEN** admission denies dispatch before SAP I/O

#### Scenario: Exact signed AUnit grant permits facade dispatch

- **GIVEN** a signed safe-execute envelope for operation identity
  `run_unit_tests`, the `sap_quality` surface, the exact canonical object key,
  and the same normalized coverage options
- **WHEN** a caller invokes facade `unit_tests` with exactly matching inputs
- **THEN** existing scoped execution admission may consume the grant and
  dispatch the shared implementation

#### Scenario: Scoped facade mismatches fail closed

- **WHEN** the object key, object type evidence, coverage flags, coverage
  format, signed tool surface, operation identity, or operation class differs
  from the signed envelope
- **THEN** facade `unit_tests` is denied before grant consumption or SAP I/O

#### Scenario: ATC grant cannot dispatch facade AUnit

- **GIVEN** a signed ATC safe-execute envelope whose operation identity is
  `atc_run`
- **WHEN** a caller attempts facade `unit_tests`
- **THEN** admission fails closed

#### Scenario: Shared operation identity is explicit

- **WHEN** a scoped grant authorizes facade AUnit
- **THEN** the safe-execute policy operationId remains `run_unit_tests` as the
  shared operation identity and is never interpreted as an ATC grant

#### Scenario: Scoped syntax and lint remain fail-closed

- **WHEN** scoped execution policy does not truthfully support the resource
  shape of `sap_quality` `syntax_check` or `lint`
- **THEN** those facade actions are not dispatched through that scoped policy
