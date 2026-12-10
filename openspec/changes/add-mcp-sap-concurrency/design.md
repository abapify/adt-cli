# Design: SAP-bound MCP concurrency control

## Low-level semaphore

`@abapify/adt-client` owns a small dependency-free FIFO semaphore. It is a
transport primitive, not MCP policy: it knows only a positive maximum,
inflight slots, a FIFO waiter queue, and optional `AbortSignal` cancellation.
The public surface exposes `inflight`, `waiting`, `acquire(signal?)`,
`release()`, and `run(fn, signal?)`. `run` uses `try/finally` so the acquired
slot is released exactly once even when the guarded function throws.

A waiter whose signal aborts while queued is removed before it can be granted
and rejects with an `AbortError`-shaped error. Aborting after a grant follows
normal operation cancellation semantics and cannot retroactively reorder FIFO
grants. There is no timer, fairness weighting, distributed state, or SAP-specific
logic in the primitive.

## Adapter operation boundary

`AdtAdapterConfig.sapRequestSemaphore` is optional. When absent the adapter
keeps the existing direct behavior byte-for-byte in semantic terms: no queue,
no extra failure mode, and no MCP-specific behavior.

When present, the public `adapter.request` wrapper performs local URL/material
construction and pre-dispatch guard evaluation first, then runs only the
SAP-bound network phase inside the semaphore using the active ADT execution
signal. Initial body serialization is hoisted before queueing so local schema
failures never consume a SAP slot. When the semaphore is absent, that body
serialization remains after CSRF/security-session initialization inside the
network path, preserving the direct adapter's historical write side-effect
ordering. The bounded phase covers CSRF/security-session initialization,
bounded handshake failure cleanup, the actual fetch, response error/body
consumption, and SAML re-authentication retry network work. The SAML retry
calls the inner network implementation directly, never the public wrapper, so
it cannot recursively wait on a slot already held by the outer logical
operation.

Local XML/JSON parsing and response plugins run after the network slot is
released. This is deliberate: slow plugin file I/O must not block SAP slots,
and a plugin that itself uses the same adapter must not recursively wait on a
slot its outer response processing still holds. SAML HTML detection needed to
decide whether retry network work is required remains part of the network-phase
control flow; full body parsing and plugin extensibility do not.

`SessionManager` remains a session/CSRF primitive and does not independently
acquire the semaphore. Its handshake fetch calls, including bounded failure
cleanup, happen synchronously inside the inner logical operation while the
outer slot is held. This avoids reentrancy deadlock, prevents failure cleanup
from becoming an unbounded side channel, and keeps cancellation of queued
rather than already-running work as the cancellation contract. Adapters without
a configured semaphore keep the historical detached best-effort failure
cleanup, preserving direct SDK behavior when no backend bound was requested.

`readTextBounded` validates local input first, then wraps the complete attempt
loop in one acquisition. Existing caller-opted-in bounded retry/backoff stays
inside the same logical operation rather than releasing and requeueing between
attempts. This change does not add a new SAP `Retry-After` feature; any
pre-existing bounded-read behavior is only bounded as part of the operation.

The queued wait uses `activeAdtAbortSignal()`. If scoped/destination execution
cancels while waiting, no network request is started. Write safety,
destination/scoped admission, lock semantics, session lifecycle, lease
handling, and client-resolution semantics are unchanged.

One ordering consequence is explicit rather than accidental: destination-aware
scoped execution consumes its one-shot authorization before invoking the tool
handler, while the semaphore wait starts inside that handler's first SAP-bound
adapter operation. A hard deadline can therefore expire after grant consumption
but before a semaphore slot is granted. The existing destination outcome hooks
remain authoritative for that consumed execution; this slice does not reorder
admission, invent a refund, or report a rate-limit denial. Moving admission
after backend queueing would require a broader operation-lifecycle redesign and
is out of scope.

## MCP configuration and ownership

The shared resolver accepts:

