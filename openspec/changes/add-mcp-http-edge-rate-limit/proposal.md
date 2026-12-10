# Add MCP HTTP edge rate limiting

## Why

The standalone Streamable HTTP transport currently admits an unbounded number
of `/mcp` requests per client per unit time. Bearer, OAuth, and proxy-auth
probing therefore costs full pipeline work per attempt, and a single client —
or an IPv6 client rotating inside a large prefix — can consume process CPU,
session memory, and upstream SAP throughput without any operator-controllable
edge bound. ARC-1 deployments already enforce a Layer-1 per-IP HTTP-edge rate
limit on `/mcp` with an effective default of 600 requests per minute per IP;
this slice brings the same Layer-1 edge control to the adt-cli embedded/standalone
HTTP transport so the two edge postures are consistent.

## What changes

- Add a configurable per-client-IP fixed-window (60 second) rate limiter for
  `/mcp` and `/mcp/` traffic on all methods routed to MCP, evaluated before
  authentication but after CORS preflight, Host-header validation, and
  `/healthz` handling so those cheap control-plane paths are not counted.
- Default 600 requests per minute per client IP, matching the ARC-1 MCP-edge
  default. `0` explicitly disables the limiter. Values must be positive-safe-
  integer-or-zero base-10 integers no greater than 1000000; empty, malformed,
  fractional, exponent-form, signed, negative, non-finite, or over-ceiling
  values fail startup.
- Precedence mirrors request-body admission: explicit embedded server option
  (`mcpHttpRateLimitPerMinute`) > CLI flag (`--http-rate-limit-per-minute`) >
  environment (`MCP_HTTP_RATE_LIMIT_PER_MINUTE`) > default.
- Normalize client keys so naive IPv6 rotation does not bypass the limit:
  IPv4 and IPv4-mapped IPv6 addresses share the plain IPv4 key; other IPv6
  addresses are keyed by their /56 prefix. Missing or unparseable remote
  addresses share one `unknown` bucket.
- The store is in-memory and per-process with deterministic expiry-bounded
  cleanup. One bounded aggregate overflow bucket is reserved so same-window
  key churn cannot evict and reset established active client buckets.
  Multi-instance deployments need edge/proxy coordination for a global limit;
  this slice does not provide one.
- By default only the socket remote address is trusted; `X-Forwarded-For` is
  never trusted implicitly. An explicit operator opt-in (`trustProxy` /
  `--trust-proxy` / `MCP_TRUST_PROXY`) reads the leftmost valid
  `X-Forwarded-For` entry and falls back to the socket address on malformed
  input. It is only valid behind a proxy that strips client-supplied
  forwarding headers, and is independent of `trustForwardedAuth` (network
  trust vs. identity trust are separate operator decisions).
- Over-limit requests receive a deterministic JSON HTTP 429 before
  authentication with no payload echo, a `Retry-After` header, and
  `RateLimit-Limit` / `RateLimit-Remaining` / `RateLimit-Reset` headers,
  plus the baseline security headers applied to every response. Because the
  POST body may not have been consumed, the 429 uses the existing
  early-admission connection-close semantics (`Connection: close` + socket
  close) rather than leaving an ambiguous unread upload on a keep-alive
  socket. In-cap `/mcp` responses also carry the `RateLimit-*` header set
  reflecting the post-decrement window state; normal in-cap responses and SSE
  streams are otherwise unchanged.

## Impact

This slice is Layer-1 HTTP-edge rate limiting only. It is not a per-user MCP
quota (Layer-2), not SAP-bound concurrency control (Layer-3), not a central
or multi-instance global limiter, not hosted governance, and not live SAP/BTP
validation. Evidence is static, unit, and in-process loopback/mock HTTP
coverage only.

`@abapify/adt-mcp` gains one small battle-tested direct runtime dependency
(`ipaddr.js`) for IP parsing/normalization. No Express or Express middleware
is introduced; the server remains raw Node `http`/`https`.
