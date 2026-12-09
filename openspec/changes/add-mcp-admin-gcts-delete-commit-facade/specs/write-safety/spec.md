# write-safety Specification Delta

## ADDED Requirements

### Requirement: Write Operation Inventory Completeness

The existing delete and commit inventory identities SHALL bind exactly to their typed facade actions alongside existing fine-grained MCP and canonical CLI bindings. Delete SHALL remain `sap.gcts.repository.delete`/`destructive_delete`; commit SHALL remain `sap.gcts.commit`/`external_side_effects` without divergent identities.

#### Scenario: Facade actions use existing exact identities

- **WHEN** inventory evidence for either typed facade action is inspected
- **THEN** `sap_admin/gcts_delete_repo` resolves to `sap.gcts.repository.delete` and `sap_admin/gcts_commit` resolves to `sap.gcts.commit`
- **AND** evidence names the shared operation and facade adapter implementation

#### Scenario: Existing bindings remain intact

- **WHEN** inventory evidence for fine-grained MCP or canonical CLI gCTS delete/commit is inspected
- **THEN** those bindings remain on the same existing identities

### Requirement: Write-Safety Enforcement

`sap_admin/gcts_delete_repo` and `sap_admin/gcts_commit` SHALL be denied before client resolution under default read-only-safe policy and ordinary write-only policy. Delete SHALL require destructive-delete enablement; commit SHALL require external-side-effects enablement. Cross-granular opt-ins SHALL NOT admit the other action.

#### Scenario: Default policy denies before client resolution

- **WHEN** either action is invoked with default read-only-safe policy
- **THEN** write-safety denies with `WRITE_SAFETY_READ_ONLY_MODE`
- **AND** no client factory or SAP endpoint is invoked

#### Scenario: Write-only policy still denies before client resolution

- **WHEN** either action is invoked with `allowWrites` but without its granular opt-in
- **THEN** write-safety denies with the destructive-delete or external-side-effects gate as applicable
- **AND** no client factory or SAP endpoint is invoked

#### Scenario: Cross-granular opt-ins do not admit the other action

- **WHEN** delete is evaluated with writes plus external-side-effects enablement only
- **THEN** delete remains denied
- **WHEN** commit is evaluated with writes plus destructive-delete enablement only
- **THEN** commit remains denied

#### Scenario: Explicit granular opt-in permits scoped execution

- **WHEN** delete is invoked with writes and destructive deletes explicitly enabled, or commit is invoked with writes and external side effects explicitly enabled, with otherwise valid input
- **THEN** the write-safety decision allows the operation
- **AND** scoped facade validation and execution proceed in the existing order

### Requirement: Write-Safety Input Evidence Projection

Facade delete `rid` SHALL be ancillary input, not object/package/transport evidence. Facade commit SHALL use exact transport/package evidence as defined in scenarios. Commit metadata, unrelated fields, and rejected generic control fields SHALL NOT become write-safety or audit input evidence. Structural overrides SHALL preserve policy evaluation and audit recording.

#### Scenario: Delete rid is not policy evidence

- **WHEN** facade repository delete includes `rid` and object/package/transport-looking or generic control fields
- **THEN** invocation object/package/transport selectors are absent
- **AND** delete `rid` and rejected generic control flags are absent from write-safety input evidence

#### Scenario: Commit corrnr is exact transport evidence

- **WHEN** facade commit includes truthy `corrnr`
- **THEN** invocation transport evidence is exactly `corrnr`
- **AND** package evidence remains absent even if irrelevant package-like fields are present

#### Scenario: Commit package evidence is exact without corrnr

- **WHEN** facade commit has no `corrnr`
- **THEN** package evidence is exactly `devc ?? rid`

#### Scenario: Commit metadata is not audit evidence

- **WHEN** facade commit includes `message` or `description` and write-safety audit evidence is serialized
- **THEN** neither metadata key nor value appears in write-safety input or audit evidence
- **AND** policy evaluation and audit recording still occur
