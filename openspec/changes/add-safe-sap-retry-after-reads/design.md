# Design: safe SAP Retry-After handling for transient reads

## Evidence and constraints checked against the implementation

The design was checked against the current checkout rather than copied from
ARC-1 blindly:

- `packages/adt-client/src/adapter.ts` already owns a bounded,
  cancellation-aware `readTextBounded` loop. That loop runs inside the same
  `SapOperationRunner` invocation as its backoff and retry attempts, so new
  retry behavior must be inserted inside the network phase rather than by
  re-entering the public adapter method.
- `readTextBounded` currently retries the broader explicit-read status set
  `408/429/500/502/503/504` and selected transient network codes only when
  `retry.maxAttempts > 1`. This change does not narrow that established
  explicit opt-in contract; it only improves `Retry-After` delay extraction
  and extends header honoring to `503`.
- Normal typed `adapter.request` calls bypass that loop. They therefore need
  a separate, narrower automatic policy rather than reuse of the full
  bounded-read policy.
- `client.fetch` intentionally shares the raw `adapter.request` path. Method
  alone cannot be the retry signal, because raw GETs are arbitrary endpoint
  access rather than proven contract reads.
- Speci descriptors already support `metadata`, but `createClient` drops it
  before invoking the adapter. The minimal speci change is pass-through only:
  add optional metadata to `HttpRequestOptions` and copy descriptor metadata
  into it. No response typing or schema inference changes.
- ARC-1 evidence in `docs/adr/0004-layered-rate-limiting.md` honors
  `Retry-After` on `429` and `503`, uses a pure parser with header/fallback
  provenance, and uses a single retry guard. ARC-1 clamps to 60 seconds. This
  checkout already documents and tests a stricter 5 second adapter cap, so the
  implementation keeps 5 seconds rather than loosening the local bound purely
  for numerical parity. The parity adopted here is the safety shape (429+503,
  provenance, bounded single retry), not ARC's larger ceiling.

## Parser

`parseRetryAfter` is a pure exported helper in adt-client. Inputs are the raw
header, a fallback delay, an optional injectable clock, and an optional maximum
(5 seconds by default in the adapter). It recognizes:

- delta-seconds: digits only after trimming; negative or signed forms are not
  accepted as header values;
- HTTP-date: only the three RFC 7231 date grammars (IMF-fixdate, RFC 850,
  and asctime), interpreted relative to the injected clock. The implementation
  parses the captured fields explicitly instead of delegating to host-dependent
  `Date.parse`: calendar overflow and invalid time-of-day are rejected, all
  three grammars are interpreted as UTC, and RFC 850 two-digit years use the
  exact 50-year future-window pivot required by RFC 7231. ISO-like or
  otherwise malformed date strings therefore cannot become server guidance.

Missing, empty, malformed, negative, non-finite, and past/zero-date values use
the fallback and report `source: 'fallback'`. Valid zero delta-seconds remains
a header value because RFC 7231 permits immediate retry and the retry count is
bounded. Positive header values and fallback values are clamped into
`[0, 5000]` milliseconds in adapter use. The helper has no dependency and does
not perform sleeping itself.

## Explicit bounded reads

`readTextBounded` keeps its existing opt-in `maxAttempts` contract and broad
retryable status/network classification. For HTTP `429` and `503`, delay
selection is unified through `parseRetryAfter`; malformed or absent values
fall back to the existing exponential backoff. Other retryable statuses keep
the existing exponential backoff. The parser does not alter oversized-body
classification, error-body truncation, cookie/session header rebuilding,
abortable sleeps, or the rule that cancellation always wins.

## Typed-read boundary

The automatic typed-read policy is deliberately narrower than explicit
bounded-read retry. The current contract inventory was audited rather than
assuming every GET is safe: gCTS exposes mutation operations through
non-standard GET URLs (`pullByCommit`, `push`, and branch `switch`). Those
operations carry explicit `retryTransient: false` contract metadata and are
also hard-excluded in the adapter so even malicious or mistaken metadata
cannot replay them. The hard exclusion canonicalizes percent-encoded action
segments, but it compares only action segments after the repository id: a
repository literally named `push` remains a plain repository-detail read and
is not mistaken for the `/push` mutation operation.

