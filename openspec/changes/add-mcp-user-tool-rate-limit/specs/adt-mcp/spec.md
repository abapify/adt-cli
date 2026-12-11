## ADDED Requirements

### Requirement: Optional per-principal fixed-window MCP tool-call quota configuration

The HTTP MCP server SHALL support an optional per-principal fixed-window (60
second) tool-call quota, default `0` (disabled). Precedence SHALL be embedded
`mcpUserRateLimitPerMinute` (including explicit `0`) >
`--user-rate-limit-per-minute` > `MCP_USER_RATE_LIMIT_PER_MINUTE` > default.
Values SHALL be strict base-10 safe integers from 0 through 1000000; invalid
values SHALL fail startup fast. Every admitted tool-call dispatch costs one;
cost weighting is out of scope.

#### Scenario: Default is disabled

- **GIVEN** no explicit server option, CLI flag, or environment value
- **WHEN** the HTTP handler starts
- **THEN** the per-user tool-call quota is disabled and performs no per-key
  bookkeeping

#### Scenario: Explicit embedded zero wins over environment

- **GIVEN** `MCP_USER_RATE_LIMIT_PER_MINUTE` contains a positive valid value
- **WHEN** an embedded handler supplies `mcpUserRateLimitPerMinute: 0`
- **THEN** the quota remains disabled

#### Scenario: CLI flag wins over environment

- **GIVEN** a valid positive environment value and a different valid CLI flag
  value
- **WHEN** standalone startup resolves configuration
- **THEN** the CLI flag value is used

#### Scenario: Invalid configuration fails fast

- **WHEN** an effective value is empty, non-numeric, fractional,
  exponent-form, signed, negative, non-finite, unsafe, or greater than
  1000000
- **THEN** handler or CLI startup fails before accepting MCP requests

### Requirement: Shared bounded in-memory limiter

When enabled, one limiter instance SHALL be shared across all HTTP MCP
sessions owned by one server handler. A per-session limiter SHALL NOT be used.
The store SHALL be handler-scoped in-memory, use deterministic expiry-bounded
cleanup, and prevent same-window key churn from evicting and resetting
established active user allowances. Multi-instance global fairness is not
provided.

#### Scenario: Two sessions for one principal share allowance

- **GIVEN** the quota is enabled and two HTTP MCP sessions initialize with the
  same authenticated principal
- **WHEN** tool calls arrive on both sessions in one window
- **THEN** they consume one shared principal allowance

#### Scenario: Key churn does not reset an active user

- **GIVEN** an active principal bucket within one fixed window
- **WHEN** more distinct keys than regular store capacity arrive in the same
  window
- **THEN** expired entries are purged first, excess new keys share the bounded
  overflow bucket, and the active principal's established allowance is not
  evicted or reset

#### Scenario: Embedded handlers do not share quota state

- **GIVEN** two embedded HTTP handlers exist in one process with the quota
  enabled
- **WHEN** the same authenticated principal uses both handlers in one window
- **THEN** each handler consumes an independent per-handler allowance

### Requirement: Trusted session-lifetime identity keying

In Streamable HTTP mode the quota key SHALL be derived once at session
initialization from authenticated transport evidence, never from MCP input.
Bearer, `none`, and identity-less credentials SHALL share one explicit
anonymous bucket. Identity kind/value SHALL use canonical tuple encoding,
never bare concatenation, and only its SHA-256 digest SHALL be the limiter
key. The key SHALL remain stable for the session lifetime without weakening
identity-mismatch protections.

#### Scenario: Distinct accepted proxy users are independent

- **GIVEN** proxy authentication accepts `alice` and `bob` in separate MCP
  sessions
- **WHEN** both users make tool calls in one window
- **THEN** each consumes an independent per-user allowance

#### Scenario: Identity-less accepted credentials share anonymous allowance

- **GIVEN** auth mode `none` or shared bearer mode accepts two separate MCP
  sessions
- **WHEN** tool calls arrive from both sessions in one window
- **THEN** they consume one explicit shared anonymous allowance

