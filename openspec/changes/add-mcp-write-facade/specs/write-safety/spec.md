## ADDED Requirements

### Requirement: Exact source-write facade inventory bindings

The write-safety inventory SHALL bind every implemented `sap_write` action,
`update_source` and `edit_method`, to the existing source-backed
`sap.repository.object.write` operation. The bindings SHALL be exact action
bindings and SHALL NOT create inventory entries for unimplemented create,
delete, clone, or checkin facade actions.

#### Scenario: Full-source facade write uses the object source-write inventory entry

- **WHEN** a valid `sap_write` action `update_source` is evaluated
- **THEN** policy evaluation matches `sap.repository.object.write` with exact
  action `update_source` and does not treat the operation as unknown

#### Scenario: Method facade write uses the object source-write inventory entry

- **WHEN** a valid `sap_write` action `edit_method` is evaluated
- **THEN** policy evaluation matches `sap.repository.object.write` with exact
  action `edit_method` and does not treat the operation as unknown

#### Scenario: Unimplemented facade write actions remain unbound

- **WHEN** a `sap_write` invocation names a create, delete, clone, checkin, or
  otherwise unimplemented action
- **THEN** no exact write-safety inventory binding exists for that action and
  strict unknown-operation handling remains fail-closed

### Requirement: Source-write policy evidence remains exact

Facade invocation construction SHALL preserve the operation input evidence that
fine-grained `update_source` exposes: direct object type and object name when
provided, optional transport correlation input, and runtime-normalized object
type evaluation. The facade SHALL NOT broaden object, package, or transport
scope merely because it uses an intent-level action name.

#### Scenario: Object type restrictions apply to facade source writes

- **GIVEN** explicit write opt-in and an object-type restriction
- **WHEN** a caller invokes `sap_write` with an object type denied by that
  restriction
- **THEN** policy evaluation denies the invocation before client resolution or
  SAP I/O

#### Scenario: Runtime-normalized object types evaluate like the fine-grained tool

- **WHEN** a facade source-write invocation uses a qualified object type whose
  runtime resolution normalizes to a base type
- **THEN** policy evaluation uses the same runtime-normalized evidence as
  fine-grained `update_source`

#### Scenario: Transport evidence is preserved

- **WHEN** a facade source-write invocation supplies an optional transport
- **THEN** write-safety evaluation receives that transport as invocation
  evidence subject to existing transport policy and effective-correlation
  enforcement
