## ADDED Requirements

### Requirement: Write facade implements exactly one object clone action

The opt-in `sap_write` facade SHALL implement `clone_object` in addition to the previously implemented actions. The action enum SHALL be exactly `create_object_with_source`, `update_source`, `edit_method`, `delete_object`, `clone_object`, `checkin_dry_run`, `checkin_apply` in that order.

Only `clone_object` is added by this change. `sap_admin` and all other facade write actions SHALL remain unimplemented and projection-only.

#### Scenario: tools/list exposes the implemented write action set

- **WHEN** an MCP client lists the facade-capable server tools
- **THEN** `sap_write` advertises exactly `create_object_with_source`, `update_source`, `edit_method`, `delete_object`, `clone_object`, `checkin_dry_run`, and `checkin_apply` in that order
- **THEN** no administration facade action is advertised as implemented

### Requirement: Facade clone reuses the exact fine-grained clone behavior

Facade `clone_object` SHALL execute the exact same implementation as fine-grained `clone_object`. Dispatch SHALL be static and whitelisted, with no arbitrary dynamic dispatch and no process-global mutation.

The deterministic URI construction SHALL remain clone-specific; the broader MCP URI resolver SHALL NOT move in this slice.

#### Scenario: composite clone ordering is preserved

- **WHEN** clone executes
- **THEN** the operation resolves the optional metadata description first, reads the typed source second, creates the target shell through shared `createAdtObject` third, resolves the deterministic target object URI fourth, and performs locked source copy plus unlock fifth
- **THEN** creation passes `corrNr` only when a transport is supplied, and the source PUT uses the lock handle plus effective transport correlation exactly as the fine-grained implementation did

#### Scenario: supported typed reads and deterministic URIs

- **WHEN** cloning `PROG`, `CLAS`, or `INTF`
- **THEN** the source is read through the matching typed contract endpoint using the lowercase object name
- **THEN** the deterministic target URI is `/sap/bc/adt/programs/programs/<lowercase-name>`, `/sap/bc/adt/oo/classes/<lowercase-name>`, or `/sap/bc/adt/oo/interfaces/<lowercase-name>` respectively

#### Scenario: description fallback is preserved

- **WHEN** `targetDescription` is absent or empty
- **THEN** the operation attempts the same metadata description read and falls back to `Copy of <source description>` when metadata contains a description, otherwise `Copy of <source object name>`
- **WHEN** the metadata read fails or has no description
- **THEN** the fallback is exactly `Copy of <source object name>`

#### Scenario: unsupported type compatibility

- **WHEN** the normalized runtime base source type is unsupported
- **THEN** the operation fails before client resolution in the facade with exactly `Object type '<TYPE>' is not supported for cloning. Supported types: PROG, CLAS, INTF`
- **THEN** fine-grained `clone_object` preserves the same structured error text

#### Scenario: fine-grained and facade output parity

- **WHEN** fine-grained `clone_object` and facade `clone_object` run for the same clone input
- **THEN** both produce the same success JSON `{ status: 'cloned', sourceObject: { name, type }, targetObject: { name, type, description, uri } }` using the same normalization behavior
- **THEN** SAP/client failures use the same `Clone object failed:` adapter-boundary prefix

#### Scenario: exactly one client resolution

- **WHEN** `sap_write` runs `clone_object`
- **THEN** validation runs first, exactly one client is resolved, and the shared clone behavior executes on that client
- **THEN** the facade performs no extra activation, no rollback/delete of the target shell if copy fails, and no fabricated confirmation behavior

### Requirement: Clone input normalization preserves compatibility

Supported source object types SHALL be exactly `PROG`, `CLAS`, and `INTF`. Adapter normalization SHALL preserve uppercase plus runtime-base behavior (`type.toUpperCase().split('/')[0]`) and uppercase source/target-name casing. Lowercase input and accepted qualified aliases SHALL remain accepted.

#### Scenario: lowercase and qualified base aliases execute

- **WHEN** `sourceObjectType` is lowercase or qualified and its runtime base is supported
- **THEN** the clone behavior uses the supported uppercase base type

### Requirement: Object clone mechanics are transport-agnostic

