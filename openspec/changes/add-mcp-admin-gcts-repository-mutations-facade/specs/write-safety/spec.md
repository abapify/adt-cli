# write-safety Specification Delta

## ADDED Requirements

### Requirement: Write Operation Inventory Completeness

The existing repository inventory identities SHALL bind exactly to their corresponding typed facade actions alongside existing fine-grained MCP and canonical CLI bindings. The inventory SHALL retain risk class `transport_mutation` and SHALL evidence the shared operations and facade adapter executors without weakening existing bindings or creating divergent identities.

#### Scenario: Facade mutations use existing exact identities

- **WHEN** inventory evidence for any typed facade repository mutation is inspected
- **THEN** `sap_admin/gcts_create_repo` resolves to `sap.gcts.repository.create`, `sap_admin/gcts_clone_repo` resolves to `sap.gcts.repository.clone`, and `sap_admin/gcts_pull` resolves to `sap.gcts.repository.pull`
- **AND** evidence names the shared operation and facade adapter implementation

#### Scenario: Existing bindings remain intact

- **WHEN** inventory evidence for fine-grained MCP or canonical CLI gCTS repository mutations is inspected
- **THEN** those bindings remain on the same existing identities

### Requirement: Write-Safety Enforcement

`sap_admin/gcts_create_repo`, `sap_admin/gcts_clone_repo`, and `sap_admin/gcts_pull` SHALL be denied before client resolution under default read-only-safe write policy. Ordinary write enablement without transport-mutation enablement SHALL still deny them. They SHALL be admitted to scoped execution only when writes and transport mutations are explicitly enabled. Write-safety ordering SHALL remain outside and before facade validation and SAP I/O.

#### Scenario: Default policy denies before client resolution

- **WHEN** any typed gCTS repository mutation is invoked with default read-only-safe policy
- **THEN** write-safety denies with `WRITE_SAFETY_READ_ONLY_MODE`
- **AND** no client factory or SAP endpoint is invoked

#### Scenario: Write-only policy still denies before client resolution

- **WHEN** any typed gCTS repository mutation is invoked with `allowWrites` but without `allowTransportMutation`
- **THEN** write-safety denies with the transport-mutation gate
- **AND** no client factory or SAP endpoint is invoked

#### Scenario: Explicit transport-mutation opt-in permits scoped execution

- **WHEN** any typed gCTS repository mutation is invoked with writes and transport mutations explicitly enabled and otherwise valid input
- **THEN** the write-safety decision allows the operation
- **AND** scoped facade validation and execution proceed in the existing order

### Requirement: Write-Safety Input Evidence Projection

For facade gCTS repository mutations, repository invocation input SHALL NOT be projected as object, package, or transport selectors. `vcsToken` SHALL be treated as secret-sensitive and SHALL NOT enter write-safety or audit input evidence. Rejected generic control fields SHALL NOT become effective evidence first. The structural invocation override SHALL enforce this boundary without bypassing policy evaluation or audit recording.

#### Scenario: Ancillary input is not policy evidence

- **WHEN** a facade gCTS repository mutation includes `rid`, `url`, `vsid`, `role`, `type`, `startingFolder`, `vcsToken`, object/package/transport-looking fields, or generic control flags
- **THEN** invocation object/package/transport selectors are absent
- **AND** ancillary repository input and rejected generic control flags are absent from write-safety input evidence

#### Scenario: vcsToken is not audit evidence

- **WHEN** repository create includes `vcsToken` and write-safety audit evidence is serialized
- **THEN** neither the key nor value appears in write-safety input or audit evidence
- **AND** policy evaluation and audit recording still occur
