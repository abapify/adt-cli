# Serialize initial CSRF/security-session initialization

## Why

Concurrent first writes through one adapter can currently observe the same empty
CSRF cache and concurrently run the Eclipse security-session handshake. SAP
permits only limited security-session state per user, so duplicate `create`
handshakes can exhaust or contend for that state even when the outer SAP request
semaphore bounds total operations.

## What changes

- Serialize CSRF/security-session initialization inside each adapter-owned
  `SessionManager` with a FIFO, abortable initialization mutex.
- Make the cached-token check and the decision to start initialization atomic
  with respect to concurrent first writes by rechecking the cache only while
  the initialization mutex is held.
- Preserve the existing `initializeCsrf` boolean/admission compatibility
  contract: a `false` initialization result is not converted into a new write
  admission error, and a later write may retry initialization while no token is
  cached.
- Preserve FIFO fairness for initialization waiters and cancellation of queued
  waiters before they start a handshake. An already running handshake remains
  owned by the caller that started it; aborting that caller cancels that
  handshake while bounded best-effort cleanup continues without reusing the
  aborted signal.
- Add deterministic fake-fetch regression coverage for concurrent first writes,
  queued-caller cancellation, and failure retry behavior.

## Impact

- **Affected package**: `packages/adt-client`.
- **Compatibility**: additive internal synchronization. Successful initialization
  behavior is unchanged except that concurrent duplicate handshakes are coalesced
  by serialization and cache recheck. Existing boolean admission semantics are
  intentionally unchanged.
- **Non-goals**: no live SAP/BTP verification claim, no SAML retry error-cause
  changes (`adt-05nv`), and no redesign of unrelated 403/session-clearing error
  semantics.
