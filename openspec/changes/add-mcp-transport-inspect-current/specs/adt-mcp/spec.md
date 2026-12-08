## ADDED Requirements

### Requirement: Inspect-current transport composite action

The server SHALL implement `sap_transport` action `inspect_current` as an
opt-in read-only deterministic composite over existing typed CTS/system read
contracts. The public `sap_transport` action enum order SHALL be exactly
`inspect_current`, `list`, `inspect`, `objects`, `metadata`. The action SHALL
NOT accept an explicit `transport` selector because explicit transport
inspection remains the existing `inspect` action.

#### Scenario: Exact public action enum

- **WHEN** a caller inspects the `sap_transport` input schema through
  tools/list
- **THEN** the action enum is exactly `inspect_current`, `list`, `inspect`,
  `objects`, and `metadata` in that order

#### Scenario: Successful composite dispatch

- **WHEN** a caller invokes a valid `inspect_current` action through the opt-in
  facade surface
- **THEN** the server returns the same deterministic composite result shape as
  the corresponding CLI JSON path

#### Scenario: Explicit transport is rejected

- **WHEN** a caller supplies `transport` to `inspect_current`
- **THEN** validation rejects the call before client resolution or SAP I/O

### Requirement: Current-transport selection is typed and deterministic

The implementation SHALL resolve the default owner from typed SAP/session
evidence and SHALL NOT infer it from caller metadata or silently use `*` as
the implicit owner. Defaults SHALL be `trfunction = K` and `status = D`.
Explicit overrides SHALL be narrow, unambiguous values; `*` SHALL be accepted
only when explicitly supplied.

#### Scenario: Default owner uses typed SAP session evidence

- **WHEN** a caller omits owner
- **THEN** the implementation reads the typed systeminformation `userName` and
  uses it as the effective owner

#### Scenario: Missing current user fails

- **WHEN** the typed current-user source has no usable `userName`
- **THEN** the operation fails with a clear error before transport selection

#### Scenario: Caller connection metadata is not owner evidence

- **WHEN** connection arguments contain a username different from the typed
  current SAP user
- **THEN** that caller-supplied connection metadata is not used as the default
  transport owner

#### Scenario: First match wins in SAP response order

- **WHEN** the normalized FIND response contains multiple rows matching all
  effective filters
- **THEN** the first row in the SAP response order is selected without sorting
  or heuristic reordering

#### Scenario: No match fails before detail reads

- **WHEN** no normalized FIND row matches all effective filters
- **THEN** the operation returns a clear not-found error before header or
  object retrieval

### Requirement: Inspect-current output is deterministic and shared

The composite output SHALL be transport-agnostic service output shared exactly
by CLI JSON and MCP. It SHALL include the effective selection owner,
trfunction, status, and owner source; selected transport number; match count;
the exact transport header payload shape returned by the existing transport
get path; and the exact unfiltered objects payload shape returned by the
existing transport objects path. CLI and MCP SHALL NOT copy divergent shaping
logic.

#### Scenario: Composite shape includes selection evidence

- **WHEN** inspection succeeds
- **THEN** the result contains the effective owner, trfunction, status, owner
  source, selected transport number, and match count

#### Scenario: Header uses the existing get shape

- **WHEN** inspection succeeds
- **THEN** the header payload is the exact object shape returned by
  `client.services.transports.get` for the selected transport

#### Scenario: Objects use the existing unfiltered objects shape

- **WHEN** inspection succeeds
- **THEN** the objects payload is the exact unfiltered object-listing shape
  used by the existing transport objects path, including its transport list,
  wildcard filter echo, object rows, and source transport mapping

### Requirement: Inspect-current validation precedes client resolution

`inspect_current` input validation SHALL run before MCP client resolution or
SAP I/O. The action SHALL reject `transport`, `maxResults`, object-list
filters, additional transports, malformed owner/trfunction/status values, and
raw `objectUri`, `objectUris`, or `transportUri` escape hatches.

#### Scenario: Irrelevant fields fail before client resolution

- **WHEN** a caller supplies `transport`, `maxResults`, `objFunc`, `pgmid`,
  `type`, or `alsoTransports` to `inspect_current`
- **THEN** validation rejects the call before `resolveClient` or SAP I/O

#### Scenario: Raw URI escape hatches fail before client resolution

- **WHEN** a caller supplies `objectUri`, `objectUris`, or `transportUri` to
  `inspect_current`
- **THEN** validation rejects the call before `resolveClient` or SAP I/O

#### Scenario: Malformed filters fail before client resolution

- **WHEN** a caller supplies an empty, ambiguous, comma-containing,
  whitespace-containing, path-significant, percent-encoded, query, or fragment
  owner/trfunction/status value
- **THEN** validation rejects the call before `resolveClient` or SAP I/O

### Requirement: Existing transport facade behavior remains unchanged

The existing `list`, `inspect`, `objects`, and `metadata` actions SHALL retain
their behavior and output shapes. Fine-grained CTS transport tools SHALL remain
available and behaviorally compatible. The default `full` MCP surface SHALL
remain unchanged.

#### Scenario: Existing facade actions retain parity

- **WHEN** regression tests invoke existing facade actions and corresponding
  fine-grained tools
- **THEN** their output parity and behavior remain unchanged

#### Scenario: Default surface does not gain facade tools

- **WHEN** no opt-in facade surface is configured
- **THEN** `sap_transport` remains absent from the default advertised surface

### Requirement: Inspect-current is read-only enforcement evidence

`inspect_current` SHALL be classified as `read` in the server-owned
operation-class catalogue. It SHALL pass through the normal registration,
destination-admission, write-safety, audit, and enforcement wrappers without a
special bypass. It SHALL perform only SAP read I/O.

#### Scenario: Read credential permits inspect-current

- **GIVEN** trusted destination access containing the `read` class and an
  allowed destination
- **WHEN** a caller invokes a valid `inspect_current` action
- **THEN** destination admission permits dispatch subject to existing
  destination, write-safety, audit, and input-validation checks

#### Scenario: Default read-only posture admits inspect-current

- **GIVEN** the default MCP write-safety posture that permits reads but not
  writes
- **WHEN** a valid `inspect_current` action is evaluated
- **THEN** write safety does not deny it merely because write safety is enabled

#### Scenario: Mutating transport projection remains absent

- **WHEN** a caller or tools/list consumer looks for transport create, update,
  release, delete, reassign, or task-management facade actions
- **THEN** those actions are not accepted or advertised by `sap_transport`
