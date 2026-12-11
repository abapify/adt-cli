# Add safe SAP Retry-After handling for transient ADT reads

## Why

SAP gateways and ADT endpoints can answer transiently with `429` or `503` and
an RFC 7231 `Retry-After` hint. The client already has an opt-in bounded retry
loop for `readTextBounded`, but it honors only numeric `Retry-After` on `429`;
typed contract reads do not use that machinery. ARC-1 Layer-3 evidence shows a
narrower safer model: parse both delta-seconds and HTTP-date forms, clamp the
delay, record header-vs-fallback provenance, and permit only a single guarded
retry for proven-idempotent work.

This change closes that gap without weakening SAP write safety. It must never
become write replay, arbitrary raw-fetch retry, a circuit breaker, distributed
coordination, or evidence of live SAP/BTP behavior.

## What changes

- Add a small dependency-free `Retry-After` parser in `@abapify/adt-client`.
  It accepts RFC 7231 delta-seconds and HTTP-date values, validates calendar
  and time fields explicitly, applies the RFC 850 two-digit-year future-window
  rule, treats missing, malformed, negative, or past values as fallback,
  clamps delays to the existing bounded 5 second adapter cap, and returns
  header-vs-fallback provenance. Tests inject the clock rather than relying on
  wall-clock time or host timezone.
- Unify `readTextBounded` retry delay selection on that parser. Explicitly
  opted-in bounded reads honor `Retry-After` on both `429` and `503` while
  retaining their existing broader retryable status/network policy, oversized
  body behavior, cancellation behavior, and one-logical-semaphore-operation
  semantics.
- Pass speci REST descriptor metadata through to `HttpRequestOptions` without
  changing descriptor typing. This is transport metadata only; it is not the
  legacy redundant response-schema metadata forbidden by adt-client contract
  guidance.
- At the `createAdtClient` composition boundary, mark speci typed-contract
  `GET`/`HEAD` requests with `metadata.retryTransient: true` by default while
  preserving endpoint-supplied metadata and allowing an explicit endpoint
  `false` override. Raw `client.fetch` uses the unwrapped adapter and does not
  receive this mark merely because its method is GET.
- In the adapter, allow at most one automatic transient retry only for
  `GET`/`HEAD` requests carrying explicit `metadata.retryTransient: true`,
  only for HTTP `429` or `503`, and only when the request is not a
  security-session/CSRF handshake, does not carry an `_action` query, is not a
  known mutation-shaped gCTS GET (`pullByCommit`, `push`, or branch `switch`),
  and has no body. POST/PUT/PATCH/DELETE and other methods never use this
  path, even if metadata is present. Raw fetch may use the same path only when
  the caller explicitly passes the documented `retryTransient` opt-in for a
  proven idempotent read.
- Keep the automatic retry delay and second network attempt inside the same
  logical SAP semaphore operation. Do not re-enter the public adapter wrapper
  or recursively initialize SAML/security-session state.
- Log only bounded diagnostics such as status, delay, and header/fallback
  provenance. Never log secrets, credential-bearing URLs (including userinfo
  or credential-like query parameters), or response bodies for the
  intermediate retry decision. Bound terminal HTTP error-body consumption with
  the existing diagnostic cap rather than materializing arbitrarily large
  error responses.
- Update truthful operator-facing Layer-3 documentation: the exact behavior is
  a bounded single retry for eligible typed/idempotent reads plus the existing
  explicit bounded-read opt-in. Comparison documentation must not claim write
  replay, broad retry, circuit breakers, distributed coordination, or live SAP
  proof.

## Impact

- **Affected packages**: `packages/adt-client`, `packages/speci`; operator
  documentation in `packages/adt-mcp` and the website comparison/security
  pages where they currently state that SAP Retry-After behavior is absent.
- **Compatibility**: additive pre-1.0 behavior. Explicit `readTextBounded`
  callers keep their current opt-in attempt policy. Typed contract GET/HEAD
  reads gain at most one conservative automatic retry; raw fetch remains
  single-attempt unless explicitly opted in.
- **Security boundaries**: no retry of writes, locks/unlocks, activation,
  CSRF/security-session handshakes, SAML retry flows themselves, action-style
  GET requests, known mutation-shaped gCTS GETs, or arbitrary raw GETs by
  default. No secrets, credential-bearing URLs, or response bodies in retry
  diagnostics; terminal error bodies are bounded diagnostic input only.
- **Evidence boundary**: parser unit tests, fake-fetch/deferred adapter tests,
  in-memory/static speci regression tests, and semaphore ordering tests only.
  No live SAP/BTP validation is claimed.
- **Rollback**: remove the composition-root metadata marking and adapter retry
  branch; explicit bounded reads can otherwise retain their pre-existing
  single-attempt default.
