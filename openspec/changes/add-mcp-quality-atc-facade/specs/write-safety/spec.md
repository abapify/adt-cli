## ADDED Requirements

### Requirement: Quality facade ATC action has exact inventory control

The write-safety inventory SHALL contain exact entries for implemented
`sap_quality` actions. Facade `atc_run` SHALL bind exactly to the existing
external execution operation `sap.execution.atc_run` without weakening the
fine-grained `atc_run` or dynamic CLI ATC bindings. MCP invocation
construction SHALL pass the facade action as exact policy evidence.

#### Scenario: Default posture denies facade ATC external execution

- **GIVEN** the default MCP write-safety posture that permits reads but not
  external side effects
- **WHEN** `sap_quality` action `atc_run` is evaluated
- **THEN** the exact inventory binding classifies it as external execution and
  denies it unless the documented risk policy explicitly enables it

#### Scenario: Existing quality posture is unchanged

- **WHEN** `sap_quality` actions `syntax_check`, `lint`, or `unit_tests` are
  evaluated
- **THEN** their existing exact read or external-execution bindings and policy
  posture remain unchanged

#### Scenario: Audit carries facade ATC action evidence

- **WHEN** a facade ATC invocation is evaluated or audited
- **THEN** invocation/audit evidence carries operation `sap_quality` and action
  `atc_run` exactly rather than collapsing it into an unscoped facade or AUnit
  operation

#### Scenario: Fine-grained ATC bindings are unchanged

- **WHEN** fine-grained `atc_run` or CLI ATC is evaluated
- **THEN** its existing `sap.execution.atc_run` binding, risk gates, scoped
  execution requirements, and authorization semantics are unchanged

### Requirement: Facade ATC invocation exposes truthful nested scope evidence

MCP write-safety invocation construction for facade ATC SHALL reuse the same
nested scope evidence semantics as fine-grained ATC. Exact object, package, or
transport evidence SHALL be exposed only when the canonical input makes that
evidence knowable. Evidence SHALL be omitted where expansion is unknowable;
multi-object input SHALL NOT be collapsed into misleading first-object evidence.

#### Scenario: Exact object evidence is exposed

- **WHEN** facade ATC uses a canonical objects scope containing exactly one
  object
- **THEN** invocation evidence carries that object's canonical object type and
  object name through the same nested-scope extraction used by fine-grained ATC

#### Scenario: Exact package or transport evidence is exposed

- **WHEN** facade ATC uses a canonical package or transport_request scope
- **THEN** invocation evidence carries the corresponding package or transport
  selector without treating expansion contents as knowable object evidence

#### Scenario: Unknowable expansion evidence is omitted

- **WHEN** facade ATC uses a multi-object canonical scope or input that cannot
  be represented exactly as one object, package, or transport selector
- **THEN** invocation construction omits misleading singular object evidence
  rather than inventing or narrowing scope

#### Scenario: Qualified object type hints cannot bypass runtime type policy

- **WHEN** facade or fine-grained ATC uses a canonical objects scope whose
  single exact object carries a qualified type hint such as `CLAS/OO`
- **THEN** write-safety evaluation includes the runtime base object type used
  by object URI resolution, so a deny on that runtime type cannot be bypassed;
  the exact qualified input spelling may additionally be evaluated as exact
  operator evidence
