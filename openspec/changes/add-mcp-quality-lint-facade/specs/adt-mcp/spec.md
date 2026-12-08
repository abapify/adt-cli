## ADDED Requirements

### Requirement: Opt-in quality facade lint helper slice

The server SHALL implement `sap_quality` as an opt-in partial quality facade
whose public action enum is exactly `syntax_check`, `lint`, `unit_tests`,
`atc_run`, `lint_and_fix`, and `list_rules` in that order. The facade SHALL NOT
be advertised in the default `full` surface, SHALL NOT remove or deprecate
fine-grained quality tools, and SHALL NOT implement unrelated end-state facade
actions in this slice.

#### Scenario: Exact quality action enum after lint helper slice

- **WHEN** a client lists `sap_quality` in facade or both mode without a
  narrower authorization projection
- **THEN** the public zod action enum contains exactly `syntax_check`, `lint`,
  `unit_tests`, `atc_run`, `lint_and_fix`, and `list_rules` in that order

#### Scenario: Default surface remains facade-free

- **WHEN** a client lists tools in the default `full` mode
- **THEN** `sap_quality` remains absent

### Requirement: Facade lint helpers reuse fine-grained behavior

Facade `lint_and_fix` and `list_rules` SHALL delegate to the exact shared
`executeLintOperation` implementation used by fine-grained `lint_abap`. The
facade SHALL NOT copy lint, fixing, or rule-listing logic, and fine-grained
`lint_abap` behavior SHALL remain unchanged.

#### Scenario: Lint fixing output parity

- **WHEN** a caller invokes fine-grained `lint_abap` action `lint_and_fix` and
  facade `sap_quality` action `lint_and_fix` with the same canonical source,
  object name, lint preset, and rule overrides
- **THEN** both outputs are equivalent

#### Scenario: Rule listing output parity

- **WHEN** a caller invokes fine-grained `lint_abap` action `list_rules` and
  facade `sap_quality` action `list_rules` with the same canonical optional
  object name, lint preset, and rule overrides
- **THEN** both outputs are equivalent

#### Scenario: Shared lint implementation is authoritative

- **WHEN** lint fixing or rule-listing behavior changes
- **THEN** fine-grained `lint_abap` and facade lint helper actions continue to
  dispatch to the same implementation rather than copied divergent logic

### Requirement: Quality lint helper input validation is deterministic

Facade `lint_and_fix` SHALL require `source` and accept optional `objectName`,
`lintPreset`, and `ruleOverrides`. Facade `list_rules` SHALL accept optional
`objectName`, `lintPreset`, and `ruleOverrides` and SHALL NOT semantically
require or accept `source`. Action-specific validation SHALL run before client
resolution, credential resolution, or SAP I/O.

#### Scenario: Lint fixing requires source before client resolution

- **WHEN** a caller invokes facade `lint_and_fix` without `source`
- **THEN** validation returns an error before any client resolution or SAP I/O

#### Scenario: Rule listing does not require source

- **WHEN** a caller invokes facade `list_rules` without `source` and with only
  valid optional lint context fields
- **THEN** validation succeeds and the local rule-listing operation executes
  without client resolution or SAP I/O

#### Scenario: Source is irrelevant to rule listing

- **WHEN** a caller supplies `source` to facade `list_rules`
- **THEN** validation rejects the call before execution because `source` is
  action-irrelevant

#### Scenario: Lint helpers reject syntax ATC and AUnit union fields

- **WHEN** facade `lint_and_fix` or `list_rules` receives syntax-only fields
  such as `objectType` or `version`, AUnit-only fields such as `withCoverage`,
  `coverage`, or `coverageFormat`, or ATC-only fields such as `scope` or
  `variant`
- **THEN** validation rejects the call before execution

#### Scenario: Existing quality actions reject lint helper inputs consistently

- **WHEN** facade `syntax_check`, `lint`, `unit_tests`, or `atc_run` receives
  action-irrelevant lint helper fields
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Raw URI input is rejected for every quality action

- **WHEN** any facade quality action supplies `objectUri` or `objectUris`
- **THEN** validation rejects the call before client resolution or SAP I/O

### Requirement: Quality lint helpers are local pure read operations

Facade `lint_and_fix` and `list_rules` SHALL execute locally without resolving
an SAP client, credentials, destination context, or performing SAP I/O. They
SHALL be classified as `read` operations in the operation-class/scope
catalogue. They SHALL NOT be bound to SAP external mutation or external
execution inventory entries because they do not mutate SAP repository state or
execute code in SAP.

#### Scenario: Lint fixing is local-only

- **WHEN** facade `lint_and_fix` executes with valid input
- **THEN** no client factory, credential resolution, destination lease, or SAP
  request is invoked

#### Scenario: Rule listing is local-only

- **WHEN** facade `list_rules` executes with valid input
- **THEN** no client factory, credential resolution, destination lease, or SAP
  request is invoked

#### Scenario: Read projection includes lint helpers

- **WHEN** a read-authorized caller receives the projected `sap_quality`
  action enum
- **THEN** `syntax_check`, `lint`, `lint_and_fix`, and `list_rules` are visible
  as read actions while safe-execute actions remain excluded

#### Scenario: No external mutation binding

- **WHEN** write-safety inventory is evaluated for facade `lint_and_fix` or
  `list_rules`
- **THEN** neither action is bound to an SAP external mutation or external
  execution operation, and both are represented only by exact read inventory

### Requirement: Benchmark and documentation evidence boundaries remain truthful

Benchmark and generated documentation SHALL state that facade `lint_and_fix`
and `list_rules` are implemented local lint helper actions. They SHALL
continue to state that the complete multi-tool facade remains projection-only
because other end-state tools/actions remain incomplete. They SHALL NOT claim
live SAP/BTP validation.

#### Scenario: Benchmark text distinguishes implemented helpers from projection

- **WHEN** benchmark evidence text describes facade implementation status
- **THEN** it names `lint_and_fix` and `list_rules` as implemented local lint
  helper actions and does not describe them as projection-only

#### Scenario: Complete facade remains projection-only

- **WHEN** benchmark or documentation describes the complete end-state facade
- **THEN** it remains identified as projection-only because unrelated facade
  tools/actions remain incomplete

#### Scenario: No live validation claim

- **WHEN** benchmark or generated documentation describes validation evidence
- **THEN** it does not claim live SAP/BTP validation
