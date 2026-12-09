## ADDED Requirements

### Requirement: Typed certificate mutation facade actions use existing exact inventory identities

The write-safety inventory SHALL bind the facade upload/delete actions exactly
to the existing STRUST certificate write/delete identities and risk classes
stated in the scenarios below. It SHALL NOT create a divergent identity unless
source evidence proves the existing identity wrong. Evidence SHALL include the
shared certificate operation implementation.

#### Scenario: Exact upload binding

- **WHEN** inventory lookup resolves `sap_admin/certificates_upload`
- **THEN** the matched inventory entry is `sap.strust.certificate.write` with
  risk class `write` and mutation kind `upsert`

#### Scenario: Exact delete binding

- **WHEN** inventory lookup resolves `sap_admin/certificates_delete`
- **THEN** the matched inventory entry is `sap.strust.certificate.delete` with
  risk class `destructive_delete` and mutation kind `delete`

#### Scenario: Shared implementation evidence

- **WHEN** either certificate mutation inventory entry evidence is inspected
- **THEN** it includes the shared certificate operation implementation used by
  the facade and fine-grained tools

### Requirement: Certificate mutation admission remains independently gated

The default read-only posture SHALL deny both facade certificate mutation
actions before client resolution or SAP I/O. General write enablement SHALL be
sufficient for upload absent other policy denies. Destructive certificate
deletion SHALL still require destructive-delete enablement in addition to any
required general write posture.

#### Scenario: Read-only default denies mutations

- **WHEN** valid-shaped facade upload or delete invocations are evaluated under
  the default read-only-safe policy
- **THEN** each decision is denied before handler validation, client resolution,
  or SAP I/O through the exact inventory binding

#### Scenario: General write admits upload

- **WHEN** valid-shaped facade upload is evaluated with general writes enabled
- **THEN** the exact `sap.strust.certificate.write` binding can admit dispatch
  subject to remaining policy and scope constraints

#### Scenario: Destructive delete remains separately gated

- **WHEN** valid-shaped facade delete is evaluated with general writes enabled
  but destructive deletion disabled
- **THEN** the decision remains denied with destructive-delete not enabled

#### Scenario: Destructive enablement admits delete

- **WHEN** valid-shaped facade delete is evaluated with general writes and
  destructive deletion enabled
- **THEN** the exact `sap.strust.certificate.delete` binding can admit dispatch
  subject to remaining policy and scope constraints

### Requirement: PEM never enters write-safety or audit evidence

Write-safety input projection for facade certificate upload SHALL include only
`context` and `applic` from mutation-specific input. Write-safety input
projection for facade certificate delete SHALL include only `context`,
`applic`, and `certId`. PEM certificate payload text SHALL NOT be copied into
write-safety input evidence, audit evidence, logs, test snapshots, or docs/PR
examples beyond the existing small mock PEM already used by tests.

#### Scenario: Upload evidence excludes PEM

- **WHEN** write-safety invocation or audit input is inspected for facade upload
- **THEN** it may contain `context` and `applic` but never contains `pem` or PEM
  payload text

#### Scenario: Delete evidence is exact

- **WHEN** write-safety invocation or audit input is inspected for facade delete
- **THEN** it may contain `context`, `applic`, and `certId` and no unrelated
  mutation payload fields

### Requirement: Unknown certificate and administration actions remain fail closed

Missing, unknown, or unimplemented `sap_admin` actions SHALL continue to fail
closed as unknown/write operations. The mutation inventory bindings SHALL apply
only to the two exact typed action names and SHALL NOT match coarse
`certificates`, generic `operation`/`parameters`, `gcts`, `rfc`, or arbitrary
future strings.

#### Scenario: Unknown action is denied in read-only posture

- **WHEN** a missing or unknown administration action is evaluated under the
  default read-only-safe policy
- **THEN** the decision is denied and marked as unknown/fail-closed rather than
  allowed by the certificate mutation inventory bindings

#### Scenario: Coarse certificate dispatch is not inventory-bound

- **WHEN** coarse `certificates` is evaluated as a `sap_admin` action
- **THEN** no exact mutation binding admits the action

#### Scenario: Projection-only administration is not inventory-bound

- **WHEN** `gcts`, `rfc`, or generic operation dispatch is evaluated as a
  `sap_admin` action
- **THEN** no exact mutation binding admits the action

### Requirement: Session lifecycle inventory treatment remains unchanged

`sap_admin/connect` and `sap_admin/disconnect` SHALL retain their existing exact
bindings to the transport-control local-state mutation inventory. Their
transport-control carveout SHALL remain limited to those exact lifecycle aliases
and SHALL continue to record truthful audit evidence. Adding certificate
mutations SHALL NOT reclassify session lifecycle operations or broaden the
carveout to the whole `sap_admin` tool.

#### Scenario: Connect and disconnect remain local-state inventory mutations

- **WHEN** inventory lookup resolves `sap_admin/connect` or
  `sap_admin/disconnect`
- **THEN** the binding remains on the corresponding session lifecycle entry with
  mutation kind `local_state`

#### Scenario: Certificate mutations do not use the transport-control bypass

- **WHEN** certificate mutation facade actions are evaluated
- **THEN** they flow through ordinary write-safety evaluation rather than the
  connect/disconnect transport-control bypass
