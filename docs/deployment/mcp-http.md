# Deploying the adt-mcp HTTP server

`@abapify/adt-mcp` ships two binaries:

| Binary         | Transport                   | Use case                                                                                    |
| -------------- | --------------------------- | ------------------------------------------------------------------------------------------- |
| `adt-mcp`      | stdio (JSON-RPC over pipes) | Local MCP clients that spawn the server as a subprocess (Claude, VS Code, Cursor, Kiro, …). |
| `adt-mcp-http` | Streamable HTTP             | Shared / remote deployments (Docker, Kubernetes, multi-user teams, browser clients).        |

This guide covers the HTTP transport. The stdio transport is documented in the [package README](../../packages/adt-mcp/README.md).

> **Spec of record.** This guide summarises the behaviour formalised in the `add-mcp-http-transport` OpenSpec change (`openspec/changes/add-mcp-http-transport/`). If the two disagree, the spec wins.

## Overview

The HTTP transport uses the MCP **Streamable HTTP** protocol (`POST /mcp`, `GET /mcp`, `DELETE /mcp`) from `@modelcontextprotocol/sdk`. Legacy MCP-over-SSE is not supported.

Key properties:

- **Session-scoped state.** Each MCP session (`Mcp-Session-Id` header) owns a cached `AdtClient`, its own SAP security session, a lock registry, and an optional active changeset. Across sessions the server is stateless.
- **Two-layer auth.** An outer layer protects the HTTP endpoint (none / bearer / reverse-proxy / OIDC JWT). An inner layer handles SAP credentials — these are never stored, and arrive per-session through the session-connect operation or from a multi-system registry.
- **SAP-friendly.** One session-connect call per session triggers one SAP security-session handshake. Subsequent tool calls reuse the cached client, so you don't burn the "1 security session per user" budget.

## Quick start

### Docker (one-liner)

The pull-based path requires the selected `ghcr.io/abapify/adt-mcp` tag to
exist and be visible to your pull credentials (or anonymously visible for an
unauthenticated pull). The multi-image publishing workflow definition alone is
not evidence that the first real publish or anonymous package visibility has
already succeeded. Verify availability first, for example:

```bash
docker pull ghcr.io/abapify/adt-mcp:latest
```

If the package/tag is not yet available or visible in your environment, use
the source-build fallback instead and substitute `adt-mcp:local` for the GHCR
image in the run command below:

```bash
git clone https://github.com/abapify/adt-cli.git
cd adt-cli
docker build -f Dockerfile.mcp -t adt-mcp:local .
```

TLS material is mandatory — mount a certificate and key into the container:

```bash
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 \
  -keyout key.pem -out cert.pem -days 365 -nodes \
  -subj "/CN=localhost" \
  -addext "subjectAltName=IP:127.0.0.1,DNS:localhost"

# The container runs as uid 10001 — give it read access without making the
# key world-readable on the host (keeps mode 600):
sudo chown 10001:10001 key.pem
# … or run with your own uid instead:  --user "$(id -u):$(id -g)"
# Note: after chown the key is owned by uid 10001 — delete it (rm key.pem)
# or chown it back before regenerating the pair.

docker run --rm -p 127.0.0.1:3000:3000 \
  -v "$PWD/cert.pem:/app/cert.pem:ro" \
  -v "$PWD/key.pem:/app/key.pem:ro" \
  -e MCP_TLS_CERT=/app/cert.pem \
  -e MCP_TLS_KEY=/app/key.pem \
  -e MCP_AUTH_TOKEN="$(openssl rand -hex 32)" \
  -e MCP_ALLOWED_HOSTS=localhost,127.0.0.1 \
  ghcr.io/abapify/adt-mcp:latest
```

