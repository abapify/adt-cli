## ADDED Requirements

### Requirement: Shared bounded package object listing evidence

The service layer SHALL provide a transport-agnostic package object listing
operation that applies a caller-selected positive display limit, requests one
additional quickSearch row as overflow evidence, preserves the existing local
package filtering semantics, and returns at most the display limit of filtered
objects. The operation SHALL expose explicit returned-count, limit, probe-size,
raw-count, filtered-count, completeness, and total-count availability metadata.

#### Scenario: Under-limit result has explicit returned-count evidence

- **GIVEN** quickSearch returns fewer rows than the requested one-extra probe
  window and all returned rows survive local package filtering
- **WHEN** the shared package object listing operation completes
- **THEN** `objects.length`, legacy-compatible `count`, and
  `objectListing.returnedCount` are equal
- **AND** `objectListing.limit` is the applied display limit
- **AND** `objectListing.completeness` is `complete`
- **AND** no exact total count is emitted

#### Scenario: Definite local-filter overflow is truncated

- **GIVEN** the number of rows surviving local package filtering exceeds the
  display limit
- **WHEN** the shared package object listing operation completes
- **THEN** at most `limit` objects are returned
- **AND** `count` remains the count of returned rows rather than a total
- **AND** `objectListing.completeness` is `truncated`

#### Scenario: Post-filter overflow evidence remains unknown

- **GIVEN** quickSearch fills the one-extra probe window
- **AND** rows filtered out locally cause the surviving filtered row count to
  be at or below the display limit
- **WHEN** the shared package object listing operation completes
- **THEN** the result is not represented as complete
- **AND** `objectListing.completeness` is `unknown`

#### Scenario: Total count is unavailable rather than invented

- **WHEN** any shared bounded package object listing completes successfully
- **THEN** `objectListing.totalCountAvailable` is `false`
- **AND** `objectListing.totalCount` is null
- **AND** neither `count` nor `returnedCount` is documented or named as an
  exact package total

### Requirement: Package names use the canonical SAP uppercase form

The shared operation SHALL normalize the caller-supplied package name to upper
case once and use that canonical form for both the quickSearch package query
and local package filtering.

#### Scenario: Lower-case package input is canonicalized

- **WHEN** the shared operation receives a lower-case or mixed-case package
  name
- **THEN** quickSearch is invoked with the upper-case package name
- **AND** local package filtering compares against the same canonical form

### Requirement: Display limit validation supports exact overflow probing

The shared operation SHALL reject non-integer, non-positive, unsafe-integer,
and `Number.MAX_SAFE_INTEGER` display limits before SAP I/O so that the
one-extra probe request remains exactly representable.

#### Scenario: Invalid limit fails before quickSearch

- **WHEN** the shared operation receives a display limit of zero, a negative
  number, a fraction, an unsafe integer, or `Number.MAX_SAFE_INTEGER`
- **THEN** it fails with a validation error before invoking quickSearch

#### Scenario: Valid limit scales probe request

- **WHEN** the shared operation receives a valid display limit
- **THEN** quickSearch is invoked with `maxResults` equal to that limit plus
  one
