## ADDED Requirements

### Requirement: Quality facade lint helpers are exact read inventory operations

The write-safety inventory SHALL represent facade `sap_quality` actions
`lint_and_fix` and `list_rules` as exact read operations through the existing
quality-facade read control binding. The inventory SHALL NOT add either action
to an SAP external mutation, SAP external execution, transport, repository
write, or activation binding because the operations are local pure lint helper
operations.

#### Scenario: Exact read binding covers lint helpers

- **WHEN** exact write-safety inventory is queried for `sap_quality` action
  `lint_and_fix` or `list_rules`
- **THEN** the matched operation is the read-only quality facade control
  binding and write safety may allow it under the default read posture

#### Scenario: Lint helpers have no external side-effect binding

- **WHEN** external mutation or execution inventory entries are inspected
- **THEN** neither `sap_quality#lint_and_fix` nor `sap_quality#list_rules` is
  bound to those entries

#### Scenario: Safe-execute bindings remain unchanged

- **WHEN** AUnit or ATC facade actions are evaluated
- **THEN** their existing exact external execution inventory bindings and
  safe-execute behavior remain unchanged
