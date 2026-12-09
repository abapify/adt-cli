## ADDED Requirements

### Requirement: Typed FLP facade actions have exact read inventory bindings

The write-safety inventory SHALL bind exactly `sap_admin/flp_list_catalogs`,
`sap_admin/flp_list_groups`, `sap_admin/flp_list_tiles`, and
`sap_admin/flp_get_tile` to read-class, mutation-kind-none inventory evidence.
The evidence SHALL point to the shared FLP operation implementation used by the
facade and fine-grained tools. These actions SHALL NOT be represented as
repository mutations, object mutations, package mutations, or transport
mutations.

#### Scenario: Exact bindings resolve as reads

- **WHEN** inventory lookup resolves each of the four facade FLP action
  bindings
- **THEN** the matched inventory entry has risk class `read` and mutation kind
  `none`

#### Scenario: Shared implementation evidence

- **WHEN** the inventory entry evidence is inspected
- **THEN** it includes the shared FLP operation implementation rather than only
  the facade registration shell

#### Scenario: Default read-only posture admits exact reads

- **WHEN** valid-shaped invocations for the four FLP actions are evaluated
  under the default read-only-safe policy
- **THEN** they are admitted through exact read inventory evidence rather than
  unknown-read-shape fallback

### Requirement: Session lifecycle inventory treatment remains unchanged

`sap_admin/connect` and `sap_admin/disconnect` SHALL retain their existing
exact bindings to the transport-control local-state mutation inventory. Their
transport-control carveout SHALL remain limited to those exact lifecycle
aliases and SHALL continue to record truthful audit evidence. Adding read-only
FLP actions SHALL NOT reclassify session lifecycle operations as repository
reads or writes and SHALL NOT broaden the carveout to the whole `sap_admin`
tool.

#### Scenario: Connect and disconnect remain local-state inventory mutations

- **WHEN** inventory lookup resolves `sap_admin/connect` or
  `sap_admin/disconnect`
- **THEN** the binding remains on the corresponding session lifecycle entry
  with mutation kind `local_state`

#### Scenario: FLP actions do not use the transport-control bypass

- **WHEN** FLP facade actions are evaluated
- **THEN** they flow through ordinary write-safety evaluation as exact reads
  rather than the connect/disconnect transport-control bypass

### Requirement: Unknown administration actions remain fail closed

Missing, unknown, or unimplemented `sap_admin` actions SHALL continue to fail
closed as unknown/write operations. The FLP inventory bindings SHALL apply only
to the four exact typed action names and SHALL NOT match coarse `flp`, generic
`operation`/`parameters`, `gcts`, `rfc`, `certificates`, or future arbitrary
strings.

#### Scenario: Unknown action is denied in read-only posture

- **WHEN** a missing or unknown administration action is evaluated under the
  default read-only-safe policy
- **THEN** the decision is denied and marked as unknown/fail-closed rather than
  allowed by the new FLP inventory bindings

#### Scenario: Projection-only administration is not inventory-bound

- **WHEN** `gcts`, `rfc`, `certificates`, or coarse `flp` is evaluated as a
  `sap_admin` action
- **THEN** no exact read inventory binding admits the action
