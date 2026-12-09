## ADDED Requirements

### Requirement: Write facade implements exactly one object creation composite action

The opt-in `sap_write` facade SHALL implement `create_object_with_source` in addition to the previously implemented actions. The action enum SHALL be exactly `create_object_with_source`, `update_source`, `edit_method`, `checkin_dry_run`, `checkin_apply` in that order.

`delete_object`, `clone_object`, and all other facade write actions SHALL remain unimplemented and projection-only.

#### Scenario: tools/list exposes the implemented write action set

- **WHEN** an MCP client lists the facade-capable server tools
- **THEN** `sap_write` advertises exactly `create_object_with_source`, `update_source`, `edit_method`, `checkin_dry_run`, and `checkin_apply` in that order
- **THEN** delete and clone object facade actions are not advertised as implemented

### Requirement: The composite reuses the exact shared creation and source-write behavior

The composite SHALL create the shell through the exact creation behavior shared with fine-grained `create_object` and write the complete initial source through the exact full-source write behavior, on one request-scoped client. Fine-grained `create_object` SHALL remain a thin adapter with unchanged output. Canonical CLI ADK object commands SHALL NOT be rewritten; the ADK creation migration remains blocked by mock coverage.

#### Scenario: shared creation behavior is transport-agnostic

- **WHEN** object creation executes on any surface
- **THEN** the typed-contract dispatch lives in `@abapify/adt-services` with unchanged semantics and supported type sets

#### Scenario: nested create projection equals fine-grained creation output

- **WHEN** `sap_write` runs `create_object_with_source` successfully for a class
- **THEN** the nested `create` success payload equals the fine-grained `create_object` success projection for the same input fields

#### Scenario: exactly one client resolution

- **WHEN** `sap_write` runs `create_object_with_source`
- **THEN** exactly one client is resolved and used for both creation and the source write

#### Scenario: typed creation XML uses schema-owned wrapper roots

- **WHEN** shared creation dispatch builds DDLS, DCLS, or SRVD creation payloads
- **THEN** the payload roots are `ddlSource`, `dclSource`, and `srvdSource` respectively so schema-driven XML serialization carries the object attributes
- **THEN** DOMA/SRVB minimal-shell compatibility does not fabricate semantic child structures that generic creation input cannot supply

#### Scenario: CLI create+write parity

- **GIVEN** the shared mock harness in strict class metadata mode
- **WHEN** the canonical CLI `class create` + `class write` sequence and facade `create_object_with_source` both run for classes
- **THEN** both succeed and the composite performs the same create-then-write request sequence
- **THEN** strict mode records class shell metadata derived from the real class GET fixture so the canonical ADK CLI write targets the requested object name
- **THEN** final per-object source-state comparison is not claimed because the mock does not persist written source per object

### Requirement: The composite never activates and never rolls back

The composite SHALL NOT activate the created object; activation intentionally remains a separate explicit facade step. The composite SHALL NOT roll back or delete the created shell when the source write fails.

#### Scenario: no activation on success or failure

- **WHEN** the composite succeeds or fails after shell creation
- **THEN** no activation endpoint is invoked and no delete of the created object is attempted

### Requirement: Composite result semantics are explicit and truthful

Success SHALL return status `created_with_source` with nested exact `create` and `write` success projections. Write failure after creation SHALL return `isError=true` with status `shell_created_write_failed`, the nested exact create payload, the write error, and an explicit note that the shell may already exist and is never rolled back or deleted. Creation failure SHALL return `isError=true` stating no source write was attempted, and the write SHALL NOT be attempted.

#### Scenario: write failure after create reports the partial outcome

- **WHEN** shell creation succeeds but the source write fails
- **THEN** the result is `isError=true` with status `shell_created_write_failed`
- **THEN** the result makes unmistakable that the shell may already exist

#### Scenario: creation failure does not attempt the write

- **WHEN** shell creation fails
- **THEN** no lock, source read, or source write is attempted
- **THEN** the error states that no source write was attempted

### Requirement: Composite validation is strict and action-specific

Before client resolution or SAP I/O, validation SHALL require unpadded nonblank `objectName`/`objectType`, require `description`/`sourceCode` strings, and validate optional `packageName`/`transport` as unpadded nonblank. `lintBeforeWrite`/`lintPreset` SHALL exactly match full-source update semantics. Validation SHALL reject activation, method-edit, checkin, raw `dryRun`, raw object URI, unknown, and irrelevant fields before client resolution. Dispatch SHALL remain explicit and static.

#### Scenario: object type is limited to source-backed creation types

- **WHEN** `create_object_with_source` input is validated
- **THEN** only `PROG`, `INCL`, `CLAS`, `INTF`, `DDLS`, `DCLS`, `BDEF`, `SRVD` are accepted

#### Scenario: unknown or irrelevant input is supplied

- **WHEN** `create_object_with_source` receives an activation field, a method-edit field, a checkin field, raw `dryRun`, a raw object URI field, or an unknown field
- **THEN** validation rejects it before client resolution or SAP I/O

#### Scenario: non-source-backed type is supplied

- **WHEN** `create_object_with_source` receives an object type outside the source-backed creation boundary
- **THEN** validation rejects it before client resolution

### Requirement: Write-safety binding is conjunctive across both canonical identities

Facade `create_object_with_source` SHALL bind to both existing canonical identities `sap.repository.object.create` and `sap.repository.object.write` without duplicating those identities. Policy evaluation SHALL be conjunctive: any deny in either identity denies the composite, and allow requires both. Object, package, and transport input evidence SHALL remain exact user input. Action-rejected control flags SHALL NOT be represented as effective operation input.

#### Scenario: default read-only denies before client resolution

- **WHEN** `create_object_with_source` is evaluated under the default read-only policy
- **THEN** write-safety denies it before client resolution

#### Scenario: write opt-in permits without additional scope denies

- **WHEN** write operations are enabled and no object/package/transport scope deny applies
- **THEN** write-safety allows the composite

#### Scenario: any single identity deny denies the composite

- **WHEN** an object-type, package, or transport scope deny matches the invocation
- **THEN** the composite is denied even though the other identity would allow

### Requirement: Destination operation class is write

The destination operation-class catalogue SHALL classify `create_object_with_source` as write. Unimplemented facade actions SHALL remain unknown and fail closed as write-class unknowns.

#### Scenario: write authority admits the composite action class

- **WHEN** destination admission evaluates `create_object_with_source`
- **THEN** the operation class is write

### Requirement: Evidence boundary is mock-only

No live SAP/BTP validation SHALL be claimed. Positive composite evidence is limited to source-backed types the mock truthfully supports, including CLAS and the BDEF/SRVD type-based URI resolution paths; DDLS/DCLS positive composite evidence SHALL NOT be fabricated.

#### Scenario: mock-only evidence

- **WHEN** implementation evidence is cited
- **THEN** it consists of unit tests, mock/fixture integration tests, and CLI parity harness execution only
