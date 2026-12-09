## ADDED Requirements

### Requirement: Partial administration facade implements exactly six typed read-only gCTS actions

The `sap_admin` facade SHALL implement exactly the nineteen actions enumerated
in the exact-order scenario below. This change SHALL add only the six typed
read-only gCTS actions and SHALL NOT implement coarse `gcts`, mutating gCTS
actions, `gcts_config_set`, `gcts_config_unset`, generic
`operation`/`parameters` dispatch, or any other administration action.

#### Scenario: Exact implemented action order

- **WHEN** the production `sap_admin` registration or input schema is inspected
- **THEN** the action enum is exactly `connect`, `disconnect`, `system_info`,
  `discovery`, `flp_list_catalogs`, `flp_list_groups`, `flp_list_tiles`,
  `flp_get_tile`, `certificates_list_pses`, `certificates_list`,
  `certificates_upload`, `certificates_delete`, `rfc`, `gcts_list_repos`,
  `gcts_get_repo`, `gcts_list_branches`, `gcts_log`, `gcts_config_get`,
  `gcts_config_list` in that order

#### Scenario: Static dispatch

- **WHEN** facade dispatch is inspected or exercised
- **THEN** each typed gCTS action is an explicit static typed action branch
  rather than dynamic service, endpoint, operation, or function dispatch

#### Scenario: Unimplemented gCTS administration remains absent

- **WHEN** coarse `gcts`, a mutating gCTS action, `gcts_config_set`,
  `gcts_config_unset`, or generic operation dispatch is used as a `sap_admin`
  action
- **THEN** the production facade does not implement or dispatch that action

### Requirement: Fine-grained gCTS tools remain compatibility production tools

The fine-grained `gcts_list_repos`, `gcts_get_repo`, `gcts_list_branches`,
`gcts_log`, and `gcts_config` tools SHALL remain registered as production MCP
tools. Their read behavior SHALL become thin adaptation over shared operation
implementations and SHALL preserve existing endpoint/client selection, output
JSON, externally visible validation/error ordering for valid inputs, and exact
error prefixes.

#### Scenario: Fine-grained registration remains

- **WHEN** the default or combined MCP surface lists tools
- **THEN** the fine-grained gCTS tools remain registered with their existing
  names

#### Scenario: Fine-grained output remains unchanged

- **WHEN** fine-grained gCTS reads execute against existing mock fixtures
- **THEN** their success output and compatibility error behavior are unchanged
  while using shared implementations

### Requirement: Facade gCTS reads exactly reuse fine-grained behavior

Each facade gCTS read action SHALL delegate through explicit static dispatch to
the same shared operation implementation as its fine-grained counterpart. For
input valid under the documented facade contract it SHALL preserve exact
fine-grained client resolution, endpoint usage, success output, error output,
and no-extra-call behavior. It SHALL NOT fabricate metadata or add
facade-specific response fields.

#### Scenario: Repository list parity

- **WHEN** valid fine-grained `gcts_list_repos` and facade `gcts_list_repos`
  calls execute against equivalent mock state
- **THEN** both perform the same repository-list endpoint read and return
  exactly equal JSON text or parsed payloads

#### Scenario: Repository get parity

- **WHEN** valid fine-grained `gcts_get_repo` and facade `gcts_get_repo` calls
  execute for the same repository id
- **THEN** both perform the same repository-item endpoint read and return
  exactly equal JSON text or parsed payloads

#### Scenario: Branch and log parity

- **WHEN** valid fine-grained and facade `gcts_list_branches` or `gcts_log`
  calls execute for the same repository id
- **THEN** each pair performs the same branch-list or commit-log endpoint read
  and returns exactly equal JSON text or parsed payloads

#### Scenario: Config get parity

- **WHEN** valid fine-grained `gcts_config` `action=get` and facade
  `gcts_config_get` calls execute for the same repository id and key
- **THEN** both perform the same config-key endpoint read and return exactly
  equal JSON text or parsed payloads

#### Scenario: Config list parity and no extra endpoint

- **WHEN** valid fine-grained `gcts_config` `action=list` and facade
  `gcts_config_list` calls execute for the same repository id
- **THEN** both use the repository-item read backing behavior, return exactly
  equal JSON text or parsed payloads, and perform no additional config-key
  endpoint call

#### Scenario: Error-prefix parity

