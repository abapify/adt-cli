# Add SAP-bound MCP concurrency control

## Why

MCP composition can create many `AdtClient` instances: parallel stdio tool
calls create one client per call, and Streamable HTTP creates clients across
multiple MCP sessions. Without a shared backend bound, a per-client limit (or
no limit) multiplies concurrent SAP work by the number of clients and can
exhaust SAP dialog work processes. ARC-1 solves this as Layer 3 with one
server-wide FIFO semaphore whose excess work queues instead of failing.

This change adds the same backend-protection layer to `adt-client` and MCP
composition. It is intentionally not another rejection quota: Layer-1/Layer-2
HTTP edge and per-user rate limiting already exist and remain unchanged.

## What changes

- Add a small dependency-free FIFO abortable semaphore to
  `@abapify/adt-client`, with constructor validation, `inflight`/`waiting`
  inspection, `acquire(signal?)`, `release()`, and `run(fn, signal?)`.
- Add optional `sapRequestSemaphore` to `AdtAdapterConfig`. When present,
  `adapter.request` and `adapter.readTextBounded` run as semaphore-bounded
  logical SAP operations; when absent, direct SDK behavior is unchanged.
- Bound a complete logical write operation as one unit: CSRF/security-session
  handshake, bounded handshake failure cleanup, request dispatch, response body
  consumption, existing bounded retry/backoff behavior, and SAML
  re-authentication retry. Local XML/JSON parsing and response plugins run
  after the network slot is released so slow or adapter-reentrant plugin work
  cannot needlessly block or deadlock SAP slots. Refactor public request
  wrapping versus the inner network implementation so SAML retry cannot
  recursively acquire the same semaphore and deadlock.
- Use the active ADT cancellation signal while queued so execution or
  destination deadlines abort waiting operations before new network work.
- Add strict MCP configuration with precedence embedded
  `sapMaxConcurrentRequests` > HTTP CLI `--sap-max-concurrent-requests` >
  `MCP_SAP_MAX_CONCURRENT_REQUESTS` > default `10`, with a ceiling of `1000`.
  Zero, negative, malformed, empty explicit, signed, fractional,
  exponent-form, non-finite, unsafe, and over-ceiling values fail startup.
- Default MCP composition ON at `10`. Because zero is invalid, supported MCP
  composition has no disable path; direct embedding/advanced client ownership
  is the only escape hatch.
- Create one semaphore per `createMcpServer` by default and pass it into every
  default-created `AdtClient`. Permit an injected shared semaphore, but reject
  simultaneous injection plus the numeric server option as ambiguous.
- Create exactly one semaphore per HTTP handler/process and share it across
  every MCP session and every default-created client in those sessions. A
  per-session or per-client limiter is a correctness bug.
- Keep stdio protection because the stdio binary uses `createMcpServer`.
  Direct `registerTools` composition remains an advanced escape hatch and does
  not silently acquire semaphore semantics.
- Wire the supported signed ADT Server MCP runtime so broker-created
  destination-context clients and the embedded HTTP MCP handler share the same
  semaphore instance, while preserving the configured UAA host allowlist for
  BTP service-key client construction. Manually constructed/custom destination
  registries remain advanced ownership.
- Document FIFO queueing, cancellation, sizing, in-memory per-server/handler
  scope, multi-instance sizing, custom `clientFactory`/destination ownership,
  direct composition boundaries, and explicit non-goals.

## Impact

- **Affected packages**: `packages/adt-client`, `packages/adt-mcp`,
  `packages/adt-server`.
- **Affected docs/config examples**: MCP README, HTTP deployment guide,
  `.env.mcp.example`, `docker-compose.mcp.yaml`, website security and ARC
  comparison pages.
- **Compatibility**: additive low-level client configuration; existing direct
  SDK behavior is unchanged when no semaphore is supplied. MCP composition
  gains a safe default backend bound.
- **Security boundaries**: in-memory FIFO queueing per MCP server or HTTP
  handler only; independent servers/handlers and deployment instances do not
  coordinate. No distributed/global fairness, SAP `Retry-After` retry
  behavior beyond the pre-existing bounded-read path, circuit breaker, cost
  weighting, per-IP or per-user quota changes, or live SAP/BTP validation is
  claimed.
- **Rollback**: remove the additive adapter option and MCP composition wiring.
  Direct clients that do not pass `sapRequestSemaphore` keep prior behavior.

## Remaining gap

ARC-1 pairs Layer-3 queueing with SAP `Retry-After` handling. That retry
behavior is deliberately out of scope for this slice and remains a documented
gap. This change must not implement it casually or claim live SAP proof.
