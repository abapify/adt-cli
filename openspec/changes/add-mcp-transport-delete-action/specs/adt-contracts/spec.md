## ADDED Requirements

### Requirement: Transport identifiers are encoded as one URI path segment

Typed transport request document endpoints SHALL treat `trkorr` as data, not
as raw URI structure. They SHALL encode it as exactly one URI path segment so
separators, query/fragment delimiters, backslashes, and caller-supplied
percent escapes cannot alter the endpoint hierarchy. This applies consistently
to typed single-document GET, POST, PUT, DELETE, release, reassignment, and
task-creation contract paths below `/sap/bc/adt/cts/transportrequests`.

#### Scenario: Path separators remain encoded data

- **WHEN** a typed transport document contract receives
  `../systeminformation` as `trkorr`
- **THEN** URL resolution keeps the encoded value below the transport-request
  document collection instead of normalizing it into another ADT resource

#### Scenario: Caller-supplied percent escapes are not decoded into structure

- **WHEN** a typed transport document contract receives `%2e%2e` as `trkorr`
- **THEN** the percent characters are encoded again as data and URL resolution
  does not treat the value as a dot-dot path segment

### Requirement: Invalid dot path segments fail before dispatch

Typed transport request document endpoints SHALL reject blank identifiers and
exact dot-only `.`/`..` segment values before dispatch because URL resolution
would otherwise collapse or rewrite the document path.

#### Scenario: Exact dot-only segments fail before dispatch

- **WHEN** a typed transport document contract receives exactly `.` or `..`
- **THEN** it rejects before request construction can normalize the document
  path onto the parent collection
