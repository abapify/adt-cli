# Design: Serialize initial CSRF/security-session initialization

## Context

`SessionManager.initializeCsrf` performs the Eclipse security-session
handshake: create security session, fetch the session-bound CSRF token, and
delete the security session. `Adapter.initializeCsrfForWrite` currently checks
`needsCsrf && !sessionManager.hasCsrfToken()` before awaiting initialization.
Two first writes on one adapter can both observe an empty cache before either
handshake stores a token, so both can send `x-sap-security-session: create`.

Layer-3 SAP concurrency bounds the number of logical SAP operations, but it is
a total-operation bound. With a limit greater than one (or with no configured
semaphore in direct SDK use), it does not serialize initialization for one
adapter/session manager.

## Decision

Use the existing dependency-free `SapRequestSemaphore` primitive as a
per-`SessionManager` initialization mutex with maximum concurrency `1`.
Because each adapter owns one `SessionManager`, this is also a per-adapter
mutex. The mutex is internal to session initialization and never acquires the
outer SAP request semaphore, so it cannot recursively wait on the semaphore
slot already held by the logical write operation.

Add a cache-aware initialization entry point used by the adapter. It acquires
the initialization mutex first and only then checks `hasCsrfToken()`:

- if a token is already cached, no handshake starts;
- if no token is cached, exactly the lock holder performs the existing
  create/fetch/delete handshake;
- when the lock holder finishes, the next waiter rechecks the cache under the
  same mutex before deciding.

The existing explicit `initializeCsrf` API remains available and is serialized
through the same mutex, but it keeps its explicit reinitialization semantics.
The adapter uses the cache-aware entry point so the check-and-initialize
decision is atomic with respect to concurrent first writes.

## Cancellation contract

The initialization mutex reuses `SapRequestSemaphore` FIFO cancellation:

- a caller aborted while queued is removed and never starts a handshake;
- FIFO order is preserved for remaining non-aborted waiters;
- the caller that already owns the mutex keeps ownership of its running
  handshake, and that caller's abort signal is still passed to handshake fetch
  work, so its cancellation behavior remains explicit and caller-scoped;
- security-session failure cleanup remains best-effort and bounded. Cleanup
  does not reuse an already aborted caller signal. It is always awaited inside
  the initialization mutex before the mutex is released, independent of whether
  an outer SAP semaphore exists, so a queued write cannot create the next
  security session while local cleanup is still pending;
- cleanup uses one fresh abort signal shared by the cleanup CSRF GET and DELETE
  with a five-second overall timeout. This chooses prompt failure recovery over
  the historical two independent five-second network waits. If the network
  cannot finish within that bound, the local attempts are aborted rather than
  blocking every later write indefinitely; server-side expiry remains the
  fallback for a session SAP did not delete in time;
- one caller's abort does not cancel or poison another waiter's independent
  initialization attempt;
- if the running handshake already acquired its session-bound token before the
  abort became visible, that token may remain cached because the SAP protocol
  keeps it valid after security-session deletion; the abort still rejects the
  owning caller rather than rolling back valid shared session state.

## Compatibility and failure contract

`initializeCsrf` historically returns `boolean`; the adapter awaits it but does
not use `false` as a hard write-admission gate. This change intentionally
preserves that compatibility behavior rather than broadening the slice into
unrelated error semantics. A failed initialization therefore does not introduce
a new local admission error for the current write. Because no token is cached
after failure, a later write may retry initialization. This preserves existing
boolean/admission semantics while the security invariant remains that no write
uses a non-session-bound cached token fabricated by the client; SAP remains the
final authority for rejecting an unauthenticated or CSRF-invalid write.

## Alternatives considered

A shared in-flight promise could coalesce waiters behind one handshake, but it
would require additional ownership rules for caller cancellation: one waiter
aborting must not abort work still needed by others, while the initiating
caller's cancellation semantics must remain explicit. The FIFO mutex is smaller,
uses the existing tested primitive, preserves caller-scoped cancellation, and
avoids cross-caller promise cancellation coupling.

Strict fairness is required and is inherited from `SapRequestSemaphore`: queued
waiters are granted in FIFO order and aborted queued waiters are removed without
reordering the survivors.

## Verification plan

Use deterministic fake-fetch/in-memory tests only. Prove that two parallel
first writes produce exactly one `x-sap-security-session: create`, that a
waiting write performs no duplicate create after the first initialization
succeeds, that a queued caller aborted before grant performs no handshake or
write, that direct SDK use also waits for bounded failure cleanup before the
next create, and that a later write retries initialization after a failed
attempt. Then run the package tests, test typecheck, typecheck, lint, build,
strict OpenSpec validation, and formatting.
