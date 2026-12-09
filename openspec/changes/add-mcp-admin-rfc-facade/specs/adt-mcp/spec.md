## ADDED Requirements

### Requirement: Partial administration facade implements exactly one typed RFC action

The `sap_admin` facade SHALL implement exactly the thirteen actions enumerated
in the exact-order scenario below. This change SHALL add only typed `rfc` and
SHALL NOT implement `gcts`, coarse `certificates`, generic
`operation`/`parameters` dispatch, confirmation, activation, rollback, or any
other administration action.

#### Scenario: Exact implemented action order

- **WHEN** the production `sap_admin` registration or input schema is inspected
- **THEN** the action enum is exactly `connect`, `disconnect`, `system_info`,
  `discovery`, `flp_list_catalogs`, `flp_list_groups`, `flp_list_tiles`,
  `flp_get_tile`, `certificates_list_pses`, `certificates_list`,
  `certificates_upload`, `certificates_delete`, `rfc` in that order

#### Scenario: Static dispatch

- **WHEN** facade dispatch is inspected or exercised
- **THEN** `rfc` is an explicit static typed action branch rather than dynamic
  service, endpoint, operation, or function dispatch

#### Scenario: Projection-only administration remains absent

- **WHEN** `gcts`, coarse `certificates`, or generic operation dispatch is used
  as a `sap_admin` action
- **THEN** the production facade does not implement or dispatch that action

### Requirement: Fine-grained call_rfc remains a compatibility production tool

`call_rfc` SHALL remain registered as a production MCP tool. It SHALL become a
thin adapter over the shared RFC operation implementation and SHALL preserve
its existing endpoint/client selection, success JSON, validation order,
structured `SOAP_FAULT`/`TRANSPORT_UNAVAILABLE` output shapes, and exact
generic `call_rfc failed:` error prefix for every tested input.

#### Scenario: Fine-grained registration remains

- **WHEN** the default or combined MCP surface lists tools
- **THEN** `call_rfc` remains registered with its existing name

#### Scenario: Fine-grained output remains unchanged

- **WHEN** fine-grained `call_rfc` executes against existing mock fixtures
- **THEN** its success output and compatibility error behavior are unchanged
  while using the shared implementation

### Requirement: Facade RFC exactly reuses fine-grained behavior

The facade `rfc` action SHALL delegate through explicit static dispatch to the
same shared operation implementation as fine-grained `call_rfc`. For input
valid under the documented facade contract it SHALL preserve exact fine-grained
resolution, transport, success, error, and no-extra-call behavior detailed in
the scenarios below. It SHALL NOT fabricate metadata or add facade-specific
response fields.

#### Scenario: Success parity

- **WHEN** valid fine-grained `call_rfc` and facade `rfc` calls execute against
  equivalent mock state under required write and external-side-effects
  enablement
- **THEN** both use the same SOAP-over-HTTP RFC endpoint and return exactly
  equal JSON text or parsed payloads

#### Scenario: Client override parity

- **WHEN** valid fine-grained and facade calls provide the optional routing
  `client` field
- **THEN** both use that value as the exact sap-client query override while
  preserving the same client-resolution semantics

#### Scenario: Structured error parity

- **WHEN** shared RFC execution reaches a SOAP fault or transport-unavailable
  boundary
- **THEN** facade output preserves the exact fine-grained structured
  `SOAP_FAULT` or `TRANSPORT_UNAVAILABLE` JSON shape

#### Scenario: Generic error-prefix parity

- **WHEN** shared RFC execution reaches any other tested error boundary
- **THEN** facade output preserves the exact fine-grained `call_rfc failed:`
  text prefix rather than introducing a generic facade prefix

### Requirement: RFC validation precedes client resolution

