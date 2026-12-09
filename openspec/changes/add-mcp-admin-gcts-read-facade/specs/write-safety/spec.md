## ADDED Requirements

### Requirement: Non-config gCTS facade reads use the existing exact admin read inventory identity

The write-safety inventory SHALL bind `sap_admin/gcts_list_repos`,
`sap_admin/gcts_get_repo`, `sap_admin/gcts_list_branches`, and
`sap_admin/gcts_log` exactly to the existing `control.read.mcp_admin_facade`
identity with risk class `read` and mutation kind `none`. Evidence SHALL
include the shared gCTS operation implementations used by both fine-grained
tools and facade actions.

#### Scenario: Exact non-config read bindings

- **WHEN** inventory lookup resolves any of the four non-config facade gCTS
  read actions
- **THEN** the matched inventory entry is `control.read.mcp_admin_facade` with
  risk class `read` and mutation kind `none`

#### Scenario: Shared implementation evidence

- **WHEN** admin facade read inventory evidence is inspected
- **THEN** it includes the shared gCTS operation implementations used by the
  facade and fine-grained tools

#### Scenario: No divergent read identity

- **WHEN** write-safety inventory is inspected for non-config facade gCTS reads
- **THEN** no separate facade-specific gCTS inventory identity is created

### Requirement: Config gCTS facade reads use the existing mixed-action read inventory identity

The write-safety inventory SHALL bind `sap_admin/gcts_config_get` and
`sap_admin/gcts_config_list` exactly to the existing
`control.read.gcts_config` identity alongside fine-grained `gcts_config`
`get`/`list` bindings. The binding SHALL NOT create a divergent write identity
and SHALL NOT weaken mixed-action inventory treatment for fine-grained
`set`/`unset` mutation operations.

#### Scenario: Exact config read bindings

- **WHEN** inventory lookup resolves `sap_admin/gcts_config_get` or
  `sap_admin/gcts_config_list`
- **THEN** the matched inventory entry is `control.read.gcts_config` with risk
  class `read` and mutation kind `none`

#### Scenario: Fine-grained mixed-action identity remains intact

- **WHEN** inventory lookup resolves fine-grained `gcts_config` `get`, `list`,
  `set`, or `unset`
- **THEN** read actions remain on the read inventory identity and mutation
  actions remain on their existing write/mutation identities without weakening

#### Scenario: Config mutation facade names remain unbound

- **WHEN** `sap_admin/gcts_config_set` or `sap_admin/gcts_config_unset` is
  evaluated
- **THEN** no exact config-read inventory binding admits the unimplemented
  action

### Requirement: gCTS facade reads are admitted as read-only-safe operations

The default read-only posture MAY admit exact inventory-bound facade gCTS read
actions subject to remaining destination and scope constraints. The actions
SHALL NOT require write enablement because their inventory mutation kind is
`none`.

#### Scenario: Read-only default admits exact reads

- **WHEN** valid-shaped facade gCTS read invocations are evaluated under the
  default read-only-safe policy
- **THEN** the decisions are allowed through exact read inventory bindings
  subject to remaining policy constraints

#### Scenario: Admission does not bypass wrappers

- **WHEN** facade gCTS reads execute
- **THEN** destination admission, audit recording, and scoped execution
  wrappers remain active and are not bypassed

### Requirement: gCTS routing identifiers are not repository object evidence

Facade `rid` and `key` values SHALL be treated as ancillary-service routing
identifiers. They SHALL NOT be copied into object type, object name, package,
or transport policy selectors unless existing inventory semantics already
require that projection.

#### Scenario: Repository id is not object evidence

- **WHEN** write-safety invocation context is inspected for a facade gCTS read
- **THEN** `rid` is not projected as object type, object name, package, or
  transport evidence

#### Scenario: Config key is not object evidence

- **WHEN** write-safety invocation context is inspected for facade
  `gcts_config_get`
- **THEN** `key` is not projected as object type, object name, package, or
  transport evidence

### Requirement: Unknown mutating coarse and generic gCTS facade names remain fail closed

Missing, unknown, or unimplemented `sap_admin` actions SHALL continue to fail
closed as unknown/write operations. The gCTS read inventory bindings SHALL
apply only to exact typed action names and SHALL NOT match coarse `gcts`,
mutating gCTS names, `gcts_config_set`, `gcts_config_unset`, generic
`operation`/`parameters`, or arbitrary future strings.

#### Scenario: Unknown action is denied in read-only posture

- **WHEN** a missing or unknown administration action is evaluated under the
  default read-only-safe policy
- **THEN** the decision is denied and marked as unknown/fail-closed rather than
  allowed by a gCTS read inventory binding

#### Scenario: Mutating gCTS facade names are not inventory-bound as reads

- **WHEN** coarse `gcts`, a mutating gCTS action name, `gcts_config_set`, or
  `gcts_config_unset` is evaluated as a `sap_admin` action
- **THEN** no exact gCTS read binding admits the action

### Requirement: Session lifecycle inventory treatment remains unchanged

`sap_admin/connect` and `sap_admin/disconnect` SHALL retain their existing
exact bindings to the transport-control local-state mutation inventory. Their
transport-control carveout SHALL remain limited to those exact lifecycle
aliases. Adding gCTS reads SHALL NOT reclassify session lifecycle operations or
broaden the carveout to the whole `sap_admin` tool.

#### Scenario: Connect and disconnect remain local-state inventory mutations

- **WHEN** inventory lookup resolves `sap_admin/connect` or
  `sap_admin/disconnect`
- **THEN** the binding remains on the corresponding session lifecycle entry
  with mutation kind `local_state`

#### Scenario: gCTS reads do not use the transport-control bypass

- **WHEN** facade gCTS read actions are evaluated
- **THEN** they flow through ordinary write-safety evaluation rather than the
  connect/disconnect transport-control bypass
