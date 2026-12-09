# write-safety Specification Delta

## ADDED Requirements

### Requirement: Write Operation Inventory Completeness

The existing inventory identity `sap.gcts.config.write` SHALL bind exactly to `sap_admin/gcts_config_set` and `sap_admin/gcts_config_unset` alongside the existing fine-grained MCP `gcts_config` set/unset bindings and canonical CLI `gcts config` bindings. The inventory SHALL evidence the shared `executeGctsConfig` implementation and the facade adapter executors without weakening existing CLI or fine-grained bindings.

#### Scenario: Facade mutations use the existing exact identity

- **WHEN** inventory evidence for `sap_admin/gcts_config_set` or `sap_admin/gcts_config_unset` is inspected
- **THEN** it resolves to `sap.gcts.config.write` with risk class `write` and mutation kind `configure`
- **AND** evidence names the shared operation and facade adapter implementation

#### Scenario: Existing bindings remain intact

- **WHEN** inventory evidence for fine-grained MCP or canonical CLI gCTS config mutations is inspected
- **THEN** those bindings remain on the same `sap.gcts.config.write` identity

### Requirement: Write-Safety Enforcement

`sap_admin/gcts_config_set` and `sap_admin/gcts_config_unset` SHALL be denied before client resolution under default read-only-safe write policy and SHALL be admitted to scoped execution only when writes are explicitly enabled. Write-safety ordering SHALL remain outside and before facade validation and SAP I/O.

#### Scenario: Default policy denies before client resolution

- **WHEN** either typed gCTS config mutation is invoked with default read-only-safe policy
- **THEN** write-safety denies with `WRITE_SAFETY_READ_ONLY_MODE`
- **AND** no client factory or SAP endpoint is invoked

#### Scenario: Explicit write opt-in permits scoped execution

- **WHEN** either typed gCTS config mutation is invoked with write operations explicitly enabled and otherwise valid input
- **THEN** the write-safety decision allows the operation
- **AND** scoped facade validation and execution proceed in the existing order

### Requirement: Write-Safety Input Evidence Projection

For facade gCTS config mutations, `rid`, `key`, and config `value` SHALL be treated as ancillary-service invocation input rather than SAP repository object evidence. They SHALL NOT be projected as object, package, or transport selectors. Configuration values MAY be secrets and SHALL NOT be copied into write-safety input evidence or audit evidence; facade gCTS config mutation input evidence SHALL be empty.

#### Scenario: Ancillary input is not policy evidence

- **WHEN** a facade gCTS config mutation includes `rid`, `key`, `value`, object/package/transport-looking fields, or generic control flags
- **THEN** invocation object/package/transport selectors are absent
- **AND** write-safety input evidence is empty

#### Scenario: Secret config value is absent from audit evidence

- **WHEN** an audit event is generated for `gcts_config_set` with a secret-like value
- **THEN** serialized audit evidence does not contain the value, `rid`, `key`, or those input field names
