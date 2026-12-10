## ADDED Requirements

### Requirement: FIFO abortable SAP request semaphore

The client SHALL provide a dependency-free asynchronous FIFO semaphore suitable
for sharing across multiple ADT clients. The constructor SHALL validate that
the maximum is at least 1. The semaphore SHALL expose inflight and waiting
counts for tests and operators, `acquire(signal?)`, `release()`, and
`run(fn, signal?)`. `run` SHALL release an acquired slot exactly once even when
the guarded function throws.

#### Scenario: Excess callers wait in FIFO order

- **GIVEN** a semaphore whose maximum is 1 and one operation is inflight
- **WHEN** two additional callers acquire slots
- **THEN** they wait in FIFO order and are granted in the order they queued

#### Scenario: Guarded work releases on failure

- **GIVEN** a semaphore slot has been acquired through `run`
- **WHEN** the guarded function rejects or throws
- **THEN** the slot is released exactly once and the next waiter can proceed

#### Scenario: State is inspectable

- **WHEN** operations are active or queued
- **THEN** `inflight` and `waiting` expose the respective counts without
  mutating semaphore state

### Requirement: Queued semaphore waits are abortable

When `acquire` or `run` receives an abort signal, a caller whose execution or
destination deadline aborts while still queued SHALL be removed from the FIFO
queue and SHALL reject with an `AbortError`-shaped error. The guarded function
SHALL NOT run for a wait aborted before grant.

#### Scenario: Queued waiter aborts before grant

- **GIVEN** all semaphore slots are occupied and a waiter is queued with an
  abort signal
- **WHEN** that signal aborts before a slot is granted
- **THEN** the waiter is removed, its acquisition rejects with `AbortError`
  shape, and no guarded work or network operation starts for it

#### Scenario: FIFO order survives cancellation

- **GIVEN** several waiters are queued and one waiter aborts
- **WHEN** slots are released
- **THEN** remaining non-aborted waiters are granted in their original FIFO
  order

### Requirement: Optional shared adapter semaphore configuration

`AdtAdapterConfig` SHALL accept optional `sapRequestSemaphore`. When absent,
existing direct SDK behavior SHALL remain unchanged. When present,
`adapter.request` and `adapter.readTextBounded` SHALL bound SAP-bound logical
operations with that shared semaphore. The adapter SHALL remain transport-level
and SHALL NOT depend on MCP or CLI runtime code.

#### Scenario: No configured semaphore preserves direct behavior

- **GIVEN** an adapter created without `sapRequestSemaphore`
- **WHEN** concurrent operations are invoked
- **THEN** no semaphore queueing behavior is introduced by the adapter

#### Scenario: Concurrent adapter operations share the configured bound

- **GIVEN** two adapters or clients are configured with one semaphore whose
  maximum is 1
- **WHEN** SAP-bound operations are invoked concurrently
- **THEN** at most one logical operation performs SAP network work at a time
  and excess operations queue rather than fail

#### Scenario: Direct write ordering is preserved without a semaphore

- **GIVEN** an adapter without `sapRequestSemaphore` and a write whose body
  requires schema serialization
- **WHEN** the write needs CSRF/security-session initialization
- **THEN** the security-session handshake completes before local body
  serialization, matching the historical direct-adapter ordering

### Requirement: Logical operation boundary prevents reentrant deadlock

A logical adapter operation SHALL keep its SAP network lifecycle inside one
semaphore-bounded unit across handshakes, bounded handshake failure cleanup,
retries, response body/error consumption, and authentication retry network
work. Internal retry or session handshake paths SHALL NOT recursively acquire
the same semaphore.

#### Scenario: Write handshake is bounded with its write

- **GIVEN** a semaphore whose maximum is 1 and a write operation requiring
  CSRF/security-session initialization
- **WHEN** another SAP-bound operation is invoked concurrently
- **THEN** the second operation does not begin network work until the first
  operation's handshake, write request, and response body consumption have
  completed

#### Scenario: Failed handshake cleanup is bounded with its write

- **GIVEN** a write operation creates a security session but fails to acquire
  its initial CSRF token
- **WHEN** bounded cleanup fetches a cleanup token and deletes that security
  session
- **THEN** that cleanup completes inside the same logical semaphore operation
  before the write network request or a queued successor can begin

#### Scenario: SAML retry cannot deadlock

- **GIVEN** a semaphore whose maximum is 1 and a SAML response requiring
  re-authentication retry
- **WHEN** the adapter retries the operation after refreshing the session
  cookie
- **THEN** the retry proceeds within the already-held logical operation slot
  and completes without waiting for that same slot

#### Scenario: Bounded-read retries stay inside one operation

- **GIVEN** a bounded read configured by its caller for multiple attempts
- **WHEN** a retryable attempt requires backoff before another attempt
- **THEN** the backoff and subsequent attempt remain within the same semaphore
  logical operation

### Requirement: Local processing stays outside the SAP network slot

When a semaphore is configured, initial body serialization SHALL complete
before queueing so local schema failures do not consume a slot. Local XML/JSON
parsing and response plugins SHALL run after the network slot is released.

#### Scenario: Local body failure does not consume a slot

- **GIVEN** an adapter with a configured semaphore and a write whose body
  schema serialization fails locally
- **WHEN** the write is invoked
- **THEN** the failure is returned before semaphore acquisition, CSRF network
  work, or request dispatch starts

#### Scenario: Response plugins run after slot release

- **GIVEN** a semaphore whose maximum is 1 and a response plugin that performs
  slow local work or uses the same adapter
- **WHEN** response body consumption finishes
- **THEN** the SAP network slot is released before XML/JSON parsing or plugin
  execution, so plugin work cannot needlessly block or recursively deadlock
  that slot

### Requirement: Cancellation reaches queued adapter operations

Adapter semaphore waits SHALL use the active ADT cancellation signal when one
is present. If that signal aborts while an operation is queued, the operation
SHALL reject before starting new network work. This requirement SHALL NOT
change write-safety, destination/scoped admission, lock, session, lease, or
client-resolution semantics.

#### Scenario: Deadline aborts a queued adapter operation

- **GIVEN** one adapter operation is inflight and a second operation is queued
  inside `runWithAdtAbortSignal`
- **WHEN** the second operation's execution signal aborts before a slot is
  granted
- **THEN** the second operation rejects with cancellation and no fetch request
  is dispatched for it

#### Scenario: Non-aborted operation remains independent

- **GIVEN** two operations wait behind an inflight operation with independent
  execution signals
- **WHEN** only the first waiting operation's signal aborts
- **THEN** the second waiting operation remains queued and may proceed later
