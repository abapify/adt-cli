## ADDED Requirements

### Requirement: Serialized first-write CSRF initialization

The client SHALL serialize CSRF/security-session initialization for each
adapter-owned session manager so concurrent first writes cannot create multiple
security sessions for the same adapter session state. The cached-token check
and the decision to start initialization SHALL be atomic with respect to
concurrent first writes.

#### Scenario: Two parallel first writes create one security session

- **GIVEN** one adapter has no cached CSRF token
- **WHEN** two write operations start in parallel and both require initialization
- **THEN** exactly one request carries `x-sap-security-session: create`

#### Scenario: Waiting write rechecks the cache before deciding

- **GIVEN** a second write waits while the first write initializes the CSRF token
- **WHEN** the first initialization succeeds and caches the token
- **THEN** the second write proceeds without sending another
  `x-sap-security-session: create` request

### Requirement: FIFO and cancellation-safe initialization waiting

Initialization waiters SHALL be granted in FIFO order. A caller whose execution
signal aborts while it is still queued SHALL be removed before grant and SHALL
NOT perform a security-session handshake or its write network request. An
already running handshake SHALL remain caller-scoped, and cancellation of that
caller SHALL NOT cancel an independent waiter's later initialization attempt.
Best-effort security-session cleanup SHALL NOT reuse an already aborted caller
signal.

#### Scenario: Aborted queued caller performs no handshake

- **GIVEN** one write is running initialization and a second write is waiting
  for initialization with an execution abort signal
- **WHEN** the second write's signal aborts before initialization is granted
- **THEN** the second write rejects as cancelled and sends neither a duplicate
  security-session create request nor its write request

#### Scenario: FIFO order survives queued cancellation

- **GIVEN** multiple writes are waiting for initialization
- **WHEN** one waiting write aborts before grant
- **THEN** the remaining non-aborted waiting writes are granted in their original
  FIFO order

### Requirement: Bounded cleanup before initialization release

Best-effort cleanup for a failed or aborted security-session initialization
SHALL be awaited before the per-session initialization mutex is released in
every configuration. Cleanup SHALL use fresh bounded cancellation independent
of the caller signal and SHALL NOT block later writes indefinitely.

#### Scenario: Direct write waits for failed-session cleanup

- **GIVEN** one direct SDK write creates a security session and then aborts or
  fails before acquiring the session-bound CSRF token
- **WHEN** cleanup for that failed security session is still pending and a
  second write is queued for initialization
- **THEN** the second write does not send `x-sap-security-session: create`
  until the bounded cleanup attempt has settled locally

#### Scenario: Cleanup cancellation is independent of the caller

- **GIVEN** the caller that owned a failed or aborted handshake has an aborted
  execution signal
- **WHEN** security-session cleanup starts
- **THEN** cleanup uses a fresh cleanup-specific abort signal and does not fail
  immediately because of the caller's aborted signal

### Requirement: Initialization failure retry compatibility

The client SHALL preserve the existing boolean/admission compatibility contract
for CSRF initialization: `initializeCsrf` returns `false` for a non-aborting
initialization failure, and the adapter SHALL NOT introduce a new hard write
admission error solely because initialization returned `false`. When no token
was cached by that failure, a later write MAY retry initialization.

#### Scenario: Later write retries after initialization failure

- **GIVEN** a first write's security-session initialization fails without caching
  a CSRF token
- **WHEN** a later write starts on the same adapter
- **THEN** the later write may attempt security-session initialization again

#### Scenario: Boolean admission behavior remains compatible

- **GIVEN** security-session initialization returns `false` without an abort
- **WHEN** the current write continues through the adapter
- **THEN** the adapter does not synthesize a new local admission error solely
  from that boolean result

### Requirement: Initialization mutex does not deadlock SAP operation bounding

The initialization mutex SHALL remain internal to session initialization and
SHALL NOT recursively acquire the outer SAP request semaphore. The complete
handshake SHALL remain inside the same logical SAP semaphore-bounded write
operation when that outer semaphore is configured.

#### Scenario: Mutex inside logical SAP operation does not self-deadlock

- **GIVEN** an outer SAP request semaphore with maximum concurrency 1
- **WHEN** a write performs security-session initialization inside its logical
  operation
- **THEN** the initialization mutex does not wait for the already-held outer SAP
  request semaphore slot and the write can complete
