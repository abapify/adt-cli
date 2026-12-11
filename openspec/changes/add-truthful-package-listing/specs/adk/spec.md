## ADDED Requirements

### Requirement: Bounded package object listing evidence

The ADK SHALL provide a bounded package object listing contract that returns
object rows together with structured evidence describing the number of returned
rows, the display limit, the requested one-extra-row probe, raw and filtered
row counts, tri-state completeness (`complete`, `truncated`, or `unknown`), and
the absence of total-count evidence. The contract SHALL validate the limit as a
positive safe integer before SAP I/O and SHALL never issue an unbounded
quickSearch request.

#### Scenario: Returned rows are not represented as totals

- **GIVEN** a package object listing produced through quickSearch
- **WHEN** a consumer inspects the result metadata
- **THEN** `returnedCount` is explicitly a returned-row count, `totalCount` is
  `null`, and `totalCountAvailable` is `false`

#### Scenario: Invalid limit fails before SAP I/O

- **WHEN** a caller supplies zero, a negative number, a non-integer, or an
  unsafe integer as the listing limit
- **THEN** validation fails before any quickSearch request is issued

#### Scenario: Probe overflow is classified conservatively

- **WHEN** post-filter rows exceed the display limit
- **THEN** completeness is `truncated`
- **WHEN** raw probe rows are consumed by rows removed during post-filtering so
  overflow can neither be proven nor disproven
- **THEN** completeness is `unknown`

### Requirement: Explicit missing-packageName filter policy

The bounded package object listing contract SHALL expose an explicit
`missingPackageName` policy with values `include` and `exclude`. The default
SHALL be `include` to preserve the existing lenient service-layer behavior.
ADK direct object listing SHALL use `exclude` to preserve its legacy strict
packageName equality semantics.

#### Scenario: Default service behavior remains lenient

- **GIVEN** a quickSearch row without `packageName`
- **WHEN** `listPackageObjectsBounded` is called without an explicit policy
- **THEN** the row survives local package filtering

#### Scenario: ADK direct objects preserve strict filtering

- **GIVEN** a quickSearch row without `packageName`
- **WHEN** `AdkPackage.listObjects()` performs direct object listing
- **THEN** the row is excluded because exact package evidence is absent

#### Scenario: Invalid policy fails before SAP I/O

- **WHEN** a caller supplies a missing-packageName policy other than `include`
  or `exclude`
- **THEN** validation fails before any quickSearch request is issued

### Requirement: Metadata-preserving package listing API

`AdkPackage` SHALL expose additive metadata-preserving methods for direct
objects, direct subpackages, recursive subpackages, and recursive objects. The existing
`getObjects()`, `getSubpackages()`, and `getAllObjects()` methods SHALL retain
their bare-array return types and remain compatibility wrappers. For the
default limit, legacy and metadata-preserving methods SHALL share lazy cache
entries so consumers do not trigger duplicate SAP I/O by mixing the two forms.

#### Scenario: Legacy object method remains compatible

- **WHEN** a consumer calls `AdkPackage.getObjects()`
- **THEN** the result is a bare array of direct objects and no listing metadata
  is required by the type signature

#### Scenario: Metadata-preserving object method exposes evidence

- **WHEN** a consumer calls `AdkPackage.listObjects()`
- **THEN** the result contains both the object rows and structured listing
  metadata

#### Scenario: Metadata-preserving recursive subpackage method exposes rows and evidence

- **WHEN** a consumer calls `AdkPackage.listAllSubpackages()`
- **THEN** the result contains both the discovered subpackage rows and
  structured aggregate listing metadata

### Requirement: Direct subpackage listing evidence

`AdkPackage.listSubpackages()` SHALL identify direct children by loading
hierarchical quickSearch candidates and comparing each candidate package's
superPackage. Its metadata SHALL distinguish returned direct subpackage rows
from hierarchical candidate rows and SHALL classify completeness conservatively
when the bounded probe window is exhausted.

#### Scenario: Direct-child overflow is truncated evidence

- **WHEN** more direct subpackages are discovered within the probe window than
  the display limit
- **THEN** the returned rows are bounded and completeness is `truncated`

#### Scenario: Hierarchical probe exhaustion is unknown evidence

- **WHEN** the bounded hierarchical response fills the probe window but direct
  children within that window do not exceed the display limit
- **THEN** completeness is `unknown` because omitted hierarchical candidates
  might have been direct children

### Requirement: Recursive package object evidence is aggregate and conservative

`AdkPackage.listAllObjects()` SHALL return deduplicated recursive object rows
with aggregate metadata. Aggregate metadata SHALL include per-package object
and subpackage-discovery evidence and SHALL NOT represent the aggregate
returned-row count as an exact total.

#### Scenario: Aggregate completeness is conservative

- **WHEN** any contributing listing is truncated
- **THEN** aggregate completeness is `truncated`
- **WHEN** no contributing listing is truncated but at least one is unknown
- **THEN** aggregate completeness is `unknown`
- **WHEN** every contributing listing is complete
- **THEN** aggregate completeness is `complete`

#### Scenario: Recursive result is not an exact total

- **WHEN** a consumer inspects recursive listing metadata
- **THEN** the object count is labelled as returned rows, total-count evidence
  is unavailable, and per-package listing evidence is present
