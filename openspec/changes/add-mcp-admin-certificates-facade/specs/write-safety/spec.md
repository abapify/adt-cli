## ADDED Requirements

### Requirement: Typed certificate facade actions have exact read inventory bindings

The write-safety inventory SHALL bind exactly
`sap_admin/certificates_list_pses` and `sap_admin/certificates_list` to
read-class, mutation-kind-none inventory evidence. The evidence SHALL point to
the shared certificate operation implementation used by the facade and
fine-grained tools. These actions SHALL NOT be represented as repository
mutations, object mutations, package mutations, or transport mutations.

#### Scenario: Exact bindings resolve as reads

- **WHEN** inventory lookup resolves either facade certificate read action
  binding
- **THEN** the matched inventory entry has risk class `read` and mutation kind
  `none`

#### Scenario: Shared implementation evidence

- **WHEN** the inventory entry evidence is inspected
- **THEN** it includes the shared certificate operation implementation rather
  than only the facade registration shell

#### Scenario: Default read-only posture admits exact reads

- **WHEN** valid-shaped invocations for the two certificate read actions are
  evaluated under the default read-only-safe policy
- **THEN** they are admitted through exact read inventory evidence rather than
  unknown-read-shape fallback

### Requirement: Session lifecycle inventory treatment remains unchanged

`sap_admin/connect` and `sap_admin/disconnect` SHALL retain their existing
exact bindings to the transport-control local-state mutation inventory. Their
transport-control carveout SHALL remain limited to those exact lifecycle
aliases and SHALL continue to record truthful audit evidence. Adding read-only
certificate actions SHALL NOT reclassify session lifecycle operations as
repository reads or writes and SHALL NOT broaden the carveout to the whole
`sap_admin` tool.

#### Scenario: Connect and disconnect remain local-state inventory mutations

- **WHEN** inventory lookup resolves `sap_admin/connect` or
  `sap_admin/disconnect`
- **THEN** the binding remains on the corresponding session lifecycle entry
  with mutation kind `local_state`

#### Scenario: Certificate actions do not use the transport-control bypass

- **WHEN** certificate facade actions are evaluated
- **THEN** they flow through ordinary write-safety evaluation as exact reads
  rather than the connect/disconnect transport-control bypass

### Requirement: Unknown certificate and administration actions remain fail closed

Missing, unknown, or unimplemented `sap_admin` actions SHALL continue to fail
closed as unknown/write operations. The certificate inventory bindings SHALL
apply only to the two exact typed read action names and SHALL NOT match coarse
`certificates`, `certificates_upload`, `certificates_delete`, generic
`operation`/`parameters`, `gcts`, `rfc`, or future arbitrary strings.

#### Scenario: Unknown action is denied in read-only posture

- **WHEN** a missing or unknown administration action is evaluated under the
  default read-only-safe policy
- **THEN** the decision is denied and marked as unknown/fail-closed rather than
  allowed by the new certificate inventory bindings

#### Scenario: Certificate mutations are not inventory-bound as reads

- **WHEN** `certificates_upload`, `certificates_delete`, or coarse
  `certificates` is evaluated as a `sap_admin` action
- **THEN** no exact read inventory binding admits the action

#### Scenario: Projection-only administration is not inventory-bound

- **WHEN** `gcts`, `rfc`, or generic operation dispatch is evaluated as a
  `sap_admin` action
- **THEN** no exact read inventory binding admits the action