The container listens on `0.0.0.0:3000` inside, but only the loopback of the host is exposed. Without `MCP_AUTH_TOKEN` the server refuses to bind beyond loopback in any sensible deployment — see [Security considerations](#security-considerations).

### docker compose

```bash
# Clone the repo just for the compose file (or copy it locally).
git clone https://github.com/abapify/adt-cli.git && cd adt-cli

# Generate the TLS pair into ./certs — compose mounts it at /app/certs.
mkdir -p certs
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 \
  -keyout certs/key.pem -out certs/cert.pem -days 365 -nodes \
  -subj "/CN=localhost" \
  -addext "subjectAltName=IP:127.0.0.1,DNS:localhost,DNS:adt-mcp"
# The container runs as uid 10001 — keep the key at mode 600 but assign it
# to the container uid so it can be read:
sudo chown 10001:10001 certs/key.pem
# (to regenerate the pair later, first rm certs/key.pem or chown it back)

# Env file — the shipped .env.mcp.example carries the container paths
# (/app/certs/...); a repo-root .env must NOT be used here since its
# ../../cert.pem paths are relative to packages/adt-mcp.
cp .env.mcp.example .env.mcp
$EDITOR .env.mcp   # set MCP_AUTH_TOKEN etc.

docker compose -f docker-compose.mcp.yaml --env-file .env.mcp up -d
```

The reference compose file passes `MCP_TOOL_SURFACE` with the canonical `facade` default. Set `MCP_TOOL_SURFACE=full` in `.env.mcp` only for clients that still require exact fine-grained tool names, `both` for the transitional/debug surface, or `hyperfocused` for the explicit one-tool low-discovery-cost surface.

See [`docker-compose.mcp.yaml`](../../docker-compose.mcp.yaml) for the oauth2-proxy skeleton.

### Behind a corporate npm proxy

If your build environment can't reach `registry.npmjs.org` directly (e.g. JFrog Artifactory):

```bash
docker build -f Dockerfile.mcp \
  --build-arg BUN_CONFIG_REGISTRY="$BUN_CONFIG_REGISTRY" \
  -t adt-mcp:local .
```

Never commit the registry URL — pass it as a build arg.

### Running locally from source

```bash
bunx nx build adt-mcp
MCP_TLS_CERT=./cert.pem MCP_TLS_KEY=./key.pem \
  node packages/adt-mcp/dist/bin/adt-mcp-http.mjs --port 3000
```

Smoke test:

```bash
curl -k -sf https://127.0.0.1:3000/healthz
# → {"status":"ok"}
```

## CLI reference

`adt-mcp-http` reads both CLI flags and environment variables. Scalar CLI flags win when both are set. Repeatable `--allowed-host` and `--cors-origin` values are additive with their CSV environment lists rather than replacing them.

| Flag                                      | Env var                                                                                                                 | Default                   | Description                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--port <n>`, `-p`                        | `MCP_PORT`                                                                                                              | `3000`                    | Listen port.                                                                                                                                                                                                                                                                                                                                |
| `--host <addr>`, `-H`                     | `MCP_HOST`                                                                                                              | `127.0.0.1`               | Bind address. Use `0.0.0.0` inside containers; rely on the container network or a proxy for access.                                                                                                                                                                                                                                         |
| `--ttl <ms>`                              | —                                                                                                                       | `1800000`                 | Idle TTL per MCP session. Sessions without activity for longer are reaped and cleaned up.                                                                                                                                                                                                                                                   |
| `--allowed-host <host>` (repeatable)      | `MCP_ALLOWED_HOSTS` (CSV)                                                                                               | `localhost,127.0.0.1`     | Additional values accepted in the `Host` header. Defence against DNS-rebinding.                                                                                                                                                                                                                                                             |
| `--auth-mode <mode>`                      | —                                                                                                                       | `none`                    | One of `none`, `bearer`, `proxy`, `oauth`. Most flags below also imply a mode.                                                                                                                                                                                                                                                              |
| `--auth-token <value>`                    | `MCP_AUTH_TOKEN`                                                                                                        | —                         | Shared bearer secret; implies `--auth-mode=bearer`.                                                                                                                                                                                                                                                                                         |
| `--trust-forwarded-auth`                  | `TRUST_FORWARDED_AUTH`                                                                                                  | `false`                   | Trust `x-forwarded-user` from an upstream proxy; implies `--auth-mode=proxy`.                                                                                                                                                                                                                                                               |
| `--oauth-issuer <url>`                    | `OAUTH_ISSUER`                                                                                                          | —                         | OIDC issuer URL. Implies `--auth-mode=oauth` only when no other auth mode is selected.                                                                                                                                                                                                                                                      |
| `--oauth-audience <val>` (repeatable)     | `OAUTH_AUDIENCE` (CSV)                                                                                                  | —                         | Expected JWT audience(s).                                                                                                                                                                                                                                                                                                                   |
| `--oauth-jwks-uri <url>`                  | `OAUTH_JWKS_URI`                                                                                                        | issuer-derived            | Override the JWKS URI (otherwise derived from the OIDC discovery document).                                                                                                                                                                                                                                                                 |
| `--oauth-required-scope <s>` (repeatable) | `OAUTH_REQUIRED_SCOPES` (CSV)                                                                                           | —                         | Each scope must be present in the `scope` claim.                                                                                                                                                                                                                                                                                            |
| `--oauth-user-claim <name>`               | `OAUTH_USER_CLAIM`                                                                                                      | `sub`                     | JWT claim used as the user identity forwarded to tool handlers.                                                                                                                                                                                                                                                                             |
| `--cors-origin <origin>` (repeatable)     | `MCP_CORS_ORIGIN` (CSV)                                                                                                 | —                         | CORS allow-list. Omit to block cross-origin browser clients.                                                                                                                                                                                                                                                                                |
| `--tool-surface <mode>`                   | `MCP_TOOL_SURFACE`                                                                                                      | `facade`                  | Tool surface: `facade` (canonical intent facade only — the default production surface), `full` (explicit advanced escape hatch: fine-grained tools only), `both` (explicit transitional/debug surface), or `hyperfocused` (explicit opt-in universal `sap` tool only). The CLI flag wins over the environment. Invalid values fail startup. |
| `--write-safety-audit-log <path>`         | `ADT_WRITE_SAFETY_AUDIT_LOG`                                                                                            | disabled                  | Absolute local JSONL path for security-relevant write-safety decisions. CLI flag wins; empty/relative values fail startup.                                                                                                                                                                                                                  |
| `--max-request-body-bytes <bytes>`        | `MCP_MAX_REQUEST_BODY_BYTES`                                                                                            | `102400`                  | Maximum uncompressed MCP JSON request body in bytes. Must be a positive base-10 safe integer no greater than `16777216` (16 MiB); invalid values fail startup.                                                                                                                                                                              |
| `--http-rate-limit-per-minute <n>`        | `MCP_HTTP_RATE_LIMIT_PER_MINUTE`                                                                                        | `600`                     | Per-client-IP fixed-window (60 second) edge rate limit for `/mcp` traffic. `0` disables; must be a base-10 integer no greater than `1000000`; invalid values fail startup. Per-process only — not a per-user quota or multi-instance limit.                                                                                                 |
| `--user-rate-limit-per-minute <n>`        | `MCP_USER_RATE_LIMIT_PER_MINUTE`                                                                                        | `0` (disabled)            | Optional per-authenticated-principal fixed-window (60 second) MCP tool-call quota. `0` disables; must be a base-10 integer no greater than `1000000`; invalid values fail startup. In-memory per HTTP handler (normally one handler per standalone process).                                                                                |
| `--sap-max-concurrent-requests <n>`       | `MCP_SAP_MAX_CONCURRENT_REQUESTS`                                                                                       | `10`                      | Shared FIFO SAP-bound concurrency limit for default-created clients. Must be a base-10 integer from `1` through `1000`; `0` is invalid because this protection cannot be disabled in supported MCP composition. In-memory per MCP server/handler only; excess work queues.                                                                  |
| `--trust-proxy`                           | `MCP_TRUST_PROXY`                                                                                                       | `false`                   | Key the edge rate limiter on the leftmost `X-Forwarded-For` entry instead of the socket address. Valid ONLY behind a proxy that strips client-supplied forwarding headers. Independent of `--trust-forwarded-auth`.                                                                                                                         |
| `--tls-cert <path>`                       | `MCP_TLS_CERT`                                                                                                          | —                         | Local path to the PEM-encoded server certificate. Required for the HTTPS listener. Relative paths resolve from the server process working directory.                                                                                                                                                                                        |
| `--tls-key <path>`                        | `MCP_TLS_KEY`                                                                                                           | —                         | Local path to the PEM-encoded server private key. Required for the HTTPS listener. Relative paths resolve from the server process working directory.                                                                                                                                                                                        |
| —                                         | `SAP_SYSTEMS_JSON`                                                                                                      | —                         | Inline multi-system registry as JSON (see [Multi-system configuration](#multi-system-configuration)).                                                                                                                                                                                                                                       |
| —                                         | `SAP_SYSTEMS_FILE`                                                                                                      | `~/.adt/systems.json`     | Path to a JSON systems registry.                                                                                                                                                                                                                                                                                                            |
| —                                         | `MCP_WRITE_SAFETY_ALLOW_WRITES`                                                                                         | `false`                   | Explicit general write opt-in. Default posture denies inventoried mutating tools before SAP dispatch.                                                                                                                                                                                                                                       |
| —                                         | `MCP_WRITE_SAFETY_ALLOW_ACTIVATION` / `..._TRANSPORT_MUTATION` / `..._DESTRUCTIVE_DELETE` / `..._EXTERNAL_SIDE_EFFECTS` | `false`                   | Separate high-risk write-safety gates; the general write opt-in never implies them.                                                                                                                                                                                                                                                         |
| —                                         | `MCP_WRITE_SAFETY_READ_ONLY`                                                                                            | inverse of write opt-in   | Explicit read-only kill switch. `true` conflicts with the write opt-in and fails startup.                                                                                                                                                                                                                                                   |
| —                                         | `MCP_WRITE_SAFETY_UNKNOWN_OPERATIONS`                                                                                   | `deny-unless-read-shaped` | Unknown-operation mode; use `deny` for strict server posture. Scope allow/deny lists are documented in the package README.                                                                                                                                                                                                                  |
| —                                         | `MCP_WRITE_SAFETY_DENY_ACTIONS`                                                                                         | empty                     | Comma-separated exact operation/action deny rules such as `sap_write.delete_object` or `sap_admin.gcts_*`; grammar/catalogue errors and operations unserved by the active tool surface fail startup.                                                                                                                                        |

Run `adt-mcp-http --help` for the authoritative list.

### Session-control names by tool surface

In the default canonical facade surface, connect and disconnect are exact actions on `sap_admin` (`action: "connect"` / `action: "disconnect"`). In explicit `hyperfocused` mode they are the fully qualified universal actions `sap_admin.connect` and `sap_admin.disconnect` on the single `sap` tool. The fine-grained `sap_connect` and `sap_disconnect` tool names exist only in the explicit `full`/`both` surfaces. Examples below use the default facade alias unless a section explicitly requires another surface.

`hyperfocused` is explicit opt-in only; it never becomes the default. Its public discovery schema is intentionally compact and less instructive: `sap` requires one fully qualified action enum such as `sap_read.source`, while flat action-specific fields are validated at runtime against the same canonical facade schemas before client/SAP I/O. The mode optimizes discovery token cost, not schema guidance. Write-safety identity remains the underlying canonical facade operation/action (`sap_write.delete_object`, for example), not a new `sap` operation. Destination/scoped execution is unsupported in this slice and fails startup when combined with destination mode. There is intentionally no CLI command for this MCP-only surface-composition feature.

TLS is mandatory. The server refuses to start without a certificate and private
key; configure both paths with the flags or environment variables above. These
paths are trusted operator-controlled local configuration, not input supplied by
MCP requesters. Absolute paths are valid, and relative paths — including
deliberate parent-relative paths such as `../../cert.pem` — resolve from the
server process working directory. The server does not sandbox or contain these
file reads; filesystem permissions, container mounts, and the process user are
the boundary. Protect the private key accordingly.

Missing, unreadable, or malformed PEM material fails startup before the HTTPS
listener is allocated. MCP clients and health checks must use `https://` URLs.
For local development, generate a short-lived self-signed certificate, for
example:

```bash
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 \
  -keyout key.pem -out cert.pem -days 365 -nodes \
  -subj "/CN=localhost" \
  -addext "subjectAltName=IP:127.0.0.1,DNS:localhost"
```

Repo-root `key.pem`/`cert.pem` files are covered by `.gitignore` — the
private key cannot be committed accidentally.

## HTTP request admission and security headers

`POST /mcp` accepts uncompressed JSON bodies up to **102400 bytes (100 KiB)**
by default. Operators can raise or lower that cap within the hard ceiling of
**16777216 bytes (16 MiB)**.

> **Migration note (pre-1.0 breaking behavior change):** the configurable
> 100 KiB default deliberately tightens the previous unconfigurable internal
> 4 MiB parser cap. Clients that previously pushed large single-request
> payloads — most commonly large source writes — may now receive a 413.
> Operators who intentionally need larger requests can approve that explicitly
> by setting `--max-request-body-bytes` / `MCP_MAX_REQUEST_BODY_BYTES` (up to
> the 16 MiB ceiling); alternatively, large writes can be split into smaller
> method/section edits that fit the default cap.

```bash
adt-mcp-http --max-request-body-bytes 262144
# or
MCP_MAX_REQUEST_BODY_BYTES=262144 adt-mcp-http
```

Configuration precedence is explicit embedding server option
(`maxRequestBodyBytes`) > `--max-request-body-bytes` >
`MCP_MAX_REQUEST_BODY_BYTES` > the default. The standalone CLI has no separate
embedding option, so its observable order is CLI flag > environment > default.
Empty, non-numeric, fractional, exponent-form, signed, zero, negative,
non-finite, unsafe, or over-ceiling values fail startup rather than falling
back silently.

Bytes are counted before JSON parsing and while the request streams, including
chunked transfer encoding. A body that crosses the configured cap receives a
deterministic JSON **413** response whose error data contains `maxBytes`; the
response does not echo request payload bytes. Declared over-limit
`Content-Length` values are rejected before parsing. JSON parse failures are
also deterministic and do not reflect parser-controlled payload fragments.

Request compression is not enabled for inbound MCP bodies. Any non-identity
content coding (for example `gzip` or `br`) receives a deterministic JSON
**415** response with `Accept-Encoding: identity`. Empty `Content-Encoding`
list members declare no coding and are treated as uncompressed. This
fail-closed choice is deliberate: the server cannot enforce an uncompressed
byte cap after decompression it does not perform. Send plain
`application/json` instead.

**Early admission rejections close the connection.** The 413 responses
(streaming or declared over-limit) and the 415 response are emitted before the
request body has been — or can be — fully consumed, so the remainder of the
upload is ambiguous: the server cannot know where a following request on the
same connection would start, and draining a slow or nonterminating upload would
hold connection and memory resources indefinitely. These responses therefore
carry an explicit `Connection: close` header and the server closes the socket
after the response rather than supporting keep-alive reuse of the connection.
HTTP clients transparently open a new connection for the next request, so
well-behaved MCP clients are unaffected; in-cap requests that fail JSON parsing
after their body was fully consumed keep normal keep-alive semantics.

Every HTTP response carries this baseline browser/security header set:

```text
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: no-referrer
Content-Security-Policy: default-src 'none'; frame-ancestors 'none'
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Resource-Policy: same-origin
```

## Edge rate limiting

`/mcp` traffic (all methods routed to MCP) is bounded by a per-client-IP
fixed-window (60 second) edge rate limit of **600 requests per minute** by
default, matching the ARC-1 Layer-1 MCP-edge default. The limiter runs
**before authentication** so bearer/OAuth/proxy credential probing is bounded,
but after CORS preflight, Host-header validation, and `/healthz`, so those
cheap control-plane paths — and non-MCP not-found requests — never consume a
client's allowance.

```bash
adt-mcp-http --http-rate-limit-per-minute 1200
# or
MCP_HTTP_RATE_LIMIT_PER_MINUTE=1200 adt-mcp-http
# disable entirely (explicit operator choice):
adt-mcp-http --http-rate-limit-per-minute 0
```

Configuration precedence is explicit embedding server option
(`mcpHttpRateLimitPerMinute`) > `--http-rate-limit-per-minute` >
`MCP_HTTP_RATE_LIMIT_PER_MINUTE` > the default — mirroring request-body
admission. Empty, non-numeric, fractional, exponent-form, signed, negative,
non-finite, or over-ceiling (1000000) values fail startup rather than falling
back silently.

> **Migration note (pre-1.0 behavior change):** MCP clients that previously
> made more than 600 `/mcp` requests per minute from one client IP may now
> receive HTTP 429. Operators can approve a higher explicit cap or set `0` to
> disable the limiter, but the default is enabled intentionally so credential
> probing and accidental tight loops are bounded without operator action.

Over-limit requests receive a deterministic JSON **429** response with
`Retry-After` and `RateLimit-Limit` / `RateLimit-Remaining` /
`RateLimit-Reset` headers (in-cap responses carry the same `RateLimit-*`
window state). The 429 never echoes request payload bytes, and — because the
request body may not have been consumed — it uses the same early-admission
connection-close semantics as 413/415 rejections: `Connection: close` plus
socket close after the response. HTTP clients transparently open a new
connection, so well-behaved MCP clients are unaffected. In-cap keep-alive and
SSE behavior is unchanged.

**Client keying resists naive IP rotation.** IPv4 and IPv4-mapped IPv6
addresses share one plain IPv4 bucket; other IPv6 clients are keyed by their
**/56 prefix**, so rotation inside a single end-site allocation shares one
bucket while distinct prefixes remain independent. Missing or unparseable
remote addresses share one `unknown` bucket.

**Proxy trust is explicit and off by default.** The limiter keys on the
socket remote address and never trusts `X-Forwarded-For` implicitly. Behind a
reverse proxy that strips client-supplied forwarding headers, operators can
opt in with `--trust-proxy` / `MCP_TRUST_PROXY=1` / the `trustProxy` server
option; embedded handlers honor truthy `MCP_TRUST_PROXY` when the server
option is omitted, while explicit `trustProxy: false` wins over the
environment. The leftmost forwarding entry then keys the bucket and malformed
forwarding input fails closed to the socket address. Never enable this on a
directly exposed listener — clients could rotate header values and bypass the
limit entirely. This network-layer trust decision is independent of
`--trust-forwarded-auth` (identity-layer trust); enabling one does not imply
the other.

**Scope honesty:** this is a per-process, in-memory, Layer-1 HTTP-edge control
with bounded deterministic cleanup. Windows use a monotonic clock and clamp
backwards wall-clock movement so a backward clock step cannot lower the active
window boundary or reset an exhausted allowance early. The bounded store
reserves one aggregate overflow bucket: if same-window key churn fills regular
capacity, additional new keys share that bucket instead of evicting and
resetting established client buckets. It is not itself the optional per-user
MCP quota described below, not a central or
multi-instance global limiter (multi-instance deployments need edge/proxy
coordination for a global limit), not SAP-bound concurrency control, and not
hosted governance.

On real TLS sockets the server additionally sends
`Strict-Transport-Security: max-age=15552000`; plaintext embedded handlers do
not receive HSTS because they cannot truthfully promise an HTTPS-only origin.
User agents ignore HSTS received over plaintext, but this implementation does
not rely on the fact that user agents ignore plaintext HSTS to mask deployment ambiguity:
HSTS is an origin-wide policy, and an embedded plaintext handler cannot know whether it
is behind a TLS-terminating proxy or whether that proxy also serves other
plaintext routes. When a proxy owns the public HTTPS boundary and the operator
intends HTTPS-only access, the proxy is the correct place to add HSTS. The
direct standalone listener already requires TLS, so genuine TLS responses carry
the header. The JSON API has no browser-rendered static content, so the
restrictive CSP, frame denial, referrer suppression, and content-type sniffing controls are
low-cost baseline defenses. `Cross-Origin-Resource-Policy: same-origin` blocks
cross-origin `no-cors` embedding; credentialed browser MCP access remains
governed by the explicit CORS allow-list. These headers do not replace the SSE
content type, disable streaming, or add cache policy, and they apply to
success, authentication failure, JSON errors, 404/405, CORS responses and
preflights, initialize/session responses, and `/healthz`.

This is request-admission and browser-header hardening only. It is not a
hosted governance control plane, central audit mechanism,
SAP-bound concurrency limiter, or BTP validation claim.

## Per-user MCP tool-call quota

Layer 2 is separate from the Layer-1 edge limiter and is **disabled by
default** (`mcpUserRateLimitPerMinute: 0`). When an operator opts in with a
positive value, every authenticated-principal bucket receives that many MCP
`tools/call` dispatches per fixed 60-second window. There is no per-operation
cost weighting.

```bash
adt-mcp-http --user-rate-limit-per-minute 120
# or
MCP_USER_RATE_LIMIT_PER_MINUTE=120 adt-mcp-http
```

Configuration precedence is explicit embedded server option
(`mcpUserRateLimitPerMinute`, including explicit `0`) >
`--user-rate-limit-per-minute` > `MCP_USER_RATE_LIMIT_PER_MINUTE` > the
disabled default. Empty, non-numeric, fractional, exponent-form, signed,
negative, non-finite, or over-ceiling (1000000) values fail startup. Setting
`0` performs no per-key bookkeeping and leaves dispatch behavior unchanged.

Identity comes once, at MCP session initialization, from authentication
evidence the HTTP transport has already accepted: the trusted proxy
`x-forwarded-user`, accepted OAuth user hint, or verified invocation principal.
Tool arguments and later MCP request input never select the bucket. The key is
fixed for the lifetime of that MCP session even if a later HTTP request carries
different credentials. Shared bearer mode, `--auth-mode=none`, or accepted
identity-less credentials deliberately share one explicit anonymous bucket.
The canonical identity tuple is never stored directly: it is encoded canonically
and reduced to a fixed-length SHA-256 hex bucket key, so raw principal PII is
not retained in the limiter map and composite key parts cannot collide by
concatenation.

One limiter instance is shared by all HTTP MCP sessions owned by that HTTP
handler. A separate per-session limiter would be a correctness bug. The store
is bounded in-memory per handler: same-window key churn shares a reserved
overflow bucket rather than evicting and resetting active users. This is not a
multi-instance global fairness mechanism.

Quota is enforced inside registered MCP tool dispatch before write-safety
evaluation/audit, destination/scoped admission, write counters or one-shot
grant consumption, destination lease lookup/creation, client resolution, and
any SAP/network I/O. Every registered tool-call dispatch counts once —
including reads, writes, transport/session lifecycle tools, and calls later
denied by write safety or scope. MCP envelope or input-schema rejections that
never reach registered tool dispatch remain outside this seam and are bounded
by Layer 1. `tools/list`, initialize, health checks, CORS, and non-tool
JSON-RPC methods do not count. Denial is an MCP tool error result (not HTTP
429 and not a session/transport failure) containing only:

```json
{
  "error": "rate_limited",
  "retryAfterSeconds": 60,
  "limitPerMinute": 120,
  "message": "Per-user MCP tool-call rate limit exceeded"
}
```

A denied call does not consume write-safety or scoped-execution authorization
state and performs no lease, client-resolution, or SAP I/O. The stdio transport
is exempt, and direct embedded use of `registerTools` remains an escape hatch
that does not silently acquire quota semantics. This pre-1.0 additive control
is optional and off by default, so existing deployments need no migration;
operators of multi-user HTTP deployments decide whether shared anonymous
buckets are acceptable or identity-bearing auth is required for fairness.

## SAP-bound concurrency control

Layer 3 is separate from both rejection quotas above and is **enabled by
default at 10 concurrent logical SAP operations**. Its purpose is SAP backend
protection: when all slots are occupied, excess admitted SAP-bound work waits
in a FIFO in-memory queue rather than receiving a rate-limit error.

```bash
adt-mcp-http --sap-max-concurrent-requests 8
# or
MCP_SAP_MAX_CONCURRENT_REQUESTS=8 adt-mcp-http
```

Configuration precedence is explicit embedded server option
(`sapMaxConcurrentRequests`) > `--sap-max-concurrent-requests` >
`MCP_SAP_MAX_CONCURRENT_REQUESTS` > the default `10`. Values must be unsigned
base-10 safe integers from `1` through `1000`. Empty, malformed, signed,
fractional, exponent-form, zero, negative, non-finite, unsafe, and
over-ceiling values fail startup. Zero is deliberately invalid: supported MCP
composition has no disable path. Direct embedding/advanced client ownership is
the only escape hatch.

`createHttpMcpHandler` creates exactly one semaphore per handler and shares
it across every MCP session and every default-created `AdtClient` in those
sessions. A per-session or per-client limiter would multiply the effective
SAP concurrency and is a correctness bug. The stdio binary uses
`createMcpServer`, so parallel stdio tool calls in that process receive the
same per-server default/env-configured protection.

Reads, writes, connect/disconnect/session lifecycle work, destination/scoped
operations using supported or injected clients, raw `client.fetch`, and typed
contract calls count while they are SAP-bound. A logical write operation
includes its security-session/CSRF handshake, bounded handshake failure
cleanup, request dispatch, response body/error consumption, existing
bounded-read retry/backoff where that path already exists, and SAML retry
network work. SAML retry cannot recursively acquire and deadlock the same slot.
Local XML/JSON parsing and response plugins run after the network slot is
released so slow or adapter-reentrant plugin work does not block it.
`initialize`, `tools/list`, health checks, non-tool JSON-RPC methods, local
validation failures, and calls denied before client resolution do not consume
SAP concurrency merely through MCP transport processing. If session close, TTL
eviction, or lifecycle cleanup triggered by those paths performs SAP network
work, that lifecycle network work still counts.

Queued waits use the active execution/destination cancellation signal. If a
scoped or destination deadline aborts while a call is still queued, the waiter
is removed and rejects as cancellation before any new network work starts.
Queueing is in-memory per MCP server or HTTP handler only; independent
servers/handlers in one process and separate deployment instances do not
coordinate. It is not a distributed or multi-instance fairness mechanism.
With `N` independent limiter instances, aggregate MCP-originated SAP
concurrency can be `N × limit`, so size each limiter instance against the SAP
system's dialog work processes. ARC-derived sizing guidance is
`floor(0.6 × rdisp/wp_no_dia / N_instances)`; treat this as guidance rather
than a guarantee because Eclipse, other MCP instances, and external consumers
share the same SAP work-process pool.

Destination-aware scoped execution keeps its existing admission order: a
one-shot authorization grant is consumed before the tool handler runs, while
SAP queueing begins inside that handler's first adapter operation. A hard
deadline can therefore expire after grant consumption but before a slot is
granted; the deployment-owned outcome hooks remain authoritative and no refund
or rate-limit denial is invented. Reordering admission behind backend queueing
would require a separate operation-lifecycle redesign.

A custom `clientFactory` replaces the default factory and is advanced
embedding-owned behavior: it must preserve or inject the shared semaphore
itself (for example by closing over the same injected `sapRequestSemaphore`).
Destination context factories that construct clients externally have the same
ownership responsibility. The supported signed ADT Server MCP runtime is not
manual custom wiring: `createAdtServerMcpOptions` resolves one instance and
passes it both to broker-created destination-context clients and to
`createHttpMcpHandler`. Manually constructed/custom destination registries do
not silently acquire that wiring. Direct `registerTools` composition remains
an advanced escape hatch and does not silently acquire semaphore semantics.

SAP `Retry-After` support is deliberately narrow: typed contract GET/HEAD
reads created through `createAdtClient` may make at most one automatic transient
retry after SAP 429/503, with RFC 7231 delta-seconds or HTTP-date
`Retry-After` clamped to 5 seconds. Raw `client.fetch` does not retry unless
explicitly opted in for a proven idempotent read. Writes,
lock/unlock/activation, security-session/CSRF handshakes, action-style GETs,
mutation-shaped gCTS pull/push/branch-switch GETs, other statuses, and
network failures are outside the automatic typed-read retry. SAML
re-authentication neither resets nor adds to the one-retry budget; if SAML
re-authentication separately re-dispatches the logical request, total network
attempts can exceed two even though transient retries remain capped at one. The
pre-existing `readTextBounded` API remains an explicit opt-in for its broader
bounded transient-read policy. This still does **not** add circuit breakers,
cost weighting, a distributed or global limiter, or live SAP/BTP proof.

## Authentication modes

### `none` (default)

No check. Safe only when the server is bound to loopback (`127.0.0.1`) and used by the local user. The process logs a warning if `--auth-mode=none` is combined with a non-loopback host.

### `bearer` — shared token

```bash
adt-mcp-http --port 3000 --auth-token "$(openssl rand -hex 32)"
```

or

```bash
MCP_AUTH_TOKEN="$(openssl rand -hex 32)" adt-mcp-http --port 3000
```

Every request must include `Authorization: Bearer <token>`. The comparison uses `crypto.timingSafeEqual`.

```bash
curl --cacert cert.pem \
     -H "Authorization: Bearer $MCP_AUTH_TOKEN" \
     -H 'Content-Type: application/json' \
     -X POST https://127.0.0.1:3000/mcp \
     -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{...}}'
```

Use-case: single-user or team-internal deployments where an OIDC provider is overkill.

### `proxy` — reverse-proxy trust

```bash
TRUST_FORWARDED_AUTH=1 adt-mcp-http --port 3000 --host 127.0.0.1
```

The server trusts `x-forwarded-user` from the upstream proxy and skips bearer checks. Additional identity hints (`x-forwarded-email`, `x-forwarded-groups`) are collected for audit. **Only use this mode behind a proxy that strips these headers from untrusted input** — otherwise a malicious client can impersonate any user.

This is the simplest way to put adt-mcp behind Cloudflare Access, oauth2-proxy, or a traefik/nginx `auth_request`.

### `oauth` — OIDC JWT validation

```bash
adt-mcp-http --port 3000 \
  --oauth-issuer "https://<tenant>.okta.com" \
  --oauth-audience "api://adt-mcp" \
  --oauth-required-scope "adt:read"
```

The server fetches the JWKS from the issuer's OIDC discovery document, caches the keys, and validates every bearer token. Invalid / expired tokens yield HTTP 401 with an RFC 6750–compliant `WWW-Authenticate` challenge. Missing scopes yield `error="insufficient_scope"` so the client knows to re-consent rather than re-login.

Use-case: remote / multi-tenant deployments where end-users already authenticate against a corporate IdP.

## Okta recipe

1. **Create an OIDC API / resource server** in Okta (or a generic OIDC client with scopes).
2. Note the issuer URL — typically `https://<tenant>.okta.com` or `https://<tenant>.okta.com/oauth2/<authServerId>`.
3. Define an audience (e.g. `api://adt-mcp`) and one or more scopes (e.g. `adt:read`, `adt:write`).
4. Configure the MCP server:

   ```bash
   OAUTH_ISSUER="https://<tenant>.okta.com/oauth2/default"
   OAUTH_AUDIENCE="api://adt-mcp"
   OAUTH_REQUIRED_SCOPES="adt:read,adt:write"
   adt-mcp-http --port 3000 --host 0.0.0.0
   ```

5. In the IDE / client, obtain an access token for that audience (Okta CLI, Authorization Code + PKCE, client credentials, …) and send it as `Authorization: Bearer <jwt>`.

**Simpler alternative:** front the server with oauth2-proxy in OIDC mode and switch the server to `proxy` mode. oauth2-proxy handles the full browser login dance, and adt-mcp only has to trust `x-forwarded-user`. See the commented block in [`docker-compose.mcp.yaml`](../../docker-compose.mcp.yaml).

## Multi-system configuration

A single server can front multiple SAP systems selected by a logical `systemId` in the session-connect call. The registry is loaded from (in order):

1. `SAP_SYSTEMS_JSON` — inline JSON string.
2. `SAP_SYSTEMS_FILE` — path to a JSON file.
3. `~/.adt/systems.json` — default path.

Schema (matches `MultiSystemConfig` in `packages/adt-mcp/src/lib/http/multi-system.ts`):

```json
{
  "DEV": {
    "baseUrl": "https://dev.example.com:44300",
    "client": "100"
  },
  "QAS": {
    "baseUrl": "https://qas.example.com:44300",
    "client": "200"
  }
}
```

Fields:

| Field     | Required | Description                   |
| --------- | -------- | ----------------------------- |
| `baseUrl` | ✅       | Full SAP base URL incl. port. |
| `client`  | —        | SAP client number.            |

**Credentials are never read from disk.** Any `username` / `password` keys in the JSON are dropped with a stderr warning on load. Credentials must always be supplied at runtime through the session-connect call (directly, or via an external secrets injector that renders into the call). This is enforced by `normalise()` in `multi-system.ts` and is deliberate — on-disk credentials conflict with the "zero persisted secrets" goal of this deployment.

Resolution: `sap_admin { action: "connect", systemId: "DEV", username, password }` in the default facade surface — or fine-grained `sap_connect { systemId: "DEV", username, password }` in explicit `full`/`both` — merges `baseUrl` + `client` from the registry with the call-supplied credentials, then performs the SAP handshake. An explicit `baseUrl` in the same call is mutually exclusive with `systemId` and will be rejected.

## Client examples

Once the server is running, wire it into your MCP client. All clients must use
`https://` URLs. With a self-signed certificate, point the client runtime at
your CA/cert (e.g. `NODE_EXTRA_CA_CERTS=./cert.pem` for Node-based clients) or
use a certificate issued by a CA the client already trusts.

### Claude Desktop

```json
{
  "mcpServers": {
    "adt": {
      "type": "http",
      "url": "https://127.0.0.1:3000/mcp",
      "headers": {
        "Authorization": "Bearer change-me"
      }
    }
  }
}
```

### VS Code (`.vscode/mcp.json`)

```json
{
  "servers": {
    "adt": {
      "type": "http",
      "url": "https://127.0.0.1:3000/mcp",
      "headers": {
        "Authorization": "Bearer change-me"
      }
    }
  }
}
```

### Cursor

Settings → MCP → **Add server** → type `HTTP`, URL `https://127.0.0.1:3000/mcp`, add an `Authorization` header.

### Kiro

Kiro only supports Streamable HTTP — it cannot spawn stdio servers on your behalf. Add the same URL + `Authorization` header as above. This is the primary deployment that motivated the HTTP transport.

## Transactional changesets

The changeset tools are advanced fine-grained tools and are absent from the default facade surface. Run the server with `--tool-surface full` or `--tool-surface both` for this workflow.

Wave 3 adds four session-scoped tools that bundle multiple ADT writes into a single atomic unit:

| Tool                 | Purpose                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `changeset_begin`    | Open a new changeset on the current session. Acquires a transport if none is passed.       |
| `changeset_add`      | Append an operation (`update_source`, `activate_object`, `create_object`, …) to the batch. |
| `changeset_commit`   | Execute the batched operations in order, release locks, and return per-step results.       |
| `changeset_rollback` | Discard the changeset, release locks, and restore the previous state where possible.       |

Worked example (pseudocode):

```text
sap_connect          { systemId: "DEV" }
changeset_begin      { description: "Refactor ZCL_FOO" }
changeset_add        { op: "update_source", objectName: "ZCL_FOO", sourceCode: "..." }
changeset_add        { op: "activate_object", objectName: "ZCL_FOO", objectType: "CLAS" }
changeset_commit
sap_disconnect
```

If `changeset_commit` fails on step 2, step 1's source update is rolled back and the caller gets a structured error with the failing step index.

## Security considerations

### Write-safety posture

The default MCP posture is read-only-safe. Reads remain available, but exact inventoried mutations are denied before the tool handler creates an ADT client or sends a SAP request. Set `MCP_WRITE_SAFETY_ALLOW_WRITES=1` only when ordinary writes are intended. Activation, transport mutation, destructive deletion, and external side effects require their corresponding additional `MCP_WRITE_SAFETY_ALLOW_*` gate.

`MCP_WRITE_SAFETY_DENY_ACTIONS` adds exact case-sensitive deny rules. `<operation>` denies a catalogued operation regardless of action, `<operation>.<action>` denies one canonical dynamic action, and `<operation>.<prefix>*` is an action-prefix wildcard (`<operation>.*` matches invocations with a defined canonical action). One unescaped dot separates operation and action; a literal dot inside either segment is written as `\.` in the shared grammar. Examples: `sap_write.delete_object` and `sap_admin.gcts_*` require a surface serving facade tools (`facade`, `both`, or `hyperfocused`); `update_source` requires a surface serving fine-grained tools (`full` or `both`). Explicit denies are evaluated before read/unknown-operation shortcuts, write enablement, scopes, risk gates, and the connect/disconnect carveout; they return `WRITE_SAFETY_ACTION_DENIED`. Facade and fine-grained MCP tool identities remain distinct: `sap_write.delete_object` does not deny the fine-grained `delete_object` operation when the explicit `full`/`both` surface serves both forms. Startup validates grammar, the static MCP tool/action catalogue, and exact operation membership in the resolved active tool surface. In supported production composition (`createMcpServer`, direct `registerTools`, and HTTP listener startup), a catalogued operation that cannot be served by the active surface fails closed before serving: `delete_object` is invalid for `facade` and `hyperfocused`, `sap_write.delete_object` is invalid for `full`, and both exact forms are valid for `both`. Canonical facade identities are valid for `hyperfocused`; the universal tool name `sap` itself is not a policy operation identity. This is intentionally strict security configuration rather than portable cross-surface no-op configuration. The resolved static policy is also projected into discovery: an operation-only rule omits the exactly named registered tool, exact/prefix action rules remove matching actions from dynamic action enums, and a dynamic tool is omitted when every otherwise advertised action is denied. `gcts_config` uses the same generic action projection as facade tools. This `tools/list` view is only a static startup/embedding-policy discovery projection — not per-request dynamic policy pruning. In hyperfocused mode the same canonical rules prune matching fully qualified entries in the universal `sap` action enum and omit `sap` if every advertised entry is denied. It does not mutate registered handlers or direct-call schemas; a direct call to a hidden operation/action still reaches write-safety enforcement and returns `WRITE_SAFETY_ACTION_DENIED`. In destination/scoped composition this pruning is additional to class, scoped, safe-execute, frozen-source, and destination filtering rather than a replacement. The low-level `writeSafetyServer` wrapper has no tool-surface parameter and does not invent one, so active-surface validation belongs to the supported production registration/server composition boundaries. An embedder intentionally composing that low-level primitive must either use those boundaries or perform equivalent validation against its actual registry. In low-level custom composition, tools registered outside the ADT write-safety wrapper remain outside enforcement and discovery pruning, even when their names collide with catalogued operations.

Session connect/disconnect remains available as transport control-plane infrastructure so operators can establish and clean up read-only HTTP sessions: `sap_admin` actions `connect`/`disconnect` in the canonical facade surface, or fine-grained `sap_connect`/`sap_disconnect` in explicit `full`/`both`. Fine-grained `changeset_*` tools require the explicit `full`/`both` surface and remain write-gated because changesets exist to batch mutations; a stateful HTTP write workflow therefore needs the write opt-in. Denials carry stable `WRITE_SAFETY_*` reason codes and do not echo credentials, source, object names, package names, or transport numbers.

### Local write-safety audit log

Set `--write-safety-audit-log /absolute/path/write-safety.jsonl` (or shared `ADT_WRITE_SAFETY_AUDIT_LOG`) to enable the local JSONL decision sink. It is off by default. The explicit HTTP flag wins over the environment value; empty or relative configured values fail startup. Each line is a `write-safety-audit/v1` event with timestamp, per-tool-call correlation UUID, surface/operation/action, decision and reason, policy version, evaluation point, exact object/package/transport metadata when known, risk/unknown/input flags, and truthful principal metadata when the authenticated transport identity hook provides it. A mere SAP connection username is labeled as connection metadata only when that input actually establishes the connection used by the invocation; ignored or invalid identity values are omitted and never represented as a verified end-user principal.

The sink writes every deny and every mutation-relevant or unknown/ambiguous allow, including distinct effective-transport pre-dispatch decisions. It does not write ordinary unambiguous successful read decisions by default. It never serializes raw tool input, source code, passwords, tokens, headers, URLs, SAP response payloads, or credential material; object/package/transport metadata is retained because it is the audit subject; optional audit string fields are bounded to 256 characters, and empty or overlong values are omitted.

The file is opened synchronously for append, created with owner-only `0600` permissions where supported, opened without following a symlinked final path where the platform supports it, and rejected when it is a FIFO/device or another non-regular target. Missing parent directories are not created. Rotation, retention, backup, and multi-process coordination are operator responsibilities. This is not centralized audit, BTP Audit Log Service, SIEM export, tamper-evident chaining, fsync/power-loss crash durability, or compliance-grade audit. If an allowed mutation cannot be audited, dispatch fails closed; if a deny cannot be audited it remains denied; ordinary reads that are not selected for audit remain available.

A target architecture for future central collection, integrity sealing, retention, and export is documented in [centralized audit pipeline design](../../website/docs/security-audit-pipeline.md). That design does not add any of those capabilities to this HTTP server today.

- **TLS termination.** JWT signature validation does not replace transport encryption. Put a TLS-terminating proxy (traefik, nginx, Cloudflare, ALB) in front of adt-mcp in any network accessible beyond your own laptop.
- **Host header allow-list.** `MCP_ALLOWED_HOSTS` defeats DNS-rebinding. Always set this when binding beyond loopback.
- **CORS allow-list.** Browser clients outside the allow-list are blocked before the MCP transport sees them.
- **Constant-time token comparison.** Bearer tokens are checked with `crypto.timingSafeEqual`.
- **SAP security-session budget.** SAP allows **one security session per user**. Always disconnect (`sap_admin` action `disconnect` in the default facade surface, or fine-grained `sap_disconnect` in `full`/`both`) or let the transport close cleanly — the server will also reap idle sessions after the configured TTL. Session cleanup releases every lock before destroying the SAP session.
- **Credential hygiene.** SAP `baseUrl/username/password` supplied at session-connect time live only in session memory. They are never written to disk and never appear in logs.
- **`proxy` mode.** Only use `TRUST_FORWARDED_AUTH=1` behind a proxy that strips `x-forwarded-*` headers from untrusted input. Otherwise a request with a forged header will be accepted.

## Troubleshooting

| Symptom                                                   | Likely cause / fix                                                                                                                      |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `401 unauthorized` with `WWW-Authenticate: Bearer ...`    | Missing / wrong token. Check `Authorization` header and `MCP_AUTH_TOKEN`.                                                               |
| `401 ... error="insufficient_scope"`                      | JWT is valid but lacks a configured required scope. Re-consent with the missing scope.                                                  |
| `421 Misdirected Request`                                 | `Host` header not in `MCP_ALLOWED_HOSTS`. Add your public hostname (or front with a proxy that rewrites it).                            |
| `CORS` error in browser devtools                          | Origin not in `MCP_CORS_ORIGIN`. Add it explicitly — the allow-list is not `*` by default.                                              |
| Tool call returns `SAP session expired` or similar        | The cached `AdtClient` auth was rejected by SAP. Disconnect, then connect again with the surface-appropriate session-control operation. |
| `adt auth` credentials seem out of sync                   | `adt-mcp-http` doesn't read `~/.adt/auth.json` — credentials flow through session-connect args / the systems registry.                  |
| `EADDRINUSE`                                              | Another process is bound to `--port`. Pick a free one or stop the other service.                                                        |
| Container exits with `fatal: MCP_AUTH_TOKEN ... required` | You set `--auth-mode=bearer` but no token. Provide `MCP_AUTH_TOKEN` or drop the mode flag.                                              |
| Container exits with `fatal: --oauth-issuer ... required` | `--auth-mode=oauth` without an issuer. Set `OAUTH_ISSUER`.                                                                              |

## Related

- Package README: [`packages/adt-mcp/README.md`](../../packages/adt-mcp/README.md)
- Agent guide: [`packages/adt-mcp/AGENTS.md`](../../packages/adt-mcp/AGENTS.md)
- Spec (source of truth): [`openspec/changes/add-mcp-http-transport/`](../../openspec/changes/add-mcp-http-transport/)
