# write-safety Specification Delta

## ADDED Requirements

### Requirement: Write Operation Inventory Completeness

The existing push and branch-delete inventory identities SHALL bind exactly to their corresponding fine-grained MCP tools and typed facade actions alongside existing canonical CLI bindings. `sap.gcts.repository.push` SHALL remain risk class `external_side_effects`; `sap.gcts.branch.delete` SHALL remain risk class `destructive_delete`. Inventory evidence SHALL name the shared operations and facade adapter executors and SHALL truthfully stop claiming CLI-only bindings once MCP bindings exist.

#### Scenario: Fine and facade mutations use existing exact identities

- **WHEN** inventory evidence for either new mutation surface is inspected
- **THEN** fine-grained `gcts_push` and `sap_admin/gcts_push` resolve to `sap.gcts.repository.push`
- **AND** fine-grained `gcts_delete_branch` and `sap_admin/gcts_delete_branch` resolve to `sap.gcts.branch.delete`
- **AND** evidence names the shared operation and facade adapter implementation

#### Scenario: Existing bindings and risk classes remain intact

- **WHEN** inventory evidence for canonical CLI gCTS push or branch delete is inspected
- **THEN** those bindings remain on the same existing identities
- **AND** push remains `external_side_effects` and branch delete remains `destructive_delete`

### Requirement: Write-Safety Enforcement

Fine-grained and facade push/branch-delete SHALL be denied before client resolution under default read-only-safe write policy. Ordinary write enablement without the exact granular enablement SHALL still deny each operation. Push SHALL require external-side-effects opt-in; branch delete SHALL require destructive-delete opt-in. The wrong granular opt-in SHALL NOT admit the other operation. Write-safety ordering SHALL remain outside and before facade validation and SAP I/O.

#### Scenario: Default policy denies before client resolution

- **WHEN** either mutation is invoked with default read-only-safe policy
- **THEN** write-safety denies with `WRITE_SAFETY_READ_ONLY_MODE`
- **AND** no client factory or SAP endpoint is invoked

#### Scenario: Ordinary write-only policy still denies before client resolution

- **WHEN** either mutation is invoked with `allowWrites` but without its exact granular opt-in
- **THEN** write-safety denies before client resolution

#### Scenario: Granular gates are distinct

- **WHEN** push is invoked with destructive-delete opt-in but without external-side-effects opt-in
- **THEN** push remains denied
- **WHEN** branch delete is invoked with external-side-effects opt-in but without destructive-delete opt-in
- **THEN** branch delete remains denied
- **WHEN** either operation is invoked with writes and its own relevant granular opt-in plus otherwise valid input
- **THEN** write-safety allows the operation and scoped validation/execution proceed in the existing order

### Requirement: Write-Safety Input Evidence Projection

For fine-grained and facade push/branch-delete, `rid` and branch `name` SHALL be ancillary-service invocation input and SHALL NOT be projected as object, package, or transport selectors. Rejected generic control fields SHALL NOT become effective evidence first. The structural invocation override SHALL enforce this boundary without bypassing policy evaluation, destination admission, audit recording, or scoped execution.

#### Scenario: Ancillary input is not policy evidence

- **WHEN** either mutation includes `rid`, branch `name`, object/package/transport-looking fields, or generic control flags
- **THEN** invocation object/package/transport selectors are absent
- **AND** ancillary invocation input and rejected generic control flags are absent from write-safety input evidence

#### Scenario: Audit remains truthful without ancillary evidence inflation

- **WHEN** write-safety audit evidence is serialized for either mutation
- **THEN** ancillary invocation input is not copied into object/package/transport selectors or audit input evidence
- **AND** policy evaluation and audit recording still occur
