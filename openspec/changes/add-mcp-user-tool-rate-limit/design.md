# Design: per-user MCP tool-call quota

## Composition

One `FixedWindowRateLimiter` instance is created by `createHttpMcpHandler`
when the effective user quota is positive. The same instance is captured by
every per-session `createMcpServer` composition produced by that handler, so
all HTTP MCP sessions in one process share per-principal allowances. A
per-session limiter would reset quota on reconnect and is a correctness bug.

The generic fixed-window machinery already used by the Layer-1 HTTP-edge
limiter is reused or extracted without changing Layer-1 semantics. It already
provides a monotonic injectable clock, deterministic fixed-window reset,
bounded key storage, expiry cleanup, and a reserved overflow bucket that
prevents same-window key churn from evicting active victims.

## Identity and keying

At MCP session initialization, after the existing auth middleware accepts the
request, the HTTP layer derives one identity kind/value pair:

- `proxy-user` from accepted proxy-mode `UserHint.user`;
- `oauth-user` from accepted OAuth-mode `UserHint.user` when present;
- `invocation-principal` from verified invocation claims when present;
- `anonymous` for bearer mode, auth mode `none`, or accepted identity-less
  credentials.

No new trust is introduced in client-supplied identity headers. Proxy mode
remains safe only behind a proxy that strips untrusted forwarded identity
headers. Missing identity is an explicit shared anonymous bucket, not a hidden
bypass.

The pair is encoded as a JSON tuple (for example `["proxy-user","alice"]`),
never bare-concatenated, so kind/value combinations cannot collide. The exact
authenticated identity string is preserved before encoding: case or whitespace
differences are not normalized away because doing so could collapse distinct
provider-side identities into one quota bucket. The tuple is then hashed with
SHA-256 and only the fixed-length hex digest is used as the limiter bucket
key. This bounds key size and avoids storing raw principal PII in memory.
Neither the raw tuple nor the digest is included in denial payloads.

The key is passed into the per-session server composition once. Later requests
do not re-derive it, so changing credentials after initialization cannot reset
quota. Destination-mode session identity mismatch enforcement remains
unchanged and continues to reject cross-principal use of destination sessions.

## Dispatch ordering

The quota hook is an admission seam around registered MCP tool handlers.

- In ordinary non-destination composition it runs before write-safety audit
  runtime creation, write-safety evaluation, or the original handler.
- In destination/scoped composition it runs through a new explicit pre-scope
  admission seam before `requestAccess`/scope admission. Write safety remains
  in the existing post-scope `beforeExecution` order. The pre-scope seam is
  intentionally small and backward-compatible: when absent, destination mode
  is unchanged.

Because the hook returns a terminal MCP tool result before downstream
composition, a denied call does not consume scoped execution authorization,
write-safety one-shot state, destination leases, client resolution, or SAP I/O.
The hook counts each admitted tool dispatch once even when later write safety
or scope denies it. Schema/transport failures that never reach registered
tool dispatch are outside this tool-handler admission seam; initialize,
`tools/list`, health, and non-tool JSON-RPC methods are not counted.

The stdio binary does not pass a trusted identity hook or quota admission hook.
Direct `registerTools` composition likewise remains an advanced escape hatch
and does not silently gain quota semantics.

## Denial shape

A denied dispatch returns an MCP tool error result whose text is JSON with the
semantic shape:

```json
{
  "error": "rate_limited",
  "retryAfterSeconds": 30,
  "limitPerMinute": 60,
  "message": "Per-user MCP tool-call rate limit exceeded"
}
```

Formatting may vary, but those fields are required and no credentials, source
payload, tool arguments, raw identity, or key digest may be added. This is not
HTTP 429: the HTTP request remains a normal MCP response and the client can
retry after the window without rebuilding the session.

## Evidence boundary

Validation uses strict config parsing tests, in-memory MCP composition,
controlled monotonic clocks, loopback HTTP/proxy-auth integration, spies for
ordering, and mock destination/write-safety infrastructure. No live SAP/BTP
validation is claimed.
