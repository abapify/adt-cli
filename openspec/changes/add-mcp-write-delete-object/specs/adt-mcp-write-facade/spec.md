## ADDED Requirements

### Requirement: Write facade implements exactly one destructive object deletion action

The opt-in `sap_write` facade SHALL implement `delete_object` in addition to the previously implemented actions. The action enum SHALL be exactly `create_object_with_source`, `update_source`, `edit_method`, `delete_object`, `checkin_dry_run`, `checkin_apply` in that order.

`clone_object`, `sap_admin`, and all other facade write actions SHALL remain unimplemented and projection-only.

#### Scenario: tools/list exposes the implemented write action set

- **WHEN** an MCP client lists the facade-capable server tools
- **THEN** `sap_write` advertises exactly `create_object_with_source`, `update_source`, `edit_method`, `delete_object`, `checkin_dry_run`, and `checkin_apply` in that order
- **THEN** the clone object facade action is not advertised as implemented

### Requirement: Facade deletion reuses the exact fine-grained deletion behavior

Facade `delete_object` SHALL execute the exact same implementation as fine-grained `delete_object`. Deletion mechanics SHALL live in transport-agnostic `@abapify/adt-services` with unchanged supported types, casing, and `corrNr` behavior; MCP-specific quickSearch URI resolution SHALL remain in the shared MCP operation helper. Dispatch SHALL be static and whitelisted, with no dynamic dispatch and no process-global ADK mutation.

#### Scenario: typed deletion dispatches the whitelisted contract endpoints

- **WHEN** deletion executes for `PROG`, `INCL`, `CLAS`, `INTF`, `FUGR`, `DEVC`, `DOMA`, `DTEL`, `TABL`, `STRUCT`, `DDLS`, `DCLS`, `BDEF`, `SRVD`, or `SRVB`
- **THEN** the typed-contract DELETE endpoint is used with the object name lowercased except DEVC verbatim, and `corrNr` is passed only when a transport is given

#### Scenario: fallback deletion resolves the URI and issues a direct DELETE

- **WHEN** deletion input uses a type outside the typed whitelist
- **THEN** the object URI is resolved through the MCP quickSearch helper and a direct DELETE with optional `corrNr` is issued
- **WHEN** deletion input uses a qualified subtype identifier such as `FUGR/FF`
- **THEN** base-type zero-network resolution is not used, and the quickSearch result must match both object name and exact subtype before any DELETE is issued
- **WHEN** the URI cannot be resolved exactly
- **THEN** the outcome is the exact `Object '<NAME>' not found` error with the uppercase-normalized name

#### Scenario: fine-grained and facade output parity

- **WHEN** fine-grained `delete_object` and facade `delete_object` run for the same deletion input
- **THEN** both produce the same success JSON `{ status: 'deleted', objectName, objectType }` with uppercase-normalized object name and type, and the same failure behavior

#### Scenario: exactly one client resolution

- **WHEN** `sap_write` runs `delete_object`
- **THEN** validation runs first, exactly one client is resolved, and the shared deletion behavior executes on that client with no extra reads, no activation, no rollback semantics, and no fabricated confirmation prompt behavior

### Requirement: Facade deletion validation is strict and action-specific

Before client resolution or SAP I/O, validation SHALL require unpadded nonblank `objectName` and `objectType` plus optional unpadded nonblank `transport`. The explicit type requirement is intentionally stricter than the fine-grained optional type because destructive evidence must be explicit; lowercase stays accepted through adapter normalization. Validation SHALL reject cross-action, raw `dryRun`, raw object URI, unknown, and irrelevant fields. Dispatch SHALL remain explicit and static.

#### Scenario: missing or blank required fields

- **WHEN** `delete_object` input lacks `objectName` or `objectType`, or provides blank or padded values
- **THEN** validation rejects it before client resolution or SAP I/O

#### Scenario: irrelevant or unknown input is supplied

- **WHEN** `delete_object` receives a source-write, creation, method-edit, checkin, activation, or clone field, raw `dryRun`, a raw object URI field, or an unknown field
- **THEN** validation rejects it before client resolution or SAP I/O

### Requirement: Write-safety binding uses the canonical destructive-delete identity

Facade `delete_object` SHALL bind to the existing canonical identity `sap.repository.object.delete` (risk class `destructive_delete`) without duplicating it, with truthful service, helper, and facade evidence. Object, type, and transport evidence SHALL remain exact user input, and action-rejected control flags SHALL NOT be represented as effective operation input.

#### Scenario: default read-only denies before client resolution

- **WHEN** `delete_object` is evaluated under the default read-only policy
- **THEN** write-safety denies it before client resolution

#### Scenario: write opt-in alone is insufficient

- **WHEN** write operations are enabled without destructive-delete enablement
- **THEN** the facade deletion is denied with the destructive-delete gate reason before client resolution

#### Scenario: destructive-delete enablement permits absent other denies

- **WHEN** write operations and destructive deletion are enabled and no object/type/transport scope deny applies
- **THEN** write-safety allows the facade deletion through the canonical `sap.repository.object.delete` identity shared with fine-grained delete tools

#### Scenario: scope evidence remains exact

- **WHEN** object type or transport scope denies match the invocation
- **THEN** the facade deletion is denied using the exact object/type/transport input evidence

### Requirement: Destination operation class is write

The destination operation-class catalogue SHALL classify facade `delete_object` as write. Unimplemented facade actions SHALL remain unknown and fail closed as write-class unknowns. Fail-closed scoped/destination behavior and admission/write-safety ordering SHALL be preserved.

#### Scenario: write authority admits the deletion action class

- **WHEN** destination admission evaluates `delete_object`
- **THEN** the operation class is write

### Requirement: CLI parity evidence is honest about lifecycle differences

Canonical CLI object delete SHALL NOT be rewritten. CLI↔MCP parity evidence SHALL compare the canonical CLI delete and facade deletion limited to observable deletion outcome and lifecycle evidence actually available in the mock, and SHALL document the pre-existing difference that the CLI uses the ADK lock/delete/unlock lifecycle while the facade issues one typed DELETE with optional `corrNr` and no editor lock lifecycle.

#### Scenario: CLI and facade delete parity for a mock-supported type

- **WHEN** canonical CLI class delete and facade `delete_object` both run against the mock for CLAS
- **THEN** both succeed at the typed class endpoint, the CLI lifecycle shows lock/delete/unlock ordering, and the facade shows exactly one typed DELETE with `corrNr` correlation, no lock lifecycle, and no activation

### Requirement: Evidence boundary is mock-only

No live SAP/BTP validation SHALL be claimed. All evidence SHALL consist of unit tests, mock/fixture integration tests, and CLI parity harness execution only. Benchmark canonical truth SHALL state that destructive delete object is implemented in the partial facade while clone object remains projection-only.

#### Scenario: mock-only evidence

- **WHEN** implementation evidence is cited
- **THEN** it consists of unit tests, mock/fixture integration tests, and CLI parity harness execution only
