# write-safety Specification Delta

## ADDED Requirements

### Requirement: Write Operation Inventory Completeness

The existing inventory identity `sap.gcts.branch.write` SHALL bind exactly to `sap_admin/gcts_create_branch`, `sap_admin/gcts_checkout_branch`, and `sap_admin/gcts_switch_branch` alongside the existing fine-grained MCP and canonical CLI branch mutation bindings. The inventory SHALL retain risk class `transport_mutation` and SHALL evidence the shared operations and facade adapter executors without weakening existing CLI or fine-grained bindings or creating a divergent identity.

#### Scenario: Facade mutations use the existing exact identity

- **WHEN** inventory evidence for any typed facade branch mutation is inspected
- **THEN** it resolves to `sap.gcts.branch.write` with risk class `transport_mutation` and mutation kind `branch_mutation`
- **AND** evidence names the shared operation and facade adapter implementation

#### Scenario: Existing bindings remain intact

- **WHEN** inventory evidence for fine-grained MCP or canonical CLI gCTS branch mutations is inspected
- **THEN** those bindings remain on the same `sap.gcts.branch.write` identity

### Requirement: Write-Safety Enforcement

`sap_admin/gcts_create_branch`, `sap_admin/gcts_checkout_branch`, and `sap_admin/gcts_switch_branch` SHALL be denied before client resolution under default read-only-safe write policy. Ordinary write enablement without transport-mutation enablement SHALL still deny them. They SHALL be admitted to scoped execution only when writes and transport mutations are explicitly enabled. Write-safety ordering SHALL remain outside and before facade validation and SAP I/O.

#### Scenario: Default policy denies before client resolution

- **WHEN** any typed gCTS branch mutation is invoked with default read-only-safe policy
- **THEN** write-safety denies with `WRITE_SAFETY_READ_ONLY_MODE`
- **AND** no client factory or SAP endpoint is invoked

#### Scenario: Write-only policy still denies before client resolution

- **WHEN** any typed gCTS branch mutation is invoked with `allowWrites` but without `allowTransportMutation`
- **THEN** write-safety denies with the transport-mutation gate
- **AND** no client factory or SAP endpoint is invoked

#### Scenario: Explicit transport-mutation opt-in permits scoped execution

- **WHEN** any typed gCTS branch mutation is invoked with writes and transport mutations explicitly enabled and otherwise valid input
- **THEN** the write-safety decision allows the operation
- **AND** scoped facade validation and execution proceed in the existing order

### Requirement: Write-Safety Input Evidence Projection

For facade gCTS branch mutations, `rid`, branch names, and `currentBranch` SHALL be treated as ancillary-service invocation input rather than SAP repository object evidence. They SHALL NOT be projected as object, package, or transport selectors. Generic facade control fields rejected later SHALL NOT become effective write-safety input evidence first. The structural invocation override SHALL enforce this boundary without bypassing policy evaluation or audit recording.

#### Scenario: Ancillary input is not policy evidence

- **WHEN** a facade gCTS branch mutation includes `rid`, `name`, `branch`, `target`, `currentBranch`, object/package/transport-looking fields, or generic control flags
- **THEN** invocation object/package/transport selectors are absent
- **AND** rejected generic control flags are absent from write-safety input evidence
