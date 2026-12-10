## ADDED Requirements

### Requirement: Configurable per-client-IP fixed-window edge rate limit for MCP traffic

The transport SHALL enforce a configurable per-client-IP fixed-window (60
second) rate limit for `/mcp` and `/mcp/` traffic on all methods. The default
SHALL be 600 requests per minute per client key; `0` SHALL explicitly disable
the limiter. Values SHALL be non-negative safe integers no greater than 1000000. Precedence SHALL be server option (`mcpHttpRateLimitPerMinute`), CLI
flag, environment (`MCP_HTTP_RATE_LIMIT_PER_MINUTE`), then default. Invalid
values fail startup.

#### Scenario: Default rate limit

- **GIVEN** no explicit server option, CLI flag, or environment override
- **WHEN** the HTTP handler is created
- **THEN** the edge rate limit is 600 requests per minute per client key

#### Scenario: Explicit server option wins

- **GIVEN** an explicit server option and different CLI/environment values
- **WHEN** the HTTP handler is created
- **THEN** the explicit server option is enforced

#### Scenario: Zero disables the limiter

- **WHEN** the effective configured value is `0`
- **THEN** no `/mcp` request is rate-limited regardless of volume

#### Scenario: Invalid configuration fails closed

- **WHEN** an effective configured value is empty, non-numeric, fractional,
  exponent-form, signed, negative, non-finite, unsafe, or greater than 1000000
- **THEN** handler or CLI startup fails before accepting MCP requests

### Requirement: Rate-limit enforcement occurs before authentication and after control-plane paths

The limiter SHALL be evaluated for `/mcp` and `/mcp/` traffic before
authentication so bearer, OAuth, and proxy-credential probing is bounded.
CORS preflight short-circuiting, Host-header validation/rejection, `/healthz`
responses, and non-MCP not-found paths SHALL NOT consume the client MCP
bucket, and pipeline ordering of CORS, Host validation, health, and auth
SHALL otherwise be unchanged.

#### Scenario: Cap plus one receives 429 before auth

- **GIVEN** a client key that has consumed its configured window allowance
- **WHEN** the next `/mcp` request arrives with invalid or missing credentials
- **THEN** the server responds with HTTP 429 before any credential validation

#### Scenario: Requests at the cap pass through

- **GIVEN** a client key below or exactly at the configured window allowance
- **WHEN** an `/mcp` request arrives
- **THEN** normal pipeline handling (authentication and routing) applies

#### Scenario: Control-plane paths are not counted

- **WHEN** a client issues CORS preflights, Host-rejected requests, `/healthz`
  probes, or non-MCP not-found requests
- **THEN** none of them consume the client MCP bucket allowance

### Requirement: Deterministic 429 response with connection-close semantics

Over-limit responses SHALL be deterministic JSON HTTP 429 with no payload
echo, `Retry-After`, `RateLimit-Limit`, `RateLimit-Remaining`,
`RateLimit-Reset`, and the baseline security headers. Because the request body
may not have been consumed, the 429 SHALL use the same early-admission
connection-close semantics as 413/415 rejections. In-cap `/mcp` responses
SHALL also carry the `RateLimit-*` post-decrement window state and keep normal
keep-alive and SSE semantics.

#### Scenario: Over-limit POST carries required headers and closes

- **WHEN** an over-limit `POST /mcp` request is rejected
- **THEN** the response is deterministic JSON with status 429, carries
  `Retry-After`, `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`,
  the baseline security headers, and `Connection: close`, and the server
  closes the socket after the response even if the upload never terminates

#### Scenario: In-cap response reflects window state

- **WHEN** an in-cap `/mcp` request is processed
- **THEN** the response carries `RateLimit-Limit`, `RateLimit-Remaining`, and
  `RateLimit-Reset` consistent with the fixed window, and keep-alive/SSE
  behavior is unchanged

### Requirement: Fixed window reset semantics

Each client key's allowance SHALL reset when the 60 second fixed window rolls
over. `RateLimit-Reset` and `Retry-After` SHALL be derived from the same
window-end calculation. The production window clock SHALL be monotonic, and
backwards movement of an underlying wall clock SHALL NOT lower the active
window boundary or reset an exhausted allowance early. Tests SHALL verify
reset and backwards-clock semantics with an injectable clock rather than
wall-clock sleeps.

#### Scenario: Window rollover restores allowance