1. `createAdtClient` wraps only the adapter instance passed into
   `createAdtContractClient`. That wrapper marks speci-originated `GET` and
   `HEAD` operations as `metadata.retryTransient: true` by default. Descriptor
   metadata is preserved afterward, so an endpoint can explicitly set
   `retryTransient: false` when a particular read is not safe to repeat.
2. This composition-root design was chosen instead of editing every hand
   written and generated contract. It avoids massive generated-code churn and
   still avoids duck-typing on `bodySchema` or `responses`: the mark exists
   only because the call provably came through the typed contract client.
   Raw `client.fetch` receives the original unwrapped adapter and therefore
   receives no implicit mark.
3. The adapter independently enforces the safety invariant. It honors the mark
   only for bodyless GET/HEAD requests and refuses it for the ADT sessions
   endpoint, any request with CSRF/security-session headers, any request with
   an `_action` query key, and the audited mutation-shaped gCTS GET URLs.
   Non-GET/HEAD methods never use the automatic path even if metadata is
   maliciously or mistakenly supplied.
4. `client.fetch` gains no automatic behavior. A caller who can prove an
   arbitrary GET/HEAD endpoint is idempotent may explicitly pass the documented
   `retryTransient` fetch option, which maps to the same metadata mark. The
   same adapter-side exclusions still apply.

The automatic path retries at most once, only after HTTP `429` or `503`. It
does not retry `408`, `500`, `502`, `504`, or network errors automatically;
those remain available only in the explicit `readTextBounded` opt-in policy.
This is intentionally more conservative than the existing bounded-read API.

## Network and semaphore shape

Automatic retry lives inside `executeRequestNetwork`, after the initial
response is known and before terminal error-body diagnostics are produced.
The intermediate response body is cancelled/discarded best-effort; it is not
logged. The retry delay uses abortable sleep with the active execution signal.
The second dispatch rebuilds session headers and re-runs before-request hooks
for that network attempt, then continues through normal response handling.

The retry loop is inside the `runRequestNetwork` operation passed to the
`SapRequestSemaphore`. Therefore the initial response processing, retry delay,
and second network attempt hold one logical slot. The implementation does not
release and reacquire the semaphore and does not call the public
`adapter.request` wrapper recursively. SAML re-authentication keeps its
existing inner-network-phase recursion and cannot deadlock the semaphore. The
transient retry budget is explicit logical-request state passed through that
recursion, so SAML re-authentication cannot reset the single-retry contract;
automatic transient retry remains independent of SAML retry and is not a
write/session handshake retry.

A small optional adapter configuration for fallback delay and sleep injection
is used for deterministic tests and advanced embeddings. It cannot increase
the retry count: the automatic policy remains fixed at one retry.

## Diagnostics

Retry scheduling may log status, clamped delay, and `header`/`fallback`
provenance. It must not log authorization/cookie values, credential-bearing
URLs, request bodies, or response bodies. Diagnostic URLs redact userinfo and
credential-like query parameters while before-request hooks and response
plugins continue to receive the exact materialized URL. Terminal HTTP error
handling uses the same bounded error-body reader as the explicit bounded-read
path, so a large terminal error response is not fully materialized merely for
diagnostics.

## Non-goals

- No replay of POST/PUT/PATCH/DELETE, activation, lock/unlock, writes, CSRF or
  security-session handshakes, SAML retry flows, action-style GET requests, or
  mutation-shaped gCTS pull/push/branch-switch GETs.
- No automatic retry for arbitrary `client.fetch` merely because it uses GET.
- No circuit breaker, jittered distributed retry policy, cross-process
  coordination, multi-instance fairness, or changes to MCP Layer-1/Layer-2
  quota behavior.
- No live SAP/BTP validation claim.