Clone mechanics SHALL live in transport-agnostic `@abapify/adt-services` as far as behavior allows: supported-type guards, typed source reads, deterministic clone URI construction, metadata-description fallback, shell creation through `createAdtObject`, and lock/PUT/unlock source-copy mechanics.

#### Scenario: shared mechanics have no MCP transport dependency

- **WHEN** clone mechanics execute
- **THEN** they depend on the ADT client/service contracts rather than MCP registration or CLI transport modules

### Requirement: Facade clone validation is strict and action-specific

Before client resolution or SAP I/O, validation SHALL require unpadded nonblank `sourceObjectName`, `sourceObjectType`, and `targetObjectName`; SHALL accept optional string `targetDescription` with exact existing empty/missing fallback behavior; and SHALL accept optional unpadded nonblank `targetPackage` and `transport`.

Validation SHALL reject raw `dryRun`, raw object URI fields, unknown fields, and fields irrelevant to clone. Dispatch SHALL remain explicit and static.

#### Scenario: missing, blank, or padded required fields

- **WHEN** `clone_object` input lacks required fields or provides blank or padded values
- **THEN** validation rejects it before client resolution or SAP I/O

#### Scenario: accepted normalization-compatible type aliases

- **WHEN** `sourceObjectType` is lowercase or a qualified alias whose runtime base type is `PROG`, `CLAS`, or `INTF`
- **THEN** validation accepts it and adapter normalization executes the same base-type clone behavior as fine-grained `clone_object`

#### Scenario: irrelevant or unknown input is supplied

- **WHEN** `clone_object` receives a generic object field, source-write/creation/method-edit/deletion/checkin/activation field, raw `dryRun`, a raw object URI field, or an unknown field
- **THEN** validation rejects it before client resolution or SAP I/O

### Requirement: Write-safety binding uses the canonical clone identity

Facade `clone_object` SHALL bind to the existing canonical identity `sap.repository.object.clone` (risk class `write`) without duplicating it, with truthful service, helper, and facade evidence. Action-rejected control flags SHALL NOT be represented as effective operation input.

#### Scenario: default read-only denies before client resolution

- **WHEN** `clone_object` is evaluated under the default read-only policy
- **THEN** write-safety denies it before client resolution

#### Scenario: explicit write opt-in permits absent other denies

- **WHEN** write operations are enabled and no object/type/package/transport scope deny applies
- **THEN** write-safety allows the facade clone through the canonical `sap.repository.object.clone` identity shared with fine-grained `clone_object`

### Requirement: Facade clone write-safety evidence is action-specific

Because facade generic `objectName`/`objectType` fields are absent for clone, policy evidence SHALL use normalized `sourceObjectType` as type evidence, `targetObjectName` as object evidence, `targetPackage` as package evidence, and `transport` as transport evidence. Exact qualified source-type aliases SHALL be evaluated fail-closed.

#### Scenario: scope evidence remains exact

- **WHEN** runtime-base type, exact qualified source type alias, target object, target package, or transport scope denies match the invocation
- **THEN** the facade clone is denied using that exact evidence

### Requirement: Destination operation class is write

The destination operation-class catalogue SHALL classify facade `clone_object` as write. Unimplemented facade actions SHALL remain unknown and fail closed as write-class unknowns. Fail-closed scoped/destination behavior and admission/write-safety ordering SHALL be preserved.

#### Scenario: write authority admits the clone action class

- **WHEN** destination admission evaluates `clone_object`
- **THEN** the operation class is write

### Requirement: CLI parity is not claimed

No canonical CLI clone command exists and none SHALL be created by this change. CLI parity evidence SHALL NOT be fabricated. Parity evidence SHALL be limited to fine-grained MCP versus facade behavior plus mock/service/unit evidence.

#### Scenario: no CLI clone parity claim

- **WHEN** implementation evidence is cited
- **THEN** it does not claim canonical CLI clone parity because no canonical CLI clone command exists

### Requirement: Evidence boundary is mock-only

No live SAP/BTP validation SHALL be claimed. All evidence SHALL consist of unit tests, mock/fixture integration tests, generated-artifact freshness checks, and static policy/scope tests only.

#### Scenario: mock-only evidence

- **WHEN** implementation evidence is cited
- **THEN** it consists of unit tests, mock/fixture integration tests, generated-artifact freshness checks, and static policy/scope tests only