- **WHEN** shared gCTS execution reaches a tested error boundary
- **THEN** facade output preserves the exact fine-grained
  `gcts_list_repos failed:`, `gcts_get_repo failed:`,
  `gcts_list_branches failed:`, `gcts_log failed:`, or `gcts_config failed:`
  text prefix rather than introducing a generic facade prefix

### Requirement: gCTS validation precedes client resolution

Facade `gcts_list_repos` SHALL accept connection/session routing fields only.
The other five actions SHALL accept routing fields plus required non-empty
`rid`; `gcts_config_get` SHALL also accept required non-empty `key`.
Cross-action, irrelevant, unknown, mutation-field leakage, and raw URI fields
SHALL be rejected before client resolution, destination lease creation where
applicable, or SAP I/O. Invalid input SHALL NOT be silently stripped.

#### Scenario: Repository id is required and non-empty

- **WHEN** facade `gcts_get_repo`, `gcts_list_branches`, `gcts_log`,
  `gcts_config_get`, or `gcts_config_list` omits `rid` or supplies it as an
  empty string
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Config key is required and non-empty for config get

- **WHEN** facade `gcts_config_get` omits `key` or supplies it as an empty
  string
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Repository list rejects item fields

- **WHEN** facade `gcts_list_repos` receives `rid`, `key`, or another
  action-specific gCTS field
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Cross-action and raw URI fields are rejected

- **WHEN** a facade gCTS action receives RFC, certificate, FLP,
  system/discovery, mutation, raw URI, or unknown fields
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: gCTS fields do not leak across actions

- **WHEN** any non-gCTS facade action receives `rid` or `key`, or a gCTS
  action receives a field valid only for another gCTS action
- **THEN** validation rejects the call before client resolution or SAP I/O

#### Scenario: Facade-only validation hardening is documented

- **WHEN** documentation describes the facade contract
- **THEN** it states that action-specific validation requires non-empty `rid`
  and, for `gcts_config_get`, non-empty `key` before client resolution, and
  that this is facade-only hardening because the fine-grained compatibility
  schemas only require strings

### Requirement: gCTS facade reads are read operations in normal enforcement

Exactly the six typed gCTS facade actions SHALL be classified as `read` in the
server operation-class catalogue and destination/write-authority projections.
Unknown, missing, or unimplemented administration actions SHALL fail closed as
write. The implementation SHALL NOT bypass destination admission, write-safety
evaluation, audit recording, or scoped execution wrappers.

#### Scenario: gCTS actions classify as read

- **WHEN** operation-class resolution evaluates any of the six typed facade
  gCTS actions
- **THEN** the action is classified as read

#### Scenario: Read-only authority admits typed reads

- **WHEN** a read-only destination authority evaluates valid-shaped typed gCTS
  read actions
- **THEN** the actions are admitted subject to remaining policy and scope
  constraints

#### Scenario: Mutating and coarse names fail closed

- **WHEN** operation-class or write-safety resolution evaluates missing,
  unknown, coarse `gcts`, mutating gCTS, `gcts_config_set`,
  `gcts_config_unset`, or generic administration actions
- **THEN** the result remains the fail-closed write or unknown/write behavior

#### Scenario: Scoped wrappers remain active

- **WHEN** facade gCTS reads execute in destination or scoped mode
- **THEN** destination admission and scoped execution checks run through the
  existing wrappers before handler execution

### Requirement: gCTS facade reads have a truthful CLI and fixture boundary

This slice SHALL NOT create CLI commands for facade gCTS actions and SHALL NOT
fabricate unsupported parity. Documentation SHALL truthfully state that
canonical read-only CLI gCTS commands already exist where applicable, that the
CLI has no direct `repo get` command, and that facade parity is transitive mock
evidence through exact fine-grained equality, not a new CLI surface or live
validation.

#### Scenario: Existing CLI boundary is truthful

- **WHEN** documentation or benchmark evidence describes facade gCTS reads
- **THEN** it states that this slice creates no CLI command, that the CLI has
  no direct `repo get` command, and that `config list` is the nearest CLI
  repository-metadata evidence

#### Scenario: Transitive CLI parity evidence

- **WHEN** the existing CLI↔MCP gCTS parity harness runs
- **THEN** facade output equals fine-grained output, so CLI↔facade parity is
  transitive through the established CLI↔fine-grained parity chain

#### Scenario: Synthetic mock-only evidence boundary

- **WHEN** behavioral evidence is reported
- **THEN** it is identified as unit, fixture, static-registration, CLI parity,
  or in-process mock HTTP evidence; it states that mock gCTS routes are
  synthetic; and no live SAP/BTP validation is claimed
