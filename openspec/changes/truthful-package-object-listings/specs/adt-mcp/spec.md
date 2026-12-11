## ADDED Requirements

### Requirement: MCP package listings share truthful bounded-listing metadata

`get_package` with `includeObjects=true`, `sap_read` action
`package_overview`, and `list_package_objects` SHALL use the shared bounded
package object listing operation rather than independent quickSearch/filtering
copies. Their successful JSON output SHALL preserve `objects` and `count` while
adding the shared `objectListing` metadata. `count` SHALL mean the number of
returned rows, not a total package object count.

#### Scenario: Fine-grained package read exposes additive metadata

- **WHEN** `get_package` is called with `includeObjects=true`
- **THEN** the output retains package metadata, `objects`, and returned-row
  `count`
- **AND** includes `objectListing` with returned count, applied limit 1000,
  probe request size 1001, raw/filtered counts, tri-state completeness, and
  total-count availability

#### Scenario: Facade package overview preserves fine-grained output

- **WHEN** `sap_read` is called with action `package_overview`
- **THEN** its successful output shape and listing metadata are identical to
  `get_package` with `includeObjects=true`

#### Scenario: Caller-controlled listing scales metadata

- **WHEN** `list_package_objects` is called with a valid `maxResults`
- **THEN** the output retains `objects` and returned-row `count`
- **AND** `objectListing.limit` equals that caller-selected maximum
- **AND** `objectListing.requestedMaxResults` is one greater than that maximum

### Requirement: list_package_objects validates bounded input consistently

`list_package_objects.maxResults` SHALL default to 200 and SHALL be validated
as an integer in `[1, Number.MAX_SAFE_INTEGER - 1]` before client resolution or
SAP I/O.

#### Scenario: Default remains backward compatible

- **WHEN** `list_package_objects` omits `maxResults`
- **THEN** the applied display limit is 200

#### Scenario: Invalid maxResults fails before client resolution

- **WHEN** `list_package_objects` receives zero, a negative number, a fraction,
  an unsafe integer, or `Number.MAX_SAFE_INTEGER` as `maxResults`
- **THEN** the MCP input validation rejects the call before client resolution
  or SAP I/O

### Requirement: MCP package listing truthfulness boundary is documented

MCP user-facing documentation SHALL distinguish returned-row count, applied
limit, completeness evidence, and total-count availability. It SHALL state that
quickSearch provides no modeled exact total count and SHALL NOT claim live
SAP/BTP validation for these semantics.

#### Scenario: Documentation does not overclaim package totals

- **WHEN** generated MCP reference documentation for `get_package`,
  `list_package_objects`, or `sap_read` describes package object output
- **THEN** it identifies `count` as a returned-row count and documents the
  tri-state completeness evidence and unavailable exact total
