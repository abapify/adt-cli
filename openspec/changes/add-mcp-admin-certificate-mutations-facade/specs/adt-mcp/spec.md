## ADDED Requirements

### Requirement: Exactly two typed STRUST certificate mutation facade actions

The server SHALL implement exactly two additional `sap_admin` actions:
`certificates_upload` and `certificates_delete`. The public enum order SHALL
match the scenario below exactly. Only those two typed certificate mutation
actions are added; all other administration surfaces remain unimplemented and
unadvertised.

#### Scenario: Exact public action enum

- **WHEN** a caller inspects `sap_admin` through tools/list on a facade-enabled
  surface
- **THEN** the action enum is exactly `connect`, `disconnect`, `system_info`,
  `discovery`, `flp_list_catalogs`, `flp_list_groups`, `flp_list_tiles`,
  `flp_get_tile`, `certificates_list_pses`, `certificates_list`,
  `certificates_upload`, and `certificates_delete` in that order

#### Scenario: Coarse and generic administration remain absent

- **WHEN** a caller supplies coarse `certificates`, `gcts`, `rfc`, or generic
  `operation`/`parameters` dispatch
- **THEN** the implemented facade does not accept or dispatch that action

#### Scenario: Existing implemented actions remain unchanged

- **WHEN** regression tests invoke the existing ten facade actions
- **THEN** their behavior, output shapes, validation, safety classification,
  and dispatch remain unchanged

### Requirement: Fine-grained mutation tools remain compatibility production tools

The fine-grained `upload_cert` and `delete_cert` tools SHALL remain registered
production MCP tools. They SHALL become thin adapters over shared certificate
operation implementations and SHALL preserve their existing PEM pre-check,
endpoint selection, success JSON, error prefixes, and public registration
behavior for every tested input.

#### Scenario: Fine-grained registration remains

- **WHEN** the default or combined MCP surface lists tools
- **THEN** `upload_cert` and `delete_cert` remain registered with their existing
  names

#### Scenario: Fine-grained output remains unchanged

- **WHEN** fine-grained STRUST mutation tools execute against existing mock
  fixtures
- **THEN** their JSON output and exact compatibility `upload_cert failed:` /
  `delete_cert failed:` error prefixes are unchanged while using the shared
  implementation

### Requirement: Facade certificate mutations exactly reuse fine-grained behavior

Each facade mutation action SHALL delegate through explicit static dispatch to
the same shared operation implementation as the corresponding fine-grained
tool. For input valid under the documented facade contract it SHALL preserve
the same client resolution behavior, typed-contract endpoint selection, method,
body behavior, success JSON, error-prefix behavior, and absence of extra endpoint
calls. It SHALL NOT fabricate metadata or add facade-specific payload fields.

#### Scenario: Upload parity

- **WHEN** valid fine-grained `upload_cert` and facade `certificates_upload`
  calls execute against equivalent mock state
- **THEN** both use the same typed certificate-upload endpoint and method and
  return exactly equal JSON text or parsed payloads

#### Scenario: Delete parity

- **WHEN** valid fine-grained `delete_cert` and facade `certificates_delete`
  calls execute against equivalent mock state
- **THEN** both use the same typed certificate-delete endpoint and method and
  return exactly equal JSON text or parsed payloads, including the exact
  fine-grained `{ ok: true, context, applic, certId }` success shape

#### Scenario: SSLC DFAULT endpoint evidence

- **WHEN** parity evidence uses `context` `SSLC` and `applic` `DFAULT`
- **THEN** mock request evidence shows both upload calls use the exact SSLC
  DFAULT certificate-upload endpoint and both delete calls use the exact SSLC
  DFAULT certificate-delete endpoint where practical in the existing mock
  harness

#### Scenario: Error-prefix parity

- **WHEN** shared certificate mutation execution reaches an error boundary
- **THEN** facade output preserves the exact fine-grained error text prefix for
  the corresponding action rather than introducing a generic facade prefix

### Requirement: Certificate mutation validation precedes client resolution

`certificates_upload` SHALL accept connection/session routing fields plus
required non-empty `context`, `applic`, and `pem`. `certificates_delete` SHALL
accept connection/session routing fields plus required non-empty `context`,
`applic`, and `certId`. Cross-action, irrelevant, unknown, mutation-field
leakage, and raw URI fields SHALL be rejected before client resolution,
destination lease creation, or SAP I/O. Invalid input SHALL NOT be silently
stripped.