1. embedded numeric `sapMaxConcurrentRequests` (highest precedence),
2. raw HTTP CLI `--sap-max-concurrent-requests`,
3. raw `MCP_SAP_MAX_CONCURRENT_REQUESTS`,
4. default `10`.

Only the selected source is parsed. Strings must be unsigned base-10 digits;
numbers must be safe integers. Every effective value must be in `1..1000`.
Zero is invalid because this is backend protection by queueing, not an optional
rejection quota or disable switch. Invalid explicit configuration fails server
or CLI startup before MCP requests are accepted.

`createMcpServer` resolves or creates one semaphore per server by default and
uses a default client factory closure that passes that same object into every
`createAdtClient` call. `sapRequestSemaphore` may be injected for embedding;
supplying both `sapRequestSemaphore` and `sapMaxConcurrentRequests` is rejected
as ambiguous. A custom `clientFactory` replaces the default factory and is
advanced embedding-owned behavior: it must preserve/inject the shared semaphore
itself when replacing the default.

`createHttpMcpHandler` resolves exactly one semaphore at handler startup and
injects that same object into every per-session `createMcpServer`. All MCP
sessions and default-created clients in one handler/process therefore share one
FIFO queue. Creating a limiter per session or per client is a correctness bug.
The standalone HTTP CLI resolves its flag over the environment and passes the
numeric result into the same embedded option path.

The stdio binary already uses `createMcpServer`, so it receives the same
per-server default/env-configured protection for parallel calls in that
process. Direct `registerTools` composition does not create clients or a
semaphore and remains an advanced escape hatch.

## ADT Server destination ownership

The signed ADT Server MCP runtime is supported composition, not a custom
registry. `createAdtServerMcpOptions` therefore resolves one semaphore once
with the same strict environment semantics, passes that object into
`createHttpDestinationContexts`, and exposes it on `AdtServerMcpOptions` for
`createServerMcpHandler` to inject into `createHttpMcpHandler`.
`createHttpDestinationContexts` passes it through `clientFromConnection` into
broker-created destination `AdtClient` instances. Thus destination/scoped SAP
work and any default handler-created clients share one FIFO queue in that
sidecar process.

A manually constructed or custom destination registry/client factory remains
advanced embedding-owned wiring. It is not silently upgraded and must inject
the semaphore itself when replacing the supported construction path.

## What counts as SAP concurrency

Every SAP-bound adapter operation counts once while it is active, regardless of
whether it originated as a read, write, connect/disconnect/session lifecycle
operation, destination/scoped operation through supported/injected client
construction, raw `client.fetch`, or typed contract call. Queued excess work
waits FIFO and does not receive a rate-limit error.

MCP methods and paths that never reach SAP (`initialize`, `tools/list`, health,
non-tool JSON-RPC methods, local validation failures, and calls denied before
client resolution) do not consume SAP concurrency merely through transport
processing. If non-tool session close, TTL eviction, or lifecycle cleanup does
perform SAP network work, that network work counts like any other lifecycle
operation. The semaphore is in-memory per MCP server or HTTP handler.
Independent servers/handlers and deployment instances do not coordinate, so
`N` independent limiter instances can produce up to `N × limit` aggregate SAP
concurrency and must be sized accordingly.

## Sizing and operational guidance

The default `10` is intentionally conservative because excess work queues rather
than fails. Operators should size each independent limiter instance against SAP
dialog work processes. ARC-1's guidance is
`floor(0.6 × rdisp/wp_no_dia / N_instances)` per instance; this is operator
guidance, not a guarantee because non-MCP consumers share the same SAP
work-process pool.

## Evidence boundary

Tests are semaphore unit tests, deterministic adapter tests with controlled
fetch/deferreds, strict config tests, in-memory MCP composition, loopback HTTP
composition, static/documentation checks, and existing package regression
suites. No live SAP/BTP system is required or claimed.

## Explicit non-goals for this slice

- SAP `Retry-After` retry behavior beyond pre-existing bounded-read behavior;
- circuit breakers;
- cost or tool weighting;
- per-IP/per-user rate-limit changes;
- distributed/global multi-instance limiter;
- live SAP/BTP validation claims.
