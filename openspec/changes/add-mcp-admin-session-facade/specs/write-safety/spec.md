## ADDED Requirements

### Requirement: Administration session lifecycle has truthful local-state inventory bindings

The write-safety inventory SHALL bind exactly `sap_admin#connect` to the existing `sap.session.connect` entry and exactly `sap_admin#disconnect` to the existing `sap.session.disconnect` entry. Those entries SHALL remain truthful `local_state` mutation records with their existing side-effect truth. They SHALL NOT be reclassified as repository reads or repository writes. Fine-grained `sap_connect` and `sap_disconnect` bindings SHALL remain unchanged.

#### Scenario: Exact facade session bindings are inventory-visible

- **WHEN** write-safety inventory is inspected for `sap_admin` actions `connect` and `disconnect`
- **THEN** each action is bound to the corresponding existing `sap.session.*` local-state entry
- **AND** the fine-grained tool binding remains present

#### Scenario: Session lifecycle is not repository mutation truth

- **WHEN** the session inventory entries are evaluated or reported
- **THEN** they remain `local_state` records and are not represented as repository reads or repository writes

### Requirement: Transport-control initial evaluation carveout is action-aware

Exactly `sap_admin/connect` and `sap_admin/disconnect` SHALL have the same initial write-safety evaluation behavior as the fine-grained lifecycle tools because session bind/release is MCP transport control-plane infrastructure. Every other `sap_admin` action SHALL continue through normal initial evaluation. Unknown-operation behavior SHALL NOT be weakened.

#### Scenario: Default read-only posture keeps exact session lifecycle usable

- **WHEN** initial write safety evaluates fine-grained `sap_connect`, fine-grained `sap_disconnect`, facade `sap_admin/connect`, or facade `sap_admin/disconnect` under the default read-only posture
- **THEN** no initial denial is produced for the transport-control lifecycle invocation

#### Scenario: Other administration actions still evaluate normally

- **WHEN** initial write safety evaluates `sap_admin/system_info` or `sap_admin/discovery` under the default read-only posture
- **THEN** the exact read inventory binding is evaluated and allowed as before
- **WHEN** initial write safety evaluates a missing, unknown, or unimplemented `sap_admin` action under the default posture
- **THEN** the operation remains fail-closed denied/unknown according to existing policy behavior

#### Scenario: Carveout is not whole-tool bypass

- **WHEN** `sap_admin` receives an action other than exact `connect` or `disconnect`
- **THEN** the transport-control carveout does not apply

### Requirement: Transport-control carveout preserves mutation audit evidence

The transport-control carveout SHALL exempt exact session lifecycle operations only from initial write-safety denial. It SHALL NOT exempt them from audit recording when write-safety audit logging is configured. The audit event SHALL be bounded, use the exact local-state inventory identity, omit connection secrets and raw connection input, and fail closed before lifecycle dispatch when a selected allowance cannot be written.

#### Scenario: Lifecycle allowance is audited

- **WHEN** write-safety audit logging is configured and exact facade or fine-grained session lifecycle connect/disconnect is admitted through the transport-control carveout
- **THEN** one bounded surface audit event records an allowed local-state mutation with the exact `sap.session.*` inventory identity

#### Scenario: Lifecycle audit failure fails closed

- **WHEN** the audit sink cannot write that selected lifecycle allowance
- **THEN** the lifecycle operation fails closed with the bounded audit failure result before session mutation dispatch

### Requirement: Destination operation classification matches session lifecycle access treatment

Destination/scope classification SHALL classify exactly `sap_admin` actions `connect` and `disconnect` as `read`, consistent with fine-grained lifecycle access treatment. This SHALL NOT contradict truthful local-state inventory. Missing, unknown, or unimplemented actions SHALL fail closed as `write`. Existing destination admission and write-safety ordering SHALL remain unchanged.

#### Scenario: Implemented session lifecycle actions are read-class for access

- **WHEN** destination/scope classification evaluates `sap_admin` action `connect` or `disconnect`
- **THEN** the operation class is `read`

#### Scenario: Unimplemented administration actions fail closed as write

- **WHEN** destination/scope classification evaluates a missing, unknown, or unimplemented `sap_admin` action
- **THEN** the operation class is `write`

#### Scenario: Raw URI input remains rejected in destination canonical schemas

- **WHEN** destination mode exposes or validates `sap_admin`
- **THEN** raw object URI escape-hatch fields are absent from the canonical public schema and rejected if supplied

#### Scenario: Scoped execution machinery is not bypassed

- **WHEN** destination or scoped execution handles facade session lifecycle input
- **THEN** destination admission, authorization, accounting, and dispatch ordering remain governed by the existing execution machinery rather than a facade-side bypass
