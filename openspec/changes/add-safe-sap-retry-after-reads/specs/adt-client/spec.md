## ADDED Requirements

### Requirement: Bounded Retry-After parsing

The ADT client SHALL provide a pure dependency-free parser for RFC 7231
`Retry-After` delta-seconds and HTTP-date values. It SHALL use an injectable
clock, enforce RFC 7231 HTTP-date grammar/calendar/time semantics without
host-timezone-dependent parsing, apply the RFC 850 two-digit-year future
window, clamp adapter delays to 5000 milliseconds, and report whether the
result came from the header or fallback. Invalid or unusable values SHALL use
fallback provenance.

#### Scenario: Delta seconds are honored

- **GIVEN** a `Retry-After` header containing decimal digits
- **WHEN** the value is parsed
- **THEN** the result uses header provenance and the corresponding bounded
  millisecond delay

#### Scenario: HTTP date is honored

- **GIVEN** a valid future HTTP-date and an injected clock
- **WHEN** the value is parsed
- **THEN** the result uses header provenance and the positive date delta,
  clamped to the configured maximum

#### Scenario: RFC 850 years use the future-window rule

- **GIVEN** an RFC 850 HTTP-date whose initial two-digit-year interpretation
  is more than 50 years in the future relative to the injected clock
- **WHEN** the value is parsed
- **THEN** it is interpreted as the most recent past year with the same final
  two digits rather than as a far-future server delay

#### Scenario: Calendar-invalid HTTP dates fall back

- **WHEN** an otherwise grammar-valid HTTP-date contains a nonexistent
  calendar date or invalid time-of-day
- **THEN** the result uses fallback provenance rather than host-normalized
  date arithmetic

#### Scenario: Invalid values fall back

- **WHEN** the header is missing, empty, malformed, negative, non-finite, or
  an HTTP-date in the past
- **THEN** the result uses fallback provenance and the bounded fallback delay

#### Scenario: Excessive server delay is capped

- **GIVEN** a valid header whose value exceeds 5000 milliseconds
- **WHEN** the value is parsed for adapter use
- **THEN** the result is capped at 5000 milliseconds and keeps header
  provenance

### Requirement: Explicit bounded reads honor Retry-After on 429 and 503

When a caller explicitly opts into `readTextBounded` retries with
`maxAttempts` greater than one, retry delay selection for HTTP `429` and
`503` SHALL use the shared `Retry-After` parser. Absent or invalid headers
SHALL fall back to the existing bounded exponential backoff. This SHALL NOT
change the explicit read's existing retryable status set, transient network
classification, byte-limit behavior, error-body truncation behavior, or
cancellation semantics.

#### Scenario: Numeric 429 header controls the delay

- **GIVEN** an opted-in bounded read receives HTTP 429 with a valid
  `Retry-After` header
- **WHEN** a retry is scheduled
- **THEN** the delay is the parsed bounded header delay rather than default
  exponential backoff

#### Scenario: Numeric 503 header controls the delay

- **GIVEN** an opted-in bounded read receives HTTP 503 with a valid
  `Retry-After` header
- **WHEN** a retry is scheduled
- **THEN** the delay is the parsed bounded header delay rather than default
  exponential backoff

#### Scenario: Invalid header uses backoff fallback

- **GIVEN** an opted-in bounded read receives HTTP 429 or 503 with a missing
  or invalid `Retry-After` header
- **WHEN** a retry is scheduled
- **THEN** the existing bounded exponential fallback delay is used

#### Scenario: Cancellation still wins during delay

- **GIVEN** an opted-in bounded read is waiting for a retry delay
- **WHEN** the active execution cancellation signal aborts
- **THEN** the read rejects as cancellation and does not dispatch another
  network attempt

### Requirement: Automatic retry is limited to proven idempotent typed reads

Typed contract GET and HEAD operations invoked through `createAdtClient` SHALL
be distinguishable from raw fetches by explicit request metadata. The adapter
SHALL permit at most one automatic transient retry only for bodyless GET or
HEAD requests carrying `metadata.retryTransient: true`, excluding handshakes,
mutation-shaped gCTS GET endpoints, and `_action` requests. The automatic
retry SHALL apply only to HTTP 429 and 503 responses.

#### Scenario: Typed GET receives one automatic retry

- **GIVEN** a typed contract GET invoked through `createAdtClient`
- **WHEN** the first response is HTTP 429 or 503
- **THEN** at most one automatic transient retry is scheduled after a
  bounded delay

#### Scenario: Typed GET does not repeatedly retry

- **GIVEN** a typed contract GET whose first response is HTTP 429 or 503
- **WHEN** the second response is also HTTP 429 or 503
- **THEN** the second response is terminal and no additional automatic
  transient retry is scheduled

#### Scenario: Other transient statuses are not automatically retried

- **GIVEN** a typed contract GET invoked through `createAdtClient`
- **WHEN** the first response is HTTP 408, 500, 502, or 504 or a transient
  network failure occurs