- **GIVEN** a client key that exhausted window N
- **WHEN** the clock passes the end of window N
- **THEN** the next request is counted against window N+1 with a full
  allowance

#### Scenario: Backwards clock movement does not reset allowance

- **GIVEN** a client key that exhausted window N
- **WHEN** the underlying wall clock steps backward across the start of
  window N before window N has elapsed
- **THEN** the active window boundary does not move backward and the client
  remains limited until the fixed window elapses

### Requirement: Bypass-resistant client key normalization

Client keys SHALL resist naive address rotation. IPv4 addresses SHALL key as
their canonical dotted-quad form, and IPv4-mapped IPv6 addresses SHALL share
that IPv4 key. Other IPv6 addresses SHALL key by their /56 prefix. Missing or
unparseable remote addresses SHALL share one `unknown` bucket.

#### Scenario: IPv6 rotation inside one /56 shares a bucket

- **GIVEN** requests from two IPv6 addresses inside the same /56 prefix
- **WHEN** their combined count exceeds the cap
- **THEN** the over-cap request is rejected with HTTP 429

#### Scenario: Distinct /56 prefixes are independent

- **WHEN** requests arrive from IPv6 addresses in different /56 prefixes
- **THEN** each prefix consumes only its own bucket

#### Scenario: IPv4-mapped IPv6 shares the IPv4 bucket

- **WHEN** requests arrive alternately from an IPv4 address and its
  IPv4-mapped IPv6 form
- **THEN** they consume one shared bucket

### Requirement: Bounded per-process store

The rate-limit store SHALL be in-memory with deterministic expiry-based
cleanup bounding memory under key churn, and SHALL be per-process. The store
SHALL reserve a bounded aggregate overflow bucket so same-window key churn
cannot evict and reset established active client buckets. Multi-instance
deployments require edge/proxy coordination for a global limit, which this
slice does not provide.

#### Scenario: Key churn is capacity-bounded without victim reset

- **WHEN** requests arrive from more distinct keys than the store capacity
  within one window
- **THEN** expired windows are purged first, memory stays bounded instead of
  growing without limit, additional new keys share the overflow bucket, and
  established active client buckets are not evicted or reset

### Requirement: Explicit trusted-proxy opt-in with safe fallback

By default the limiter SHALL use only the socket remote address and SHALL
NOT trust `X-Forwarded-For` implicitly. The explicit opt-in (`trustProxy`,
`--trust-proxy`, or `MCP_TRUST_PROXY`) keys on the leftmost forwarding entry;
malformed input SHALL fail closed to the socket address. The mode is valid
only behind a proxy that strips client-supplied forwarding headers and is
independent of `trustForwardedAuth`.

#### Scenario: Default ignores forwarded headers

- **GIVEN** the trusted-proxy opt-in is not enabled
- **WHEN** a request carries an `X-Forwarded-For` header
- **THEN** the limiter keys on the socket remote address only

#### Scenario: Opt-in uses the leftmost valid forwarded entry

- **GIVEN** the trusted-proxy opt-in is enabled and the deployment proxy
  strips client-supplied forwarding headers
- **WHEN** a request carries a well-formed `X-Forwarded-For` list
- **THEN** the limiter keys on the leftmost entry

#### Scenario: Malformed forwarding input falls back safely

- **GIVEN** the trusted-proxy opt-in is enabled
- **WHEN** the leftmost `X-Forwarded-For` entry is missing or unparseable
- **THEN** the limiter keys on the socket remote address instead

### Requirement: Trusted-proxy configuration precedence

Embedded handlers SHALL honor truthy `MCP_TRUST_PROXY` only when no explicit
`trustProxy` option exists. An explicit `trustProxy` boolean, including
`false`, SHALL win over the environment.

#### Scenario: Embedded environment opt-in unless explicitly overridden

- **GIVEN** `MCP_TRUST_PROXY` is truthy and an embedded handler has no
  explicit `trustProxy` option
- **WHEN** a request carries a well-formed `X-Forwarded-For` list
- **THEN** the limiter keys on the leftmost entry

#### Scenario: Explicit embedded false wins over environment

- **GIVEN** `MCP_TRUST_PROXY` is truthy and an embedded handler has explicit
  `trustProxy: false`
- **WHEN** a request carries a well-formed `X-Forwarded-For` list
- **THEN** the limiter keys on the socket remote address only
