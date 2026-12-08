## ADDED Requirements

### Requirement: Quality facade AUnit action has exact inventory control

The write-safety inventory SHALL contain source-backed exact entries for every
implemented `sap_quality` action. `syntax_check` and `lint` SHALL remain
read-only/none-mutating controls. `unit_tests` SHALL bind exactly to the
existing external execution operation `sap.execution.unit_tests` without
weakening the fine-grained `run_unit_tests` or CLI `aunit` bindings. MCP
invocation construction SHALL pass the facade action as exact policy evidence.

#### Scenario: Default posture denies facade AUnit external execution

- **GIVEN** the default MCP write-safety posture that permits reads but not
  external side effects
- **WHEN** `sap_quality` action `unit_tests` is evaluated
- **THEN** the exact inventory binding classifies it as external execution and
  denies it unless the documented risk policy explicitly enables it

#### Scenario: Quality read posture is unchanged

- **WHEN** `sap_quality` actions `syntax_check` or `lint` are evaluated
- **THEN** their existing exact read bindings and allow posture remain
  unchanged

#### Scenario: Audit carries action evidence

- **WHEN** a facade AUnit invocation is evaluated or audited
- **THEN** invocation/audit evidence carries operation `sap_quality` and action
  `unit_tests` exactly rather than collapsing it into an unscoped facade or
  ATC operation

#### Scenario: Fine-grained bindings are unchanged

- **WHEN** fine-grained `run_unit_tests` or CLI `aunit` is evaluated
- **THEN** its existing `sap.execution.unit_tests` binding, risk gates, scoped
  execution requirements, and authorization semantics are unchanged
