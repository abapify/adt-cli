## ADDED Requirements

### Requirement: Strict SAP concurrency configuration

MCP composition SHALL support a positive SAP-bound concurrency limit with
precedence embedded `sapMaxConcurrentRequests` >
`--sap-max-concurrent-requests` > `MCP_SAP_MAX_CONCURRENT_REQUESTS` > default
`10`. Values SHALL be strict base-10 safe integers from 1 through 1000.
Malformed, empty explicit, signed, fractional, exponent-form, non-finite,
zero, negative, unsafe, or over-ceiling values SHALL fail startup fast. Zero
SHALL NOT mean disabled.

#### Scenario: Default is enabled at ten

- **GIVEN** no explicit server option, CLI flag, or environment value
- **WHEN** supported MCP composition starts
- **THEN** the effective SAP concurrency limit is 10

#### Scenario: Embedded option wins over CLI and environment

- **GIVEN** valid but different values in the embedded server option, CLI flag,
  and environment
- **WHEN** configuration is resolved
- **THEN** the embedded `sapMaxConcurrentRequests` value is used

#### Scenario: CLI flag wins over environment

- **GIVEN** valid but different values in the CLI flag and environment
- **WHEN** standalone HTTP startup resolves configuration
- **THEN** the CLI flag value is used

#### Scenario: Invalid explicit values fail fast

- **WHEN** an effective value is empty, malformed, signed, fractional,
  exponent-form, zero, negative, non-finite, unsafe, or greater than 1000
- **THEN** server or CLI startup fails before accepting MCP requests

#### Scenario: There is no supported MCP disable path

- **WHEN** an operator attempts to configure zero in supported MCP composition
- **THEN** startup fails; only direct embedding or advanced client ownership
  outside supported MCP composition can opt out

### Requirement: One semaphore per embedded MCP server by default

`createMcpServer` SHALL create/use one SAP request semaphore per server by
default so parallel stdio or embedded tool calls through its default client
factory are bounded. The default client factory SHALL pass that same semaphore
into every created `AdtClient`. An injected shared semaphore SHALL be
supported. Supplying both an injected semaphore and numeric
`sapMaxConcurrentRequests` SHALL be rejected as ambiguous rather than silently
choosing one.

#### Scenario: Parallel default-created clients share the server bound

- **GIVEN** `createMcpServer` is configured with limit 1 and uses its default
  client factory
- **WHEN** two SAP-bound tool calls run in parallel
- **THEN** only one performs SAP network work at a time and the second queues
  FIFO rather than receiving a rate-limit error

#### Scenario: Injected semaphore and numeric option are ambiguous

- **WHEN** `createMcpServer` receives both `sapRequestSemaphore` and
  `sapMaxConcurrentRequests`
- **THEN** server construction fails fast

#### Scenario: Custom client factory is advanced ownership

- **GIVEN** a custom `clientFactory` replaces the default factory
- **WHEN** it creates clients without the shared semaphore
- **THEN** MCP documentation accurately identifies that embedding-owned
  behavior as responsible for preserving or injecting the semaphore itself

### Requirement: One shared limiter per HTTP handler across sessions

`createHttpMcpHandler` SHALL create/use exactly one SAP request semaphore per
server handler/process and share it across every MCP session and every
default-created `AdtClient` in those sessions. A per-session or per-client
limiter SHALL be treated as a correctness bug.

#### Scenario: Two HTTP sessions share one backend bound

- **GIVEN** an HTTP handler configured with limit 1 and two separate MCP
  sessions
- **WHEN** SAP-bound tool calls run concurrently through default-created
  clients in both sessions
- **THEN** only one operation performs SAP network work at a time across the
  handler and the other queues FIFO

#### Scenario: Handler startup validates configuration once

- **GIVEN** invalid effective SAP concurrency configuration
- **WHEN** `createHttpMcpHandler` is created
- **THEN** it throws before accepting MCP sessions

### Requirement: SAP-bound operation coverage

Reads, writes, connect/disconnect/session lifecycle operations,
destination/scoped operations using supported or injected clients, and raw
`client.fetch` or typed contract calls through the adapter SHALL count while
they are SAP-bound. SAP network work triggered by non-tool session close, TTL
eviction, or lifecycle cleanup SHALL count as SAP-bound.

#### Scenario: Session lifecycle network work is bounded

- **GIVEN** session cleanup performs SAP network work through a supported or
  injected client