#### Scenario: Canonical identity encoding resists collisions

- **WHEN** identity kind/value combinations differ only in tuple boundaries or
  auth-source kind
- **THEN** their canonical representations remain distinct before hashing

#### Scenario: Session key is stable across later credentials

- **GIVEN** an MCP session initialized as one authenticated principal
- **WHEN** a later accepted request on that session presents different
  credentials
- **THEN** quota accounting still uses the initialization-time key

#### Scenario: Exact authenticated identity is preserved

- **WHEN** two accepted identity strings differ only by letter case or
  leading/trailing whitespace
- **THEN** they remain distinct canonical identities and SHALL NOT be
  normalized into one shared user bucket

### Requirement: Tool-dispatch enforcement order and coverage

When enabled, quota admission SHALL run once at the top of every MCP
`tools/call` registered-tool dispatch before write-safety audit/evaluation,
scope admission, counters, grants, leases, client resolution, and SAP/network
I/O. Reads, writes, lifecycle tools, and calls later denied downstream SHALL
count once. `tools/list`, initialize, health, and non-tool methods SHALL NOT
count. Ordinary and destination/scoped HTTP modes SHALL enforce the same
quota.

#### Scenario: Quota precedes write safety in ordinary mode

- **GIVEN** an exhausted principal bucket and a call that write safety would
  deny or audit
- **WHEN** the tool call is dispatched in ordinary HTTP composition
- **THEN** the quota denial is returned before write-safety evaluation/audit
  and before client resolution or SAP I/O

#### Scenario: Quota precedes scoped admission in destination mode

- **GIVEN** an exhausted principal bucket in destination/scoped composition
- **WHEN** the tool call is dispatched
- **THEN** the quota denial is returned before trusted access resolution,
  scoped counters or grants, destination lease creation, and SAP I/O

#### Scenario: Downstream-denied calls still count

- **GIVEN** remaining quota allowance
- **WHEN** write safety or scope later denies an admitted tool call
- **THEN** that dispatch has consumed one quota unit

#### Scenario: Discovery and initialization are not counted

- **WHEN** a client initializes a session or calls `tools/list`
- **THEN** those methods do not consume the tool-call allowance

### Requirement: MCP tool-error denial semantics

Over-limit calls SHALL be MCP tool error results, not HTTP 429 or
transport/session failures. The result text SHALL be deterministic JSON with
exactly the semantic fields `error` (`rate_limited`), `retryAfterSeconds`,
`limitPerMinute`, and `message`. It SHALL NOT contain tool input, credentials,
source payload, raw identity, or key digest. A denied call SHALL NOT consume
downstream authorization or write-safety one-shot state and SHALL NOT perform
lease or SAP I/O.

#### Scenario: Over-limit call is a tool error

- **GIVEN** a principal whose fixed-window allowance is exhausted
- **WHEN** the next tool call arrives
- **THEN** the MCP response is a tool error result containing the required
  rate-limit JSON fields and the HTTP exchange is not an HTTP 429 response

#### Scenario: Denial has no downstream side effects

- **WHEN** a quota denial is returned
- **THEN** scoped authorization consumption, write-safety one-shot state,
  destination lease lookup or creation, client resolution, and SAP/network
  I/O have not run for that call

### Requirement: Stdio and direct composition exemption

Stdio MCP composition SHALL be exempt because there is no authenticated
transport identity. Direct `registerTools` composition SHALL remain an
advanced escape hatch and SHALL NOT silently acquire quota semantics unless
`createMcpServer` or HTTP composition provides the trusted identity/admission
hook.

#### Scenario: Stdio has no user quota behavior

- **GIVEN** a stdio `createMcpServer` composition without a trusted identity
  hook
- **WHEN** repeated tool calls are made
- **THEN** no per-user quota denial is introduced

#### Scenario: Direct registration does not silently acquire quota

- **GIVEN** direct `registerTools` composition outside `createMcpServer`/HTTP
  trusted identity composition
- **WHEN** repeated tool calls are made
- **THEN** no per-user quota denial is introduced
