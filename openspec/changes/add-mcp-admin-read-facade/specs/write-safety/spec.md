## ADDED Requirements

### Requirement: Administration facade reads have exact inventory bindings

The write-safety inventory SHALL bind exactly `sap_admin#system_info` and `sap_admin#discovery` to a truthful read-only administration inspection control with source-backed evidence. The inventory SHALL NOT bind `sap_admin` connect, disconnect, gcts, rfc, flp, certificate, or generic operation identities in this slice.

#### Scenario: Exact administration reads are allowed by default read posture

- **WHEN** write safety evaluates `sap_admin` action `system_info` or `discovery` under the default read-only posture
- **THEN** the exact read inventory binding matches and the operation is allowed as read-only

#### Scenario: Unknown administration actions fail closed

- **WHEN** write safety evaluates an unknown or unimplemented `sap_admin` action
- **THEN** no exact read inventory binding matches and the operation remains denied under the default posture without weakening unknown-operation behavior

#### Scenario: Connect and disconnect are not administration facade bindings

- **WHEN** administration facade inventory is inspected
- **THEN** no `sap_admin` connect or disconnect action is bound or claimed by this slice

### Requirement: Destination operation classification is exact

Destination/scope classification SHALL classify exactly `sap_admin` actions `system_info` and `discovery` as `read`. Missing, unknown, or unimplemented `sap_admin` actions SHALL fail closed as `write` classification. Destination admission ordering SHALL remain scope admission first, then write-safety interception, then client resolution and handler execution.

#### Scenario: Implemented administration reads are read-class

- **WHEN** destination/scope classification evaluates `sap_admin` action `system_info` or `discovery`
- **THEN** the operation class is `read`

#### Scenario: Unimplemented administration actions fail closed as write

- **WHEN** destination/scope classification evaluates a missing, unknown, or unimplemented `sap_admin` action
- **THEN** the operation class is `write`

#### Scenario: Raw URI input is rejected in destination canonical schemas

- **WHEN** destination mode exposes or validates `sap_admin`
- **THEN** raw object URI escape-hatch fields are absent from the canonical public schema and rejected if supplied