#### Scenario: Upload requires exact mutation fields

- **WHEN** facade `certificates_upload` omits `context`, `applic`, or `pem`, or
  supplies any of them as an empty string
- **THEN** validation rejects the call before client resolution

#### Scenario: Delete requires exact mutation fields

- **WHEN** facade `certificates_delete` omits `context`, `applic`, or `certId`,
  or supplies any of them as an empty string
- **THEN** validation rejects the call before client resolution

#### Scenario: Cross-action mutation fields are rejected

- **WHEN** upload receives `certId`, delete receives `pem`, or either action
  receives read-only/system/FLP/raw-URI/unknown fields
- **THEN** validation rejects the call before client resolution

#### Scenario: Non-PEM input preserves exact behavior

- **WHEN** upload input passes facade shape validation but does not contain
  `BEGIN CERTIFICATE`
- **THEN** execution preserves the exact fine-grained pre-client-resolution
  error text `upload_cert failed: pem argument is not a PEM-encoded certificate`

#### Scenario: Facade-only validation hardening is documented

- **WHEN** documentation describes the facade contract
- **THEN** it states that action-specific validation requires non-empty
  mutation identifiers before client resolution and that this validation
  ordering/explicitness is facade-only hardening because fine-grained
  compatibility schemas only require strings

### Requirement: Typed certificate mutations are write operations in normal enforcement

Exactly the two typed certificate mutation facade actions SHALL be classified
as `write` in the server operation-class catalogue. Unknown, missing, or
unimplemented administration actions SHALL fail closed as write. The
implementation SHALL NOT bypass destination admission, write-safety evaluation,
audit recording, or scoped execution wrappers.

#### Scenario: Mutation actions classify as write

- **WHEN** operation-class resolution evaluates `certificates_upload` or
  `certificates_delete`
- **THEN** each action is classified as write

#### Scenario: Unknown actions fail closed

- **WHEN** operation-class resolution evaluates a missing, unknown,
  unimplemented, coarse certificate, gcts, rfc, or generic administration action
- **THEN** the result remains the fail-closed write class

#### Scenario: Scoped wrappers remain active

- **WHEN** certificate mutation facade calls execute in destination or scoped
  mode
- **THEN** destination admission and scoped execution checks run through the
  existing wrappers before handler execution

### Requirement: No confirmation activation rollback or broadened mutation semantics

The facade mutations SHALL be exact aliases for valid inputs under the
documented contract. They SHALL NOT introduce confirmation prompts, activation,
rollback, transactional orchestration, additional endpoint calls, or implicit
safety semantics beyond existing write-safety admission.

#### Scenario: No facade confirmation semantics

- **WHEN** facade delete executes valid input under required write-safety
  enablement
- **THEN** it performs the shared delete operation directly and documentation
  does not claim CLI confirmation semantics exist in MCP

### Requirement: STRUST mutation facade has a truthful CLI and fixture boundary

This slice SHALL NOT create CLI commands for the two certificate mutation
facade actions and SHALL NOT fabricate unsupported parity. Documentation SHALL
truthfully state that exact canonical CLI STRUST mutation commands already
exist and that facade parity is transitive mock evidence through exact
fine-grained equality, not a new CLI surface or live validation.

#### Scenario: Existing CLI boundary is truthful

- **WHEN** documentation or benchmark evidence describes the two certificate
  mutation facade actions
- **THEN** it states that exact canonical CLI STRUST mutation commands already
  exist, that this slice creates no CLI command, and that any parity claim is
  bounded mock evidence through the fine-grained MCP tools

#### Scenario: Transitive CLI parity evidence

- **WHEN** the existing CLI↔MCP STRUST parity harness runs
- **THEN** facade output equals fine-grained output for both mutation actions,
  so CLI↔facade parity is transitive through the established CLI↔fine-grained
  parity chain

#### Scenario: CLI confirmation remains CLI-only

- **WHEN** the parity harness covers delete without `-y`
- **THEN** the existing CLI no-op behavior remains unchanged and no MCP
  confirmation behavior is claimed

#### Scenario: Synthetic mock-only evidence boundary

- **WHEN** behavioral evidence is reported
- **THEN** it is identified as unit, fixture, static-registration, CLI parity,
  or in-process mock HTTP evidence; it states that the STRUST fixtures are
  TODO-synthetic because sapcli uses RFC rather than ADT and no real ADT capture
  was available; and no live SAP/BTP validation is claimed
