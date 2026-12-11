## ADDED Requirements

### Requirement: Package object counts are returned-row evidence

`adt package list` and `adt get package --objects` SHALL NOT present bounded
package object array lengths as exact package totals. Human output SHALL label
counts as returned rows and SHALL surface completeness evidence
(`complete`, `truncated`, or `unknown`) whenever listing metadata is available.

#### Scenario: Direct object listing heading is explicit

- **WHEN** a user lists direct package objects in human output
- **THEN** the object heading states the number of returned rows and its
  completeness evidence rather than presenting only a bare count

#### Scenario: Type group counts remain row counts

- **WHEN** objects are grouped by type in long output
- **THEN** each type count is labelled or scoped as a count of returned rows,
  not an exact package type total

### Requirement: Package listing JSON includes structured evidence

When object or subpackage listing metadata is available, JSON output from
`adt package list` and `adt get package --objects` SHALL include structured
listing metadata alongside the existing object and subpackage arrays. The JSON
contract SHALL preserve `totalCount: null` and `totalCountAvailable: false`
rather than inventing exact totals.

#### Scenario: Direct JSON output includes object listing metadata

- **WHEN** a user requests JSON output for a direct package object listing
- **THEN** the payload contains the objects array and structured
  `objectListing` metadata

#### Scenario: JSON does not fabricate totals

- **WHEN** a bounded or unknown listing is serialized as JSON
- **THEN** the payload exposes completeness evidence and does not provide an
  exact `totalCount`

#### Scenario: Subpackage-only JSON does not fabricate an empty object listing

- **WHEN** a user requests JSON output with `--subpackages-only`
- **THEN** the payload omits `objects` and `objectListing` because object
  listing was not queried, rather than presenting an empty array as evidence

### Requirement: Recursive package CLI output uses aggregate truth evidence

Recursive package object output SHALL use aggregate per-package evidence or an
explicitly documented bounded compatibility path. It SHALL NOT convert the
recursive deduplicated returned-row count into an exact total.

#### Scenario: Recursive human output is explicit

- **WHEN** a user requests recursive package objects in human output
- **THEN** the count is labelled as returned rows and aggregate completeness is
  shown

#### Scenario: Recursive JSON output is inspectable

- **WHEN** a user requests recursive package objects as JSON
- **THEN** the payload contains aggregate evidence that can be traced to
  per-package object and subpackage-discovery listings
