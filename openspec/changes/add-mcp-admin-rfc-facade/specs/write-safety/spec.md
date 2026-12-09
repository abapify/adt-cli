## ADDED Requirements

### Requirement: Typed RFC facade action uses the existing exact inventory identity

The write-safety inventory SHALL bind the facade RFC action exactly to the
existing `sap.execution.rfc_call` identity with risk class
`external_side_effects` and mutation kind `external_call`. It SHALL NOT create
a divergent identity unless source evidence proves the existing identity wrong.
Evidence SHALL include the shared RFC operation implementation used by both the
fine-grained compatibility tool and facade.

#### Scenario: Exact RFC binding

- **WHEN** inventory lookup resolves `sap_admin/rfc`
- **THEN** the matched inventory entry is `sap.execution.rfc_call` with risk
  class `external_side_effects` and mutation kind `external_call`

#### Scenario: Shared implementation evidence

- **WHEN** RFC inventory entry evidence is inspected
- **THEN** it includes the shared RFC operation implementation used by the
  facade and fine-grained tool

#### Scenario: No second inventory identity

- **WHEN** write-safety inventory is inspected for the facade RFC action
- **THEN** no separate facade-specific RFC inventory identity is created

### Requirement: RFC admission remains independently external-side-effects gated

The default read-only posture SHALL deny the facade RFC action before client
resolution or SAP I/O. General write opt-in alone SHALL still deny because
external side effects are separately gated. Write opt-in plus
`allowExternalSideEffects` MAY admit dispatch subject to remaining policy,
destination, and scope constraints.

#### Scenario: Read-only default denies RFC

- **WHEN** a valid-shaped facade RFC invocation is evaluated under the default
  read-only-safe policy
- **THEN** the decision is denied before handler validation, client resolution,
  or SAP I/O through the exact inventory binding

#### Scenario: General write alone does not admit RFC

- **WHEN** a valid-shaped facade RFC invocation is evaluated with general
  writes enabled but external side effects disabled
- **THEN** the decision remains denied with external-side-effects not enabled

#### Scenario: External enablement admits RFC subject to policy

- **WHEN** a valid-shaped facade RFC invocation is evaluated with general
  writes and external side effects enabled
- **THEN** the exact `sap.execution.rfc_call` binding can admit dispatch
  subject to remaining policy and scope constraints

### Requirement: RFC parameters never enter write-safety or audit evidence

Facade RFC write-safety input evidence SHALL be empty. RFC `parameters` and
arbitrary RFC payload values SHALL NOT be copied into write-safety input
evidence, audit evidence, logs, test snapshots, or documentation examples
beyond the existing small mock `REQUTEXT=hello` parity input. Generic control
flags are irrelevant facade input and SHALL be explicitly omitted when supplied.
`functionModule` SHALL NOT be treated as object type or object name policy
evidence.

#### Scenario: Input evidence is empty

- **WHEN** write-safety invocation input is inspected for facade RFC
- **THEN** the input evidence object is empty even when `functionModule`,
  `parameters`, or irrelevant generic control flags were supplied

#### Scenario: Audit evidence excludes RFC payload values

- **WHEN** audit evidence is generated for facade RFC
- **THEN** it does not contain `parameters` or arbitrary RFC payload values

#### Scenario: Function module is not object evidence

- **WHEN** write-safety invocation context is inspected for facade RFC
- **THEN** `functionModule` is not projected as object type, object name,
  package, or transport evidence

### Requirement: Unknown RFC-adjacent and administration actions remain fail closed

Missing, unknown, or unimplemented `sap_admin` actions SHALL continue to fail
closed as unknown/write operations. The RFC inventory binding SHALL apply only
to the exact typed `rfc` action name and SHALL NOT match coarse
`certificates`, generic `operation`/`parameters`, `gcts`, or arbitrary future
strings.

#### Scenario: Unknown action is denied in read-only posture

- **WHEN** a missing or unknown administration action is evaluated under the
  default read-only-safe policy
- **THEN** the decision is denied and marked as unknown/fail-closed rather than
  allowed by the RFC inventory binding

#### Scenario: Projection-only administration is not inventory-bound

- **WHEN** coarse `certificates`, `gcts`, or generic operation dispatch is
  evaluated as a `sap_admin` action
- **THEN** no exact RFC binding admits the action

### Requirement: Session lifecycle inventory treatment remains unchanged

`sap_admin/connect` and `sap_admin/disconnect` SHALL retain their existing exact
bindings to the transport-control local-state mutation inventory. Their
transport-control carveout SHALL remain limited to those exact lifecycle aliases
and SHALL continue to record truthful audit evidence. Adding RFC SHALL NOT
reclassify session lifecycle operations or broaden the carveout to the whole
`sap_admin` tool.

#### Scenario: Connect and disconnect remain local-state inventory mutations

- **WHEN** inventory lookup resolves `sap_admin/connect` or
  `sap_admin/disconnect`
- **THEN** the binding remains on the corresponding session lifecycle entry with
  mutation kind `local_state`

#### Scenario: RFC does not use the transport-control bypass

- **WHEN** the facade RFC action is evaluated
- **THEN** it flows through ordinary write-safety evaluation rather than the
  connect/disconnect transport-control bypass
