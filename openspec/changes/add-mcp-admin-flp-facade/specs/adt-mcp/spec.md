## ADDED Requirements

### Requirement: Exactly four typed FLP administration facade actions

The server SHALL implement exactly four additional read-only `sap_admin`
actions: `flp_list_catalogs`, `flp_list_groups`, `flp_list_tiles`, and
`flp_get_tile`. The public enum order SHALL be exactly `connect`,
`disconnect`, `system_info`, `discovery`, `flp_list_catalogs`,
`flp_list_groups`, `flp_list_tiles`, `flp_get_tile`. All other administration
surfaces SHALL remain unimplemented and unadvertised.

#### Scenario: Exact public action enum

- **WHEN** a caller inspects `sap_admin` through tools/list on a facade-enabled
  surface
- **THEN** the action enum is exactly `connect`, `disconnect`, `system_info`,
  `discovery`, `flp_list_catalogs`, `flp_list_groups`, `flp_list_tiles`, and
  `flp_get_tile` in that order

#### Scenario: Generic administration remains absent

- **WHEN** a caller supplies `gcts`, `rfc`, `certificates`, coarse `flp`, or a
  generic operation-dispatch action
- **THEN** the implemented facade does not accept or dispatch that action

#### Scenario: Existing implemented actions remain unchanged

- **WHEN** regression tests invoke `connect`, `disconnect`, `system_info`, or
  `discovery`
- **THEN** their behavior, output shapes, validation, safety classification,
  and dispatch remain unchanged

### Requirement: Fine-grained FLP tools remain compatibility production tools

The fine-grained `list_flp_catalogs`, `list_flp_groups`, `list_flp_tiles`, and
`get_flp_tile` tools SHALL remain registered production MCP tools. They SHALL
be thin adapters over shared FLP operation implementations and SHALL preserve
their existing endpoint selection, normalization, success JSON, error prefixes,
and public registration behavior for every tested input.

#### Scenario: Fine-grained registration remains

- **WHEN** the default or combined MCP surface lists tools
- **THEN** all four fine-grained FLP tools remain registered with their
  existing names

#### Scenario: Fine-grained output remains unchanged

- **WHEN** fine-grained FLP tools execute against existing mock Page Builder
  fixtures
- **THEN** their normalized JSON output and compatibility error prefixes are
  unchanged while using the shared implementation

### Requirement: Facade FLP actions exactly reuse fine-grained behavior

Each facade FLP action SHALL delegate to the same shared operation
implementation as the corresponding fine-grained tool. For valid input the
facade SHALL preserve the same client resolution behavior, endpoint selection,
response normalization, success JSON, error prefix behavior, and absence of
extra endpoint calls. It SHALL NOT fabricate metadata or add facade-specific
payload fields.

#### Scenario: Catalog list parity

- **WHEN** valid fine-grained `list_flp_catalogs` and facade
  `flp_list_catalogs` calls execute against equivalent mock state
- **THEN** their parsed JSON payloads are exactly equal

#### Scenario: Group list parity

- **WHEN** valid fine-grained `list_flp_groups` and facade `flp_list_groups`
  calls execute against equivalent mock state
- **THEN** their parsed JSON payloads are exactly equal

#### Scenario: Tile list parity without a catalog

- **WHEN** valid fine-grained `list_flp_tiles` and facade `flp_list_tiles`
  calls omit `catalogId`
- **THEN** both use the unfiltered Chips entity-set endpoint and return exactly
  equal normalized JSON

#### Scenario: Tile list parity with a catalog

- **WHEN** valid fine-grained `list_flp_tiles` and facade `flp_list_tiles`
  calls supply non-empty `catalogId`
- **THEN** both use the catalog-bound Chips endpoint for that exact catalog and
  return exactly equal normalized JSON

#### Scenario: Tile read parity

- **WHEN** valid fine-grained `get_flp_tile` and facade `flp_get_tile` calls
  supply the same tile id
- **THEN** both use the single-Chip endpoint and return exactly equal normalized
  JSON or null normalization output

#### Scenario: Error-prefix parity

- **WHEN** shared FLP execution reaches an error boundary
- **THEN** facade output preserves the exact fine-grained error text prefix for
  the corresponding action rather than introducing a generic facade prefix

### Requirement: FLP action validation precedes client resolution

`flp_list_catalogs` and `flp_list_groups` SHALL accept only routing fields.
`flp_list_tiles` SHALL also accept optional non-empty `catalogId`.
`flp_get_tile` SHALL require non-empty `tileId`. Cross-action, irrelevant,
unknown, and raw URI fields SHALL be rejected before client resolution,
destination lease creation, or SAP I/O. Invalid input SHALL NOT be silently
stripped.

#### Scenario: Catalog and group listing reject irrelevant identifiers

- **WHEN** `flp_list_catalogs` or `flp_list_groups` receives `catalogId`,
  `tileId`, `scope`, `filter`, `objectUri`, `objectUris`, or an unknown field
- **THEN** validation rejects the call before client resolution

#### Scenario: Empty catalog id is facade validation hardening

- **WHEN** facade `flp_list_tiles` receives an empty-string `catalogId`
- **THEN** validation rejects the call before client resolution rather than
  treating it as absent and broadening the query

#### Scenario: Tile id is required and non-empty

- **WHEN** facade `flp_get_tile` omits `tileId` or supplies an empty string
- **THEN** validation rejects the call before client resolution

#### Scenario: Cross-action tile inputs are rejected

- **WHEN** `flp_get_tile` receives `catalogId` or `flp_list_tiles` receives
  `tileId`
- **THEN** validation rejects the call before client resolution

#### Scenario: Raw URI fields remain rejected

- **WHEN** any FLP facade action receives `objectUri` or `objectUris`
- **THEN** validation rejects the call before client resolution

### Requirement: Typed FLP actions are read operations in normal enforcement

Exactly the four typed FLP facade actions SHALL be classified as `read` in the
server operation-class catalogue. Unknown, missing, or unimplemented
administration actions SHALL fail closed as write. The implementation SHALL NOT
bypass destination admission, write-safety evaluation, audit recording, or
scoped execution wrappers.

#### Scenario: Typed actions classify as read

- **WHEN** operation-class resolution evaluates each of the four implemented
  FLP actions
- **THEN** each action is classified as read

#### Scenario: Unknown actions fail closed

- **WHEN** operation-class resolution evaluates a missing, unknown, or
  unimplemented administration action
- **THEN** the result remains the fail-closed write class

#### Scenario: Scoped wrappers remain active

- **WHEN** FLP facade calls execute in destination or scoped mode
- **THEN** destination admission and scoped execution checks run through the
  existing wrappers before handler execution

### Requirement: FLP facade has a truthful CLI boundary

This slice SHALL NOT create CLI commands for the four FLP facade actions and
SHALL NOT fabricate unsupported parity. Documentation SHALL truthfully state
that exact canonical CLI FLP read commands already exist and that facade parity
is transitive mock evidence through exact fine-grained equality, not a new CLI
surface or live validation.

#### Scenario: Existing CLI boundary is truthful

- **WHEN** documentation or benchmark evidence describes the four FLP facade
  actions
- **THEN** it states that exact canonical CLI FLP read commands already exist,
  that this slice creates no CLI command, and that any parity claim is bounded
  mock evidence through the fine-grained MCP tools

#### Scenario: Mock-only evidence boundary

- **WHEN** behavioral evidence is reported
- **THEN** it is identified as unit, fixture, static-registration, or in-process
  mock HTTP evidence and no live SAP/BTP validation is claimed
