# adt-flow-checkout Specification

## Purpose

Materialize selected immutable transport sources while preserving repository
ownership and source components outside the transport scope.

## Requirements

### Requirement: Conflicting explicit PROG subtype evidence fails closed

Conflicting explicit ADT subtype evidence for one canonical PROG repository
object SHALL fail closed. Neither row SHALL win by encounter order, no source
version SHALL be selected, and partial or index-only modes SHALL NOT convert
the contradiction into an ordinary omission. The public diagnostic SHALL use
the stable `REPOSITORY_OBJECT_SUBTYPE_CONFLICT` code with structured object
and subtype detail.

#### Scenario: Conflict evidence is not filtered out by package scope

- **GIVEN** a manifest-carried subtype-conflict row has no package because
  package metadata discovery has not run
- **WHEN** package-scope configuration selects only unrelated packages
- **THEN** checkout or indexing still fails closed with the public conflict
  diagnostic before object metadata loading, source reads, source writes, or
  descriptor writes

#### Scenario: Pre-conflict-audit exact-head cache is not reused

- **GIVEN** an exact-head transport descriptor written before the subtype
  conflict audit exists
- **WHEN** a later checkout could reuse that descriptor without rebuilding
  the manifest
- **THEN** the descriptor does not satisfy the exact-head fast path
- **THEN** checkout rebuilds and evaluates the manifest before selecting any
  cached source state

#### Scenario: PROG/P and PROG/I evidence conflicts in either row order

- **GIVEN** transport evidence resolves the same canonical `R3TR/PROG/<NAME>`
  object once as `PROG/P` and once as `PROG/I`
- **WHEN** the rows are supplied in either order
- **THEN** the manifest does not select the first row as the object identity
- **THEN** the diagnostic details contain object `R3TR/PROG/<NAME>` and
  subtypes `['PROG/I', 'PROG/P']`
- **THEN** checkout fails before object metadata loading, source reads,
  source writes, or descriptor writes

#### Scenario: Missing include metadata cannot hide contradictory evidence

- **GIVEN** explicit evidence identifies one row as `PROG/I` and another row
  for the same canonical `R3TR/PROG/<NAME>` object as `PROG/P`
- **WHEN** loading the include metadata fails or exposes no source component
- **THEN** the unresolved metadata does not reclassify the row as ordinary
  missing evidence
- **THEN** checkout or indexing still fails closed with the public conflict
  diagnostic

#### Scenario: Compatible program subtype evidence still deduplicates

- **GIVEN** one bare `PROG` row and one explicit `PROG/I` row resolve to the
  same canonical object, or two rows carry the identical explicit subtype
- **WHEN** checkout groups the entries
- **THEN** they remain one deterministic object group
- **THEN** the explicit subtype is preserved for object metadata loading

### Requirement: Selected class updates preserve unselected baseline components

Flow checkout SHALL retain existing class source components that the transport
manifest did not select or delete. This applies to recognized legacy abapGit
files without descriptors and to indexed class files. The preserved bytes and
ownership hashes SHALL remain available for a later component checkout.
Previously indexed selections SHALL retain their original version references;
legacy preserved files SHALL NOT receive invented SAP versions.

#### Scenario: Main-only repair in an existing class

- **GIVEN** an existing class has main, local definitions, local implementations,
  macros and test classes, with or without object descriptors
- **WHEN** a transport selects only the class main source
- **THEN** the new main source is materialized and all unselected class source
  files remain byte-identical
- **THEN** unrelated objects remain unchanged and no mutable include is fetched

#### Scenario: Package relocation keeps the class together

- **WHEN** the selected class is materialized in a different package directory
- **THEN** preserved companions move with the class and retain their bytes

#### Scenario: Explicit deletion remains effective

- **WHEN** an exact manifest explicitly deletes a selected class component
- **THEN** that component is removed while the unselected components remain
- **WHEN** an exact whole-class deletion is selected
- **THEN** the complete owned class is removed

#### Scenario: Duplicate legacy components are ambiguous

- **GIVEN** two legacy paths map to the same preserved class component destination
- **WHEN** checkout plans the class update
- **THEN** checkout fails before source or descriptors change

#### Scenario: Later checkout selects a preserved companion

- **GIVEN** a main-only checkout preserved an unselected companion and its hash
- **WHEN** a later transport selects that companion
- **THEN** its selected source replaces the preserved bytes without an ownership collision
- **THEN** the remaining unselected class components remain unchanged

#### Scenario: Preserved version references depend on prior indexing

- **GIVEN** a checkout changes main from version 00002 to 00003
- **WHEN** an indexed class companion is preserved
- **THEN** the descriptor keeps its original version 00002 and source URI
- **WHEN** a legacy companion without a prior descriptor is preserved
- **THEN** no SAP version or source URI is invented for it

#### Scenario: A deletion-only companion transport keeps the class

- **GIVEN** an existing class with main and local source components
- **WHEN** a transport selects only the deletion of a local implementation
- **THEN** that implementation is removed and the other source components remain
- **THEN** the class descriptor remains present rather than becoming a whole-class tombstone

#### Scenario: Symlinked preserved source is rejected

- **GIVEN** indexed ownership names a companion symlink, including a target inside the repository
- **WHEN** checkout attempts to preserve or relocate that companion
- **THEN** it fails before source or descriptors change and does not copy the target bytes

#### Scenario: Baseline before a companion addition keeps the class

- **GIVEN** an existing class with main and local source components
- **WHEN** baseline checkout selects a companion added by the requested transport
- **THEN** that companion is absent from the baseline, with the other components unchanged
- **THEN** the class remains present for the subsequent head checkout

#### Scenario: Companion deletion does not recreate an absent class

- **GIVEN** the workspace has no present class descriptor or owned class source
- **WHEN** head checkout selects only a companion deletion
- **THEN** it retains the deleted/absent owner boundary rather than creating a present metadata-only class

#### Scenario: Case-variant legacy companions collide

- **GIVEN** two owned source files differ only in companion suffix case
- **WHEN** checkout plans preservation of their shared component
- **THEN** the repository collision check rejects the plan before writes