- **THEN** the automatic typed-read path does not retry it

#### Scenario: Write methods never use automatic retry

- **WHEN** a POST, PUT, PATCH, DELETE, or other non-GET/HEAD request carries
  retry metadata
- **THEN** the adapter does not automatically retry it after HTTP 429 or 503

#### Scenario: Security session and action reads are excluded

- **WHEN** a GET or HEAD targets the ADT sessions endpoint, carries CSRF or
  security-session headers, carries an `_action` query key, or targets a
  mutation-shaped gCTS pull/push/branch-switch URL
- **THEN** the adapter does not automatically retry it even if retry metadata
  is present

#### Scenario: Encoded gCTS mutation action segments remain excluded

- **WHEN** a mutation-shaped gCTS pull/push/branch-switch action segment is
  percent-encoded in the request URL
- **THEN** the adapter still does not automatically retry it even if retry
  metadata is present

#### Scenario: gCTS repository identifiers are not mistaken for actions

- **WHEN** a plain repository detail GET uses a repository identifier such as
  `push` without an additional mutation action segment
- **THEN** the repository identifier alone does not exclude the otherwise
  eligible typed read from the bounded automatic retry

### Requirement: Raw fetch has no implicit typed-read retry

Raw `client.fetch` requests SHALL NOT receive automatic transient retry merely
because the caller chooses GET or HEAD. A caller MAY explicitly opt in through
the documented `retryTransient` fetch option only for an endpoint the caller
has proven idempotent, and the adapter SHALL still enforce the GET/HEAD,
bodyless, non-handshake, non-`_action`, and mutation-shaped gCTS exclusions.

#### Scenario: Raw GET is single attempt by default

- **GIVEN** a raw `client.fetch` GET without explicit retry opt-in
- **WHEN** the response is HTTP 429 or 503
- **THEN** exactly one network attempt is made

#### Scenario: Explicit raw read opt-in is bounded

- **GIVEN** a raw `client.fetch` GET with explicit documented retry opt-in
- **WHEN** the first response is HTTP 429 or 503
- **THEN** at most one retry is attempted under the same adapter exclusions

### Requirement: Retry remains inside one logical SAP semaphore operation

When a `SapRequestSemaphore` is configured, the initial network response
processing, retry delay, and retry network attempt for an eligible read SHALL
remain inside the same logical semaphore operation. The implementation SHALL
NOT release and reacquire the semaphore for the retry and SHALL NOT re-enter
the public adapter request wrapper recursively.

#### Scenario: Competing operation waits during retry

- **GIVEN** a semaphore limit of one and an eligible read awaiting or running
  its retry attempt
- **WHEN** another SAP-bound operation is submitted
- **THEN** the competing operation remains queued until the retrying logical
  read completes

#### Scenario: SAML behavior does not deadlock

- **GIVEN** SAML re-authentication is required for a request
- **WHEN** transient-read retry support is present
- **THEN** SAML retry remains inside the existing inner network phase and does
  not recursively acquire the semaphore

#### Scenario: SAML re-authentication does not reset retry budget

- **GIVEN** an eligible typed read has already consumed its automatic retry
- **WHEN** SAML re-authentication recursively continues the same logical
  request
- **THEN** the retry budget remains consumed and no additional automatic
  transient retry is attempted

### Requirement: Terminal HTTP error bodies are bounded

Terminal HTTP error handling SHALL NOT materialize an unbounded response body
only to produce diagnostics. Error-body consumption SHALL be capped at the
adapter's bounded diagnostic limit, while small bodies remain available for
structured ADT exception parsing.

#### Scenario: Oversized terminal error body is not fully materialized

- **GIVEN** a terminal HTTP error response declares a body larger than the
  diagnostic limit
- **WHEN** the adapter creates the terminal error
- **THEN** it does not retain the full oversized body in the error or logs

### Requirement: Safe retry diagnostics

Retry diagnostics SHALL include only bounded metadata such as status, delay,
and header-versus-fallback provenance. They SHALL NOT include secrets,
credential-bearing URLs (including userinfo and credential-like query
parameters), request bodies, or response bodies.

#### Scenario: Intermediate retry response body is not logged

- **GIVEN** an eligible read receives a retryable 429 or 503 response
- **WHEN** retry scheduling is logged
- **THEN** no response body, secret, or credential-bearing URL is included in
  the retry diagnostic

### Requirement: Truthful Retry-After operator documentation

Public and operator-facing documentation SHALL state the exact
typed-read/raw-fetch boundary, including the distinction between the
transient retry budget and independent SAML re-authentication re-dispatch.
It SHALL explicitly exclude write replay, arbitrary raw-fetch automatic
retry, circuit breakers, distributed coordination, and live SAP/BTP proof.

#### Scenario: Operator documentation is truthful

- **WHEN** MCP or comparison documentation describes SAP Retry-After support
- **THEN** it claims only the implemented bounded retry behavior for eligible
  idempotent reads and the pre-existing explicit bounded-read opt-in