Facade `rfc` SHALL accept connection/session routing fields plus required
non-empty `functionModule` and optional object-valued `parameters`. Cross-action,
irrelevant, unknown, mutation-field leakage, and raw URI fields SHALL be
rejected before client resolution, destination lease creation where applicable,
or SAP I/O. Invalid input SHALL NOT be silently stripped. The optional routing
`client` field SHALL remain the exact fine-grained sap-client override.

#### Scenario: Missing or empty function module is rejected

- **WHEN** facade `rfc` omits `functionModule` or supplies it as an empty
  string
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Malformed parameters are rejected

- **WHEN** facade `rfc` supplies `parameters` as a scalar, array, or null
- **THEN** schema validation rejects the call before client resolution or SAP
  I/O

#### Scenario: Cross-action and raw URI fields are rejected

- **WHEN** facade `rfc` receives certificate, FLP, system/discovery, mutation,
  raw URI, or unknown fields
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: RFC fields do not leak across actions

- **WHEN** any non-RFC facade action receives `functionModule` or `parameters`
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Facade-only validation hardening is documented

- **WHEN** documentation describes the facade contract
- **THEN** it states that action-specific validation requires a non-empty
  `functionModule` before client resolution and that this is facade-only
  hardening because the fine-grained compatibility schema only requires a
  string

### Requirement: RFC facade action is a write operation in normal enforcement

Exactly the typed `rfc` facade action SHALL be classified as `write` in the
server operation-class catalogue. Unknown, missing, or unimplemented
administration actions SHALL fail closed as write. The implementation SHALL NOT
bypass destination admission, write-safety evaluation, audit recording, or
scoped execution wrappers.

#### Scenario: RFC action classifies as write

- **WHEN** operation-class resolution evaluates facade `rfc`
- **THEN** the action is classified as write

#### Scenario: Unknown actions fail closed

- **WHEN** operation-class resolution evaluates a missing, unknown,
  unimplemented, coarse certificate, gcts, or generic administration action
- **THEN** the result remains the fail-closed write class

#### Scenario: Scoped wrappers remain active

- **WHEN** facade RFC calls execute in destination or scoped mode
- **THEN** destination admission and scoped execution checks run through the
  existing wrappers before handler execution

### Requirement: No confirmation activation rollback or broadened invocation semantics

The facade RFC action SHALL be an exact alias for valid inputs under the
documented contract. It SHALL NOT introduce confirmation prompts, activation,
rollback, transactional orchestration, additional endpoint calls, or implicit
safety semantics beyond existing write-safety admission.

#### Scenario: No facade orchestration

- **WHEN** facade `rfc` executes valid input under required write-safety
  enablement
- **THEN** it performs the shared RFC invocation directly and documentation
  does not claim confirmation, activation, or rollback semantics exist in MCP

### Requirement: RFC facade has a truthful CLI and fixture boundary

This slice SHALL NOT create CLI commands for the facade RFC action and SHALL
NOT fabricate unsupported parity. Documentation SHALL truthfully state that the
exact canonical CLI `adt rfc` command already exists and that facade parity is
transitive mock evidence through exact fine-grained equality, not a new CLI
surface or live validation.

#### Scenario: Existing CLI boundary is truthful

- **WHEN** documentation or benchmark evidence describes the facade RFC action
- **THEN** it states that exact canonical CLI `adt rfc` already exists, that
  this slice creates no CLI command, and that any parity claim is bounded mock
  evidence through the fine-grained MCP tool

#### Scenario: Transitive CLI parity evidence

- **WHEN** the existing CLI↔MCP RFC parity harness runs
- **THEN** facade output equals fine-grained output, so CLI↔facade parity is
  transitive through the established CLI↔fine-grained parity chain

#### Scenario: Synthetic mock-only evidence boundary

- **WHEN** behavioral evidence is reported
- **THEN** it is identified as unit, fixture, static-registration, CLI parity,
  or in-process mock HTTP evidence; it states that the mock `/sap/bc/soap/rfc`
  route is synthetic and only covers STFC_CONNECTION-like echo behavior; and no
  live SAP/BTP validation is claimed
