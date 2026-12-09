## ADDED Requirements

### Requirement: Exactly two typed STRUST administration facade actions

The server SHALL implement exactly two additional read-only `sap_admin`
actions: `certificates_list_pses` and `certificates_list`. The public enum
order SHALL be exactly `connect`, `disconnect`, `system_info`, `discovery`,
`flp_list_catalogs`, `flp_list_groups`, `flp_list_tiles`, `flp_get_tile`,
`certificates_list_pses`, `certificates_list`. All other administration
surfaces SHALL remain unimplemented and unadvertised.

#### Scenario: Exact public action enum

- **WHEN** a caller inspects `sap_admin` through tools/list on a facade-enabled
  surface
- **THEN** the action enum is exactly `connect`, `disconnect`, `system_info`,
  `discovery`, `flp_list_catalogs`, `flp_list_groups`, `flp_list_tiles`,
  `flp_get_tile`, `certificates_list_pses`, and `certificates_list` in that
  order

#### Scenario: Generic certificate administration remains absent

- **WHEN** a caller supplies coarse `certificates`, `certificates_upload`,
  `certificates_delete`, `gcts`, `rfc`, or a generic operation-dispatch action
- **THEN** the implemented facade does not accept or dispatch that action

#### Scenario: Existing implemented actions remain unchanged

- **WHEN** regression tests invoke `connect`, `disconnect`, `system_info`,
  `discovery`, or the four FLP actions
- **THEN** their behavior, output shapes, validation, safety classification,
  and dispatch remain unchanged

### Requirement: Fine-grained STRUST tools remain compatibility production tools

The fine-grained `list_pses` and `list_certs` tools SHALL remain registered
production MCP tools. They SHALL be thin adapters over shared certificate
operation implementations and SHALL preserve their existing endpoint selection,
success JSON, error prefixes, and public registration behavior for every tested
input.

#### Scenario: Fine-grained registration remains

- **WHEN** the default or combined MCP surface lists tools
- **THEN** `list_pses` and `list_certs` remain registered with their existing
  names

#### Scenario: Fine-grained output remains unchanged

- **WHEN** fine-grained STRUST tools execute against existing mock fixtures
- **THEN** their JSON output and compatibility `list_pses failed:` /
  `list_certs failed:` error prefixes are unchanged while using the shared
  implementation

### Requirement: Facade certificate actions exactly reuse fine-grained behavior

Each facade certificate action SHALL delegate to the same shared operation
implementation as the corresponding fine-grained tool. For valid input the
facade SHALL preserve the same client resolution behavior, typed-contract
endpoint selection, success JSON, error-prefix behavior, and absence of extra
endpoint calls. It SHALL NOT fabricate metadata or add facade-specific payload
fields.

#### Scenario: PSE list parity

- **WHEN** valid fine-grained `list_pses` and facade `certificates_list_pses`
  calls execute against equivalent mock state
- **THEN** both use `/sap/bc/adt/system/security/pses` and return exactly equal
  parsed JSON payloads

#### Scenario: Certificate list parity

- **WHEN** valid fine-grained `list_certs` and facade `certificates_list`
  calls supply the same `context` and `applic`
- **THEN** both use the typed certificate-list endpoint for that exact PSE and
  return exactly equal parsed JSON payloads

#### Scenario: SSLC DFAULT endpoint evidence

- **WHEN** parity evidence uses `context` `SSLC` and `applic` `DFAULT`
- **THEN** mock request evidence shows both calls use
  `/sap/bc/adt/system/security/pses/SSLC/DFAULT/certificates`

#### Scenario: Error-prefix parity

- **WHEN** shared certificate execution reaches an error boundary
- **THEN** facade output preserves the exact fine-grained error text prefix for
  the corresponding action rather than introducing a generic facade prefix

### Requirement: Certificate action validation precedes client resolution

`certificates_list_pses` SHALL accept only routing fields.
`certificates_list` SHALL also require non-empty `context` and `applic`.
Cross-action, irrelevant, unknown, certificate-mutation, and raw URI fields
SHALL be rejected before client resolution, destination lease creation, or SAP
I/O. Invalid input SHALL NOT be silently stripped.

#### Scenario: PSE listing rejects certificate identifiers and mutations

- **WHEN** `certificates_list_pses` receives `context`, `applic`, `pem`,
  `certId`, `scope`, `filter`, `catalogId`, `tileId`, `objectUri`,
  `objectUris`, or an unknown field
- **THEN** validation rejects the call before client resolution

#### Scenario: Certificate context and application are required and non-empty

- **WHEN** facade `certificates_list` omits `context` or `applic`, or supplies
  either field as an empty string
- **THEN** validation rejects the call before client resolution

#### Scenario: Certificate listing rejects unrelated fields

- **WHEN** `certificates_list` receives `scope`, `filter`, `catalogId`,
  `tileId`, certificate mutation fields, raw URI fields, or unknown fields
- **THEN** validation rejects the call before client resolution

#### Scenario: Facade-only validation hardening is documented

- **WHEN** documentation describes the facade contract
- **THEN** it states that action-specific validation requires non-empty
  `context` and `applic` before client resolution and that this validation
  ordering/explicitness is facade-only hardening while fine-grained tools keep
  compatibility behavior

### Requirement: Typed certificate actions are read operations in normal enforcement

Exactly the two typed certificate facade actions SHALL be classified as `read`
in the server operation-class catalogue. Unknown, missing, or unimplemented
administration actions SHALL fail closed as write. The implementation SHALL NOT
bypass destination admission, write-safety evaluation, audit recording, or
scoped execution wrappers.

#### Scenario: Typed actions classify as read

- **WHEN** operation-class resolution evaluates `certificates_list_pses` or
  `certificates_list`
- **THEN** each action is classified as read

#### Scenario: Unknown actions fail closed

- **WHEN** operation-class resolution evaluates a missing, unknown,
  unimplemented, certificate-mutation, coarse certificate, or generic
  administration action
- **THEN** the result remains the fail-closed write class

#### Scenario: Scoped wrappers remain active

- **WHEN** certificate facade calls execute in destination or scoped mode
- **THEN** destination admission and scoped execution checks run through the
  existing wrappers before handler execution

### Requirement: STRUST facade has a truthful CLI and fixture boundary

This slice SHALL NOT create CLI commands for the two certificate facade actions
and SHALL NOT fabricate unsupported parity. Documentation SHALL truthfully
state that exact canonical CLI STRUST read commands already exist and that
facade parity is transitive mock evidence through exact fine-grained equality,
not a new CLI surface or live validation.

#### Scenario: Existing CLI boundary is truthful

- **WHEN** documentation or benchmark evidence describes the two certificate
  facade actions
- **THEN** it states that exact canonical CLI STRUST read commands already
  exist, that this slice creates no CLI command, and that any parity claim is
  bounded mock evidence through the fine-grained MCP tools

#### Scenario: Transitive CLI parity evidence

- **WHEN** the existing CLI↔MCP STRUST parity harness runs
- **THEN** facade output equals fine-grained output for both read actions, so
  CLI↔facade parity is transitive through the established CLI↔fine-grained
  parity chain

#### Scenario: Synthetic mock-only evidence boundary

- **WHEN** behavioral evidence is reported
- **THEN** it is identified as unit, fixture, static-registration, CLI parity,
  or in-process mock HTTP evidence; it states that the STRUST fixtures are
  TODO-synthetic because sapcli uses RFC rather than ADT and no real ADT
  capture was available; and no live SAP/BTP validation is claimed