- **WHEN** that cleanup runs, whether tool- or lifecycle-triggered
- **THEN** the network work uses the shared SAP semaphore

### Requirement: Non-SAP MCP exclusions

`tools/list`, initialize, health, non-tool methods, local validation failures,
and calls denied before client resolution SHALL NOT consume SAP concurrency
merely through MCP transport processing.

#### Scenario: Non-SAP MCP methods do not consume slots

- **WHEN** a client initializes a session, calls `tools/list`, invokes a health
  endpoint, or sends a non-tool JSON-RPC method that triggers no SAP lifecycle
  network work
- **THEN** those operations do not acquire the SAP semaphore

#### Scenario: Pre-client denial does not consume a slot

- **GIVEN** write safety, validation, or scope denies a call before client
  resolution
- **WHEN** that denial is returned
- **THEN** no SAP semaphore acquisition or network I/O occurs for that call

### Requirement: FIFO queueing without rejection

Excess SAP-bound calls SHALL queue FIFO in memory and SHALL NOT return
rate-limit errors solely because the concurrency limit is reached.

#### Scenario: Excess work queues instead of failing

- **GIVEN** all SAP concurrency slots are occupied
- **WHEN** another admitted SAP-bound MCP tool call arrives
- **THEN** it waits in memory for a slot and does not receive a rate-limit
  error solely because the limit is reached

### Requirement: Queued operations honor execution cancellation

When scoped or destination execution deadlines cancel an operation while it is
waiting for SAP concurrency, the waiter SHALL be removed and SHALL reject with
an `AbortError`-shaped cancellation before starting network work.

#### Scenario: Destination deadline cancels queued SAP work

- **GIVEN** an operation is waiting for a semaphore slot under a hard execution
  deadline
- **WHEN** the deadline aborts before the slot is granted
- **THEN** the operation is removed from the queue and no SAP network request
  starts for it

### Requirement: Scoped admission ordering is preserved

SAP queueing SHALL NOT reorder write-safety or destination/scoped admission. A
destination one-shot authorization may already have been consumed before its
handler queues for SAP concurrency; existing deployment-owned outcome hooks
remain authoritative and no refund or rate-limit denial SHALL be invented.

#### Scenario: Deadline expiry after grant consumption keeps outcome ownership

- **GIVEN** scoped admission consumed a one-shot authorization and the handler
  is waiting for a semaphore slot
- **WHEN** the hard deadline aborts before the slot is granted
- **THEN** no SAP network work starts, no refund or rate-limit denial is
  invented, and the destination outcome hooks remain authoritative

### Requirement: Stdio and direct composition boundaries

The stdio binary SHALL use `createMcpServer` and therefore SHALL receive the
same default/env-configured per-server protection for parallel calls in that
process. Direct `registerTools` composition SHALL remain an advanced escape
hatch and SHALL NOT silently acquire semaphore semantics.

#### Scenario: Stdio uses the shared server composition

- **GIVEN** the stdio binary starts without embedded overrides
- **WHEN** parallel SAP-bound tool calls execute in that process
- **THEN** they are bounded by the `createMcpServer` default or configured
  per-server semaphore

#### Scenario: Direct registration remains explicit ownership

- **GIVEN** an embedder calls `registerTools` directly rather than
  `createMcpServer` or HTTP composition
- **WHEN** tool calls execute
- **THEN** no semaphore semantics are silently introduced; the embedder owns
  any client concurrency controls

### Requirement: Operational scope and sizing truthfulness

MCP documentation SHALL accurately describe FIFO in-memory queueing scoped to
one MCP server or HTTP handler, the absence of coordination between
independent limiter instances, cancellation behavior, ownership boundaries,
default value, and SAP dialog-work-process sizing guidance.

#### Scenario: Operator reads multi-instance sizing guidance

- **WHEN** an operator reads the HTTP deployment or security documentation
- **THEN** they learn that each MCP server or HTTP handler has its own
  in-memory limit, that independent limiter instances do not coordinate and
  must be sized across the deployments sharing SAP dialog work processes, and
  that `floor(0.6 × rdisp/wp_no_dia / N_instances)` is guidance rather than a
  guarantee

#### Scenario: Non-goals are explicit

- **WHEN** an operator reads the feature documentation
- **THEN** it explicitly states that this slice does not add SAP Retry-After
  retry behavior, circuit breakers, cost weighting, a distributed/global
  limiter, or live SAP proof
