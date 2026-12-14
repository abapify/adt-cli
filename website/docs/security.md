---
title: Security posture
description: Evidence-linked security posture for the abapify CLI, SDK, REST sidecar, and MCP surfaces, including current controls and explicit roadmap gaps.
---

# Security posture

This page is a current-state security review aid for the abapify/adt-cli
repository. It links claims to source, tests, and deployment documentation
where practical. It is **not** an enterprise-readiness, certification,
production-hardening, SAP BTP principal-propagation, or compliance claim.

The platform is pre-1.0 and fast-moving. Pin exact package versions, inspect
the linked evidence at that version, and validate behavior in your own SAP
landscape before relying on it. Release stability, npm provenance,
dependency-review, container-attestation, and container vulnerability-scanning
boundaries are documented in
[release maturity and supply-chain evidence](/release-maturity).

## Surface model

| Surface                        | Current security posture                                                                                                                                                                                                                                                                   | Evidence                                                                                                                                                                                                                                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CLI and TypeScript SDK         | Run with the local operating-system user's authority and the SAP user's authorizations. There is no separate CLI privilege boundary. Local session files are owner-only, but their contents are local filesystem secrets rather than keychain- or HSM-protected secrets.                   | [file storage](https://github.com/abapify/adt-cli/blob/main/packages/adt-auth/src/storage/file-storage.ts), [authentication guide](/getting-started/auth)                                                                                                                                                |
| REST sidecar                   | A broker-mediated integration sidecar with an explicitly enabled bearer-authenticated `/v1` surface. The public contract exposes canonical reads and bounded operational endpoints; it has no ABAP object write endpoints today.                                                           | [REST/OpenAPI page](/rest-api), [OpenAPI source](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/openapi.ts)                                                                                                                                                                        |
| MCP stdio                      | Runs as a local subprocess. Connection parameters are supplied in tool calls by the calling MCP client, and the stdio transport intentionally keeps no cross-call client state; transport security is the local process boundary.                                                          | [MCP overview](/mcp/overview)                                                                                                                                                                                                                                                                            |
| Standalone MCP Streamable HTTP | Requires TLS certificate and key material before startup. Supports operator-selected `none`, bearer-token, trusted-reverse-proxy, and OIDC/JWT authentication modes. Bounds uncompressed JSON request bodies, rejects encoded request bodies, and emits baseline browser/security headers. | [HTTP server](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/http/server.ts), [auth middleware](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/http/auth.ts), [deployment guide](https://github.com/abapify/adt-cli/blob/main/docs/deployment/mcp-http.md) |
| Destination-aware MCP sidecar  | The shared `adt-server` MCP endpoint is optional and, when configured, uses ADT-issued invocation credentials rather than a caller-selectable weaker mode. Scoped execution machinery exists here; it is not the default posture of every standalone MCP deployment.                       | [sidecar MCP runtime](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/mcp-runtime.ts), [server options](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/server.ts)                                                                                             |

## REST controls present today

### Explicit opt-in, fail-closed authentication

In the shipped `adt-server` binary, versioned `/v1` REST routes are disabled
unless a REST bearer token file is configured. When no authorizer exists the
route layer returns 404 rather than silently exposing an unauthenticated API;
when an authorizer exists but the token is missing or wrong it returns 401.
Bearer comparison uses `crypto.timingSafeEqual`.

Enabling REST through that binary also requires separate mounted secret files
for source/document capabilities and page cursors. A missing state secret
fails startup rather than falling back to a process-local or derived secret.

The shared `adt-server` listener is a plain Node HTTP listener and does not
terminate TLS itself. Keep bearer or invocation credentials and capabilities
on loopback or a private service mesh, or put the sidecar behind a correctly
configured TLS-terminating deployment boundary before any non-local exposure.

Liveness, readiness, and OpenAPI document endpoints are intentionally outside
REST bearer authentication as operational infrastructure. The `/mcp` route is
separately authenticated when the optional invocation mode is configured.

Evidence:

- [REST bearer implementation](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/rest-auth.ts)
- [fail-closed runtime wiring](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/rest-runtime.ts)
- [authorization and disabled-route tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/tests/server.test.ts)
- [runtime secret tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/tests/rest-runtime.test.ts)
- [plain HTTP listener construction](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/server.ts)
- [REST route authentication table](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/request-handler.ts)

### Separate credential roles

The sidecar configuration has separate secret files for separate roles. Do
not collapse them into one operational token even though the runtime cannot
prove how you generated the values.

| Secret or credential              | Role                                                                                                         | Boundary                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Broker credential file            | Authenticates the sidecar outbound to the private ADT broker when acquiring or releasing destination leases. | Not accepted as inbound REST authentication.                        |
| REST bearer token file            | Authenticates service callers to `/v1`.                                                                      | Intended only for inbound REST; not used for outbound broker calls. |
| Source/document capability secret | Seals immutable-source and ATC-documentation capabilities.                                                   | Server-side state secret; never a caller credential.                |
| Page-cursor secret                | Signs query-bound pagination cursors.                                                                        | Server-side state secret; separate file from capability state.      |

The broker adapter sends the broker credential only in the
`x-adt-server-token` header to broker-internal endpoints. Destination leases
are server-side implementation details: public REST responses use canonical
objects and capabilities rather than exposing lease or connection material.

Evidence:

- [broker token use and lease flow](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/broker.ts)
- [server-side operations boundary](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/server.ts)
- [REST authentication contract tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/tests/server.test.ts)

### Bounded, canonical reads

REST input and output shapes are strict Zod schemas. The request handler
rejects JSON bodies over 64 KiB. Schemas bound source responses at 2 MiB, ATC
documentation at 1 MiB, upstream search result arrays at 5,000 entries, and
public pages at 200 entries. ATC object selectors are limited to 1,024 objects
and ATC responses to 10,000 findings. Query parameters, path parameters,
object names, package names, cursor lengths, and byte limits have schema-level
bounds.

Object source reads select current or named source by canonical object type
and name; they do not accept a caller-supplied SAP URI. Repository metadata
uses canonical keys and relation metadata rather than letting callers supply
or redeem raw ADT links. Some canonical metadata may still carry repository
relation URI metadata such as
`packageUri`; those values are not bearerless capabilities, and access remains
authenticated and broker-mediated.

Evidence:

- [REST schemas and limits](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/rest-schemas.ts)
- [request-body and handler validation](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/request-handler.ts)
- [canonical/bounded OpenAPI tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/tests/openapi.test.ts)
- [canonical route behavior tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/tests/server.test.ts)

### Opaque capabilities and page cursors

Immutable-source and ATC-documentation capabilities are encrypted with
AES-256-GCM, namespaced, destination-bound, and time-limited by the runtime
service. They embed server-relative ADT paths so callers cannot read or choose
those paths directly; tampered, expired, wrong-destination, malformed, or
oversized values fail closed. The default runtime lifetime is five minutes.

Page cursors are HMAC-SHA256-signed, length-capped, and bound to a query
fingerprint. They carry a pagination key, not an ADT URI, credential, source
body, or SAP response body. Reusing a cursor against a different query fails.

Evidence:

- [sealed capability implementation](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/sealed-capability.ts)
- [source capability validation](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/source-capabilities.ts)
- [ATC documentation capability validation](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/atc-documentation-capabilities.ts)
- [page-cursor implementation](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/page-cursors.ts)
- [capability tamper/expiry tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/tests/source-capabilities.test.ts)

### No REST ABAP object write surface today

The current OpenAPI document has no object create, update, delete,
activation, lock, unlock, or transport-write endpoints. Some reads use POST
because they carry a bounded document or redeem an opaque capability. The
important operational exception is `POST .../atc-runs`: when the configured
broker adapter supports it, that endpoint can start ATC analysis jobs on the
target SAP system. Treat that as an operational action even though it is not
an ABAP object write endpoint.

Evidence:

- [OpenAPI operation inventory](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/openapi.ts)
- [OpenAPI validation tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/tests/openapi.test.ts)
- [REST endpoint explanation](/rest-api)

## MCP controls present today

### HTTP transport and authentication

The standalone Streamable HTTP server refuses to start without TLS
certificate and key material. Certificate and key file paths are trusted
operator-controlled local startup configuration, not requester-controlled
input. Absolute paths are supported, and relative paths — including deliberate
parent-relative paths — resolve from the server process working directory. The
server does **not** sandbox or contain those file reads; filesystem
permissions, container mounts, and the process user are the boundary. Missing,
unreadable, or malformed PEM material fails startup before listener allocation.
Explicit inline certificate/key content retains precedence over the
corresponding file path for embedders.

The server validates the `Host` header against an
allow-list as DNS-rebinding protection, applies an operator-configured CORS
allow-list, and supports these authentication modes:

- `none` — no authentication; appropriate only for loopback or an already
  authenticated private transport. The CLI wrapper warns when this is combined
  with a non-loopback bind address.
- `bearer` — shared bearer token compared in constant time.
- `proxy` — trusts `x-forwarded-user`; safe only when the deployment places
  the server behind a proxy that strips untrusted client-supplied forwarding
  headers.
- `oauth` — validates externally issued OIDC JWTs for issuer, expiry, and
  configured scopes using the issuer JWKS. Audience validation is applied when
  the operator configures the optional audience value; configure it explicitly
  for any non-loopback deployment. The MCP server is a resource server; it
  does not issue OAuth tokens.

Evidence:

- [TLS, host, CORS, and auth pipeline](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/http/server.ts)
- [authentication middleware](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/http/auth.ts)
- [OAuth validator](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/http/oauth.ts)
- [HTTP auth tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/tests/http-auth.test.ts)
- [OAuth tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/tests/http-oauth.test.ts)
- [deployment guide](https://github.com/abapify/adt-cli/blob/main/docs/deployment/mcp-http.md)

### HTTP admission and response-header baseline

The standalone HTTP transport admits uncompressed MCP JSON request bodies up
to 102400 bytes (100 KiB) by default. The cap can be adjusted within a 16 MiB
hard ceiling with precedence explicit embedding `maxRequestBodyBytes` >
`--max-request-body-bytes` > `MCP_MAX_REQUEST_BODY_BYTES` > default; malformed
or out-of-range values fail startup. Bytes
are counted before parsing and as chunked bodies stream. Over-limit requests
receive deterministic JSON 413 responses containing the configured
`maxBytes` but no payload echo. Non-identity content codings receive
deterministic JSON 415 because the implementation does not decompress inbound
bodies and therefore cannot enforce an uncompressed post-decompression size;
empty `Content-Encoding` list members declare no coding and are treated as
uncompressed.
Malformed JSON errors are deterministic and do not reflect parser-controlled
payload fragments. The configurable 100 KiB default is a deliberate pre-1.0
tightening of the previous unconfigurable internal 4 MiB parser cap; large
source writes may need to be split into smaller method/section edits or be
covered by an explicit operator-approved higher cap.

Early admission rejections — streaming or declared over-limit 413 and
non-identity-encoding 415 — are emitted before the request body has been, or
can be, fully consumed. They carry an explicit `Connection: close` header and
the server closes the socket after the response rather than attempting
keep-alive reuse of a connection with an ambiguous unread upload, which a
slow or nonterminating client could otherwise hold open indefinitely. Errors
raised after the body was fully consumed (in-cap JSON parse failures) keep
normal keep-alive semantics.

Responses always include `X-Content-Type-Options: nosniff`,
`X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`,
`Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`,
`Cross-Origin-Opener-Policy: same-origin`, and
`Cross-Origin-Resource-Policy: same-origin`. TLS responses additionally carry
`Strict-Transport-Security: max-age=15552000`; plaintext embedded handlers do
not send HSTS. Although user agents ignore plaintext HSTS, the handler does
not use that behavior to hide deployment ambiguity: HSTS is an origin-wide
HTTPS promise, while an internal plaintext socket cannot prove the public
scheme or other routes behind a TLS-terminating proxy. A proxy that owns the
public HTTPS boundary can add HSTS there. CORP is appropriate for this
non-embedded JSON/SSE API because
it blocks cross-origin `no-cors` embedding while explicit CORS remains the
browser access-control mechanism. These headers apply across success, error,
health, CORS, and session responses without replacing SSE content types or
CORS exposure headers.

Evidence is static, unit, and in-process mock/loopback HTTP coverage only; no
live SAP or BTP validation is claimed. This control is not hosted governance,
per-user quota, central audit, or SAP-bound concurrency control.

Evidence:

- [HTTP pipeline integration](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/http/server.ts)
- [bounded admission implementation](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/http/request-admission.ts)
- [security-header implementation](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/http/security-headers.ts)
- [CLI/env configuration](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/bin/adt-mcp-http.ts)
- [in-memory admission/security regression tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/tests/http-admission-security.test.ts)
- [deployment guide](https://github.com/abapify/adt-cli/blob/main/docs/deployment/mcp-http.md)

### HTTP edge rate limiting

`/mcp` traffic (all methods routed to MCP) is bounded by a per-client-IP
fixed-window (60 second) edge rate limit, defaulting to 600 requests per
minute per client key — matching ARC-1's effective Layer-1 MCP-edge default.
Operators can tune the value with precedence explicit embedding
`mcpHttpRateLimitPerMinute` > `--http-rate-limit-per-minute` >
`MCP_HTTP_RATE_LIMIT_PER_MINUTE` > default; `0` explicitly disables the
limiter and malformed/out-of-range values (including anything above the
1000000 ceiling) fail startup. The limiter is evaluated before authentication
so bearer/OAuth/proxy credential probing is bounded, but after CORS preflight,
Host-header validation, and `/healthz`, so cheap control-plane paths and
non-MCP not-found requests never consume the bucket.

Client keys resist naive address rotation: IPv4 and IPv4-mapped IPv6 forms
share one IPv4 bucket, other IPv6 clients key by their /56 prefix (rotation
inside one end-site allocation shares a bucket; distinct prefixes do not),
and missing/unparseable remote addresses share one `unknown` bucket. By
default only the socket remote address is used and `X-Forwarded-For` is never
trusted implicitly. The explicit `trustProxy` / `--trust-proxy` /
`MCP_TRUST_PROXY` opt-in keys on the leftmost forwarding entry; embedded
handlers honor truthy `MCP_TRUST_PROXY` when the server option is omitted,
while explicit `trustProxy: false` wins over the environment. Forwarded input
fails closed to the socket address on malformed input, and the mode is valid
only behind a proxy that strips client-supplied forwarding headers — it is a
separate network-layer trust decision from `trustForwardedAuth` and neither
implies the other.

Over-limit requests receive deterministic JSON HTTP 429 before authentication
with no payload echo, `Retry-After`, and `RateLimit-Limit` /
`RateLimit-Remaining` / `RateLimit-Reset` headers plus the baseline security
headers. Because the request body may not have been consumed, the 429 uses
the same early-admission connection-close semantics as 413/415 rejections
(`Connection: close` and socket close) rather than leaving an ambiguous
unread upload on a keep-alive socket. In-cap `/mcp` responses carry the same
`RateLimit-*` window state and keep normal keep-alive/SSE semantics.

Evidence is static, unit, and in-process mock/loopback HTTP coverage only; no
live SAP or BTP validation is claimed. The store is in-memory and per-process
with bounded deterministic expiry cleanup. Windows use a monotonic clock and
clamp backwards wall-clock movement so a backward clock step cannot reset an
exhausted allowance early. It reserves one aggregate overflow bucket so
same-window key churn cannot evict and reset established active client
buckets. This control is distinct from the optional per-user tool-call quota
(Layer-2), is not SAP-bound concurrency control (Layer-3), is not a central or
multi-instance global limiter (multi-instance deployments need edge/proxy
coordination), and is not hosted governance or central audit.

Evidence:

- [rate-limit implementation](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/http/rate-limit.ts)
- [HTTP pipeline integration](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/http/server.ts)
- [rate-limit regression tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/tests/http-rate-limit.test.ts)
- [deployment guide](https://github.com/abapify/adt-cli/blob/main/docs/deployment/mcp-http.md)

### Per-user MCP tool-call quota

Streamable HTTP also supports an optional Layer-2 quota for MCP `tools/call`
dispatches. Unlike Layer 1, it is **disabled by default** and is an explicit
multi-user operator decision. A positive `mcpUserRateLimitPerMinute` /
`--user-rate-limit-per-minute` / `MCP_USER_RATE_LIMIT_PER_MINUTE` value grants
each authenticated principal that many tool-call dispatches per fixed 60-second
window, with no cost weighting. Precedence is explicit embedded server option
(including explicit `0`) > CLI flag > environment > disabled default;
malformed, negative, unsafe, or over-ceiling values fail startup.

Quota identity is derived once at MCP session initialization from authentication
evidence already accepted by the transport — trusted proxy `x-forwarded-user`,
OAuth `UserHint.user`, or verified invocation principal — never from tool
arguments or requester-controlled MCP input. The session key remains stable even
if later requests present different credentials. Accepted sessions without a
supported distinct identity (shared bearer, auth mode `none`, or identity-less
accepted credentials) share one explicit anonymous bucket. The canonical
identity tuple is hashed to a fixed-length SHA-256 hex key so raw principal PII
is not retained in the in-memory limiter map and composite key parts cannot
collide by concatenation.

The shared per-handler limiter counts every registered tool-call dispatch
once, including reads, writes, transport/session lifecycle tools, and calls
later denied by write safety or scope. `tools/list`, initialize, health, and
other non-tool methods do not count. Enforcement runs before write-safety
evaluation/audit, destination/scoped admission, counters or one-shot grants,
destination leases, client resolution, and SAP/network I/O. Over-limit output is
an MCP tool error result, not HTTP 429 or a transport/session failure, with only
`error: "rate_limited"`, `retryAfterSeconds`, `limitPerMinute`, and a generic
`message`; it excludes tool arguments, credentials, raw identity, and bucket key
material. Denied calls do not consume downstream write/scope authorization state
and perform no lease or SAP I/O.

Evidence is static, unit, and in-process mock/loopback HTTP coverage only; no
live SAP or BTP validation is claimed. The store is bounded in-memory and
scoped to one HTTP handler, using a reserved overflow bucket so same-window key
churn cannot evict and reset active users. It is not a multi-instance global
fairness mechanism, hosted governance, central audit, or SAP-bound concurrency
control.
The stdio transport is exempt; direct embedded use of `registerTools` remains an
escape hatch without quota semantics.

Evidence:

- [user quota implementation](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/http/user-rate-limit.ts)
- [HTTP pipeline integration](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/http/server.ts)
- [pre-dispatch composition](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/tools/destination-mode.ts)
- [user quota regression tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/tests/user-rate-limit.test.ts)
- [deployment guide](https://github.com/abapify/adt-cli/blob/main/docs/deployment/mcp-http.md#per-user-mcp-tool-call-quota)

### SAP-bound concurrency control

Supported MCP composition enables a separate Layer-3 backend-protection
semaphore by default: **10 concurrent logical SAP operations per MCP server
or HTTP handler**. Unlike the Layer-1 and Layer-2 quotas, this is not a
rejection control. Excess admitted SAP-bound work waits in a FIFO in-memory
queue rather than receiving a rate-limit error.

Operators can tune the positive limit with precedence embedded
`sapMaxConcurrentRequests` > `--sap-max-concurrent-requests` >
`MCP_SAP_MAX_CONCURRENT_REQUESTS` > default `10`. Values must be strict
base-10 safe integers from 1 through 1000; malformed, zero, negative,
fractional, signed, exponent-form, non-finite, unsafe, or over-ceiling values
fail startup. Zero is invalid, so supported MCP composition has no disable
path. Direct embedding or advanced client ownership is the only escape hatch.

`createHttpMcpHandler` creates exactly one semaphore per handler and shares
it across all MCP sessions and all default-created `AdtClient` instances.
`createMcpServer` similarly creates one per embedded/stdio server and passes
it through the default client factory, so parallel stdio or embedded calls
are bounded. Reads, writes, connect/disconnect/session
lifecycle operations, destination/scoped operations using supported or
injected clients, raw `client.fetch`, and typed contract calls count while
SAP-bound. A logical write includes the security-session/CSRF handshake,
bounded handshake failure cleanup, network request, response body/error
consumption, existing bounded-read retry behavior where applicable, and SAML
retry network work; SAML retry cannot recursively deadlock the slot. Local
XML/JSON parsing and response plugins run after slot release. `initialize`,
`tools/list`, health, non-tool methods, local validation failures, and calls
denied before client resolution do not consume SAP concurrency merely through
MCP transport processing. If session close, TTL eviction, or lifecycle cleanup
triggered by those paths performs SAP network work, that lifecycle work still
counts.

Queued waits honor the active execution/destination cancellation signal: if a
deadline aborts before a slot is granted, the queued operation is removed and
no new network work starts. The queue is in-memory per MCP server or HTTP
handler only. Independent servers/handlers in one process and separate
deployment instances do not coordinate globally, so `N` independent limiter
instances can produce up to `N × limit` aggregate concurrency; size each
limiter instance against SAP dialog work processes. ARC-derived guidance is
`floor(0.6 × rdisp/wp_no_dia / N_instances)`, but it is guidance rather than
a guarantee because other consumers share the same SAP pool.

Destination-aware scoped execution keeps its existing admission order: a
one-shot authorization grant is consumed before the tool handler runs, while
SAP queueing begins inside that handler's first adapter operation. A hard
deadline can therefore expire after grant consumption but before a slot is
granted; deployment-owned outcome hooks remain authoritative and no refund or
rate-limit denial is invented.

A custom `clientFactory` replaces the default client construction and must
preserve or inject the shared semaphore itself. Externally constructed
destination clients carry the same embedding ownership responsibility. The
supported signed ADT Server MCP runtime is not manual custom wiring:
`createAdtServerMcpOptions` resolves one semaphore once, injects it into
broker-created destination-context clients, exposes it on
`AdtServerMcpOptions`, and passes the same instance to the embedded HTTP MCP
handler. Manually constructed/custom destination registries are not silently
upgraded. Direct `registerTools` composition is an advanced escape hatch and
does not silently acquire semaphore semantics.

Evidence is static, deterministic unit, in-memory MCP composition, controlled
adapter fake-fetch/deferred, and loopback HTTP coverage only; no live SAP or
BTP validation is claimed. SAP `Retry-After` support is deliberately narrow:
typed contract GET/HEAD reads created through `createAdtClient` may make at
most one automatic transient retry after SAP 429/503, with RFC 7231
delta-seconds or HTTP-date `Retry-After` clamped to 5 seconds. Raw
`client.fetch` does not retry unless explicitly opted in for a proven
idempotent read. Writes, lock/unlock/activation, security-session/CSRF
handshakes, action-style GETs, mutation-shaped gCTS pull/push/branch-switch
GETs, other statuses, and network failures are outside the automatic
typed-read retry. SAML re-authentication neither resets nor adds to the
one-retry budget; if SAML re-authentication separately re-dispatches the
logical request, total network attempts can exceed two even though transient
retries remain capped at one. The pre-existing `readTextBounded` API remains an explicit
opt-in for its broader bounded transient-read policy. This still does not
add circuit breakers, cost weighting, or a distributed/global limiter.

Evidence:

- [FIFO semaphore implementation](https://github.com/abapify/adt-cli/blob/main/packages/adt-client/src/utils/semaphore.ts)
- [adapter integration](https://github.com/abapify/adt-cli/blob/main/packages/adt-client/src/adapter.ts)
- [MCP concurrency configuration](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/sap-concurrency.ts)
- [HTTP composition integration](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/http/server.ts)
- [adapter concurrency regression tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-client/tests/adapter-sap-concurrency.test.ts)
- [MCP concurrency regression tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/tests/sap-concurrency.test.ts)
- [ADT Server destination runtime wiring](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/mcp-runtime.ts)
- [ADT Server concurrency regression tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/tests/server-mcp-concurrency.test.ts)
- [deployment guide](https://github.com/abapify/adt-cli/blob/main/docs/deployment/mcp-http.md#sap-bound-concurrency-control)

### Destination-aware scoped execution

The MCP package contains a server-enforced operation catalogue that classifies
every registered tool as `server`, `read`, `safe_execute`, or `write`.
Unknown or ambiguous operations fail closed as `write`. In destination-aware
mode, trusted access is derived server-side from invocation claims; write
access is never inferred from read access.

The shared `adt-server` MCP endpoint is fail-closed unless complete invocation
configuration is present. It verifies ADT-issued ES256 invocation credentials
using mounted public-key material; the sidecar does not need the issuing
private key. Scoped invocation policies can bind exact destinations, systems,
resources, tool names, operation class, execution identifiers, and maximum
tool-call counts. ATC and AUnit `safe_execute` policies additionally carry
limits such as duration, result size, findings, objects, packages, variants,
test classes, or coverage shape.

`safe_execute` is not enabled merely because invocation mode exists. The
runtime requires `ADT_SERVER_MCP_SAFE_EXECUTE_ENABLED=true` plus
deployment-owned atomic authorization-consumption and terminal-outcome hooks;
missing hooks abort startup. The provided runtime deadline aborts SAP HTTP work
in the execution context and waits for settlement rather than returning while
work continues.

Evidence:

- [operation catalogue](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/tools/scope-catalogue.ts)
- [invocation credential verifier and policy parsers](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/http/invocation.ts)
- [sidecar MCP runtime](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/mcp-runtime.ts)
- [execution hook types](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/types.ts)
- [scope-enforcement tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/tests/scope-enforcement.test.ts)
- [safe-execute enforcement tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/tests/safe-execute-enforcement.test.ts)
- [invocation auth tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/tests/http-invocation-auth.test.ts)

This machinery is real, but it is scoped to the destination-aware invocation
deployment. It should not be read as a default central write gateway for every
CLI, SDK, stdio MCP, or standalone HTTP MCP execution path.

## Shared write-safety policy enforcement

The repository now has a shared `write-safety-policy/v1` contract and a pure
write-safety evaluator in `@abapify/adt-services`. The evaluator uses exact
surface/operation/action inventory bindings, explicit risk gates, object type,
package, and transport scopes, documented input effects, and fail-closed
unknown-operation modes. The default `deny-unless-read-shaped` mode still
allows an unknown command whose name is positively read-shaped without
inspecting its handler; set the surface-specific unknown-operation control to
`deny` when every unknown command must be denied. It is a policy decision
layer, not SAP authorization. The optional local audit sink described below is
separate evidence capture around those decisions, not a centralized audit
pipeline.

Operators can add exact deny rules through `denyActions`. Rules are
case-sensitive and deterministic: `<operation>` denies that exact surface
operation regardless of action; `<operation>.<action>` denies one canonical
action; `<operation>.<prefix>*` is a prefix wildcard only in the action
segment. `<operation>.*` is legal for invocations that have a canonical action;
no action-qualified rule matches when the canonical action is undefined. Rules
do not include a surface qualifier; MCP and CLI use separate surface-specific
configuration. A shared policy reused across surfaces keeps the same exact
operation/action grammar and matching semantics, but surface-specific startup
validation still decides whether that exact identity can be configured for the
active surface. Facade and fine-grained MCP tool
identities remain distinct: `sap_write.delete_object` does not deny the
fine-grained `delete_object` operation when the explicit `full`/`both` surface
serves both forms. CLI operations are command paths, so internal spaces are
significant and allowed (for example `source put`). One unescaped dot separates
operation and action; a literal dot inside either segment is written as `\.`,
so a dotted SDK operation such as `CheckinService.checkin` is targeted as
`CheckinService\.checkin`. MCP examples are `sap_write.delete_object` and
`sap_admin.gcts_*` for `facade`/`both`/`hyperfocused`, or `update_source` for `full`/`both`.
Wildcards in the operation segment,
non-final or multiple wildcards, extra unescaped dot separators, invalid
backslash escapes, and empty entries or segments are startup/configuration
errors rather than being ignored. Matching explicit denies win over reads, unknown
read-shaped allows, write enablement, risk gates, scopes, and the MCP session
connect/disconnect control-plane carveout, and use
`WRITE_SAFETY_ACTION_DENIED`.

MCP validates these rules at startup against its static catalogue. The
operation must be catalogued, action-qualified rules require a dynamic-action
tool, and exact or prefix actions must match declared actions; CLI validation
uses the shared grammar only because the CLI command inventory is sparse.
Supported production MCP composition (`createMcpServer`, direct
`registerTools`, and HTTP listener startup) additionally validates exact
operation membership in the resolved active tool surface before serving. A
catalogued operation unserved by that surface is a fail-closed configuration
error, not a portable discovery no-op: `delete_object` is invalid for
`facade` and `hyperfocused`, `sap_write.delete_object` is invalid for `full`, and both exact
forms are valid for `both`. Canonical facade identities are valid for `hyperfocused`; the universal `sap` tool name is not a policy operation identity. MCP uses `MCP_WRITE_SAFETY_DENY_ACTIONS`; the CLI
uses `ADT_WRITE_SAFETY_DENY_ACTIONS` or `writeSafety.denyActions`, with the
environment list overriding the file list.

For MCP, the resolved static startup/embedding policy is also projected into
`tools/list` discovery. An operation-only rule omits the exactly named
registered tool. Exact and prefix action rules remove matching entries from a
dynamic action enum, and the whole dynamic tool is omitted when every
otherwise advertised action is denied. `gcts_config` uses the same generic
action projection as the facade tools. In destination/scoped composition this
pruning is additional to class, scoped, safe-execute, frozen-source, and
destination filtering rather than a replacement. Discovery is not enforcement
and is not a per-request dynamic policy: registered
handlers and direct-call schemas are not mutated, so a direct call to a hidden
operation or action still reaches write-safety enforcement and returns
`WRITE_SAFETY_ACTION_DENIED`. In hyperfocused mode the projection removes matching fully qualified entries from the universal `sap` enum and omits `sap` when every advertised entry is denied.

The low-level `writeSafetyServer` wrapper has no tool-surface parameter and
does not invent one. Active-surface validation therefore belongs to the
supported production registration/server composition boundaries; an embedder
intentionally composing the low-level primitive must use those boundaries or
perform equivalent validation against its actual registry. In low-level custom
composition, tools registered outside the ADT write-safety wrapper are outside
that enforcement boundary and remain visible unchanged, even if their names
collide with catalogued operations.

MCP tool registration is wrapped in that evaluator by default. MCP's default
posture is read-only unless the operator explicitly sets MCP write-safety
controls such as `MCP_WRITE_SAFETY_ALLOW_WRITES=1`; activation, destructive
delete, transport mutation, and external side effects have separate gates.
This MCP enforcement is independent of the destination-aware scoped-execution
machinery above.

The CLI also evaluates the same shared evaluator in one central Commander
pre-action boundary, but CLI enforcement is opt-in so the interactive CLI does
not become read-only by default. It activates only when one of the documented
CLI policy variables or an executable CLI config `writeSafety` object is
present; `ADT_WRITE_SAFETY_AUDIT_LOG` is audit-only and does not activate
policy enforcement. Policy environment values use the CLI `ADT_WRITE_SAFETY_*`
namespace rather than the MCP names. File policy support is currently bounded to the executable
command-plugin config formats (`adt.config.ts`, `adt.config.js`, and
`adt.config.mjs`); separate YAML/JSON configuration surfaces are not CLI
write-safety inputs in this implementation. A missing explicit config or an
unimportable discovered config fails closed instead of silently disabling
enforcement.

CLI extraction is deliberately conservative: canonical command paths and exact
mixed-action bindings are used where present; object, package, transport, and
boolean input-effect context is copied only when it is an exact parsed input.
Loose search filters, unrecognized type hints, SAP-derived package membership,
and URI-decoupled type metadata are omitted so scoped policies fail closed.
Typed checkout commands pass their advertised object type as an exact selector.
Transport scope is hierarchy-aware at the two enforcement points implemented
today: the supplied transport/task input is evaluated before dispatch, and a
different parent correlation returned during SAP lock handling is evaluated
again when it appears as the effective `corrNr` on a mutation request before
that request is sent. Denials use stable shared reason codes without echoing
object names, package names, transport numbers, source content, or positional
values.

The CLI boundary is not a complete plugin sandbox. Dynamic plugin modules are
still loaded before command execution and arbitrary downstream plugin behavior
is controlled only to the extent that the executing canonical command path has
an exact inventory binding; otherwise shared unknown-operation semantics apply.
Generic `fetch`, `repl`, and `proxy` commands remain dynamic/external-risk
operations and are not downgraded by parsing URLs, methods, or interactive
input. Direct SDK/service calls outside the CLI do not automatically pass
through this CLI boundary.

### Explicit SDK/service enforcement boundary

`@abapify/adt-services` exposes `runWriteSafetySdkOperation` as an explicit
opt-in boundary for trusted programmatic callers. The caller supplies a
write-safety policy and exact `sdk` invocation metadata for real public
service/SDK operations, plus optional audit runtime metadata. The helper uses
the same shared evaluator and audit loop as the adapters. A denied mutation is
rejected before the protected callback is invoked; an audit failure for a
selected allow also prevents invocation. Allowed work runs inside the shared
AsyncLocalStorage runtime scope, so a mutation request using the shared ADT
HTTP path is still re-evaluated with its effective `corrNr` immediately before
dispatch.

This is deliberately not ambient SDK protection. Importing
`@abapify/adt-services`, constructing a client directly, or calling a service
outside the helper does not activate a policy. The exact invocation metadata is
part of the trusted-caller contract, and code using embedding-supplied clients
or transports that bypass the shared ADT hook remains outside the effective
transport seam. Non-HTTP in-process mutations are likewise outside the
pre-dispatch hook even when they occur inside a callback.

Nested activation is fail-loud. If CLI or MCP has already activated a
write-safety runtime context, calling the SDK helper inside that execution is
rejected rather than replacing the operator-selected adapter policy with a
more permissive embedding policy. The implementation does not claim an
automatic conjunctive merge of unrelated policy, invocation, and audit
contexts. Code composing operations inside an adapter-enforced execution must
rely on the outer boundary or move explicit enforcement outside it.

Plugin behavior follows the same honest boundary model. First-party or
configuration-loaded plugin operations reached through CLI/MCP remain governed
by those adapter boundaries. Direct programmatic plugin or embedding code may
use `runWriteSafetySdkOperation` around exact shared service invocations.
Unwrapped plugin internals are not sandboxed merely because the same plugin can
also expose an enforced CLI command or MCP tool.

The inventory now binds verified public SDK members for the object operations
in this slice, including `createAdtObject`, `deleteAdtObjectTyped`,
`deleteAdtObjectByUri`, and `cloneAdtObject`, alongside already bound service
members such as `CheckinService.checkin`, `ImportService.importObject`, and
`CtsTransportLifecycleService.delete`. Unverified public members are not
claimed as covered; they remain subject to unknown-operation semantics until
exact source-backed bindings are added.

Future REST writes are contractually predefined but intentionally not
implemented here. Before any REST object write, activation, lock, unlock, or
transport-mutation endpoint is added, that endpoint must have exact
`surface: 'rest'` operation metadata and inventory evidence, server-owned
write-policy resolution, initial audit/enforcement before SAP mutation
dispatch, runtime activation for effective-correlation re-evaluation, and
bounded denial/audit-failure responses. REST bearer authentication proves
caller authentication only; it is not write authorization, and future REST
write posture must not accidentally inherit CLI opt-in environment variables.

### Local write-safety audit events

The shared `write-safety-audit/v1` sink is **disabled by default** and writes
one bounded JSON object per line to a local file. CLI and MCP both use
`ADT_WRITE_SAFETY_AUDIT_LOG`; the value must be an absolute file path. MCP
embedding options and the HTTP `--write-safety-audit-log` flag explicitly
override that environment value when supplied. Empty, whitespace-only, or
relative configured values fail fast. Setting the audit variable does not by
itself activate the opt-in CLI write-policy evaluator; CLI policy still comes
from the documented CLI write-safety policy configuration.

Events contain the schema version, timestamp, per-invocation UUID correlation
id, surface (`cli` or `mcp` through the adapters, and `sdk` when the explicit
programmatic helper supplies audit metadata; `rest` is retained in the contract
for the future contract-defined surface), operation, optional action,
allow/deny decision, reason code/reason, policy version, evaluation point
(`surface` or `effective-transport`), exact object/package/transport metadata
when known, inventory entry id, effective risk classes,
unknown/input-dependent/mutation suppression flags, and truthful principal
metadata when genuinely known. MCP
records trusted transport identity only when the existing request-identity
hook provides it. A connection username is labeled as `connection-username`
only when that input actually establishes the connection used by the
invocation; ignored per-tool HTTP session credentials, undeclared fields, and
empty or overlong identity values are omitted. Connection usernames are never
represented as verified end-user principals. CLI principal metadata is
currently omitted because this slice does not establish a trusted CLI end-user
identity boundary.

The sink records every deny and every allow that is mutation-relevant or
unknown/ambiguous (non-read effective risk, unknown operation, input-dependent
behavior, or mutation suppression). Ordinary unambiguous successful read-only
decisions are not written by default. Initial surface decisions and distinct
effective/pre-dispatch transport decisions share the invocation correlation id
but are separate events. A new UUID is generated for each CLI command or MCP
tool invocation, not once per process.

Redaction is by construction rather than post-processing: raw invocation input
objects, source code, passwords, tokens, authorization headers, URLs, SAP
response payloads, and credential material are never copied into the event.
Object, package, and transport values may appear because they are the audited
policy subject. Optional audit string fields are bounded to 256 characters;
empty or overlong values are omitted rather than written as unbounded metadata.

When the platform supports it, a newly created file uses owner-only `0600`
permissions and the final audit path is opened without following symlinks.
FIFOs, devices, and other non-regular targets are rejected instead of blocking
or consuming the enforcement boundary. The sink does not create missing parent
directories. Rotation, retention, multi-process coordination, backup, and
filesystem permissions after creation are operator responsibilities. A partial
failed append is truncated back best-effort for the single-process local sink,
but the implementation does not claim atomic cross-process appends,
fsync/power-loss crash durability, tamper evidence, centralized collection,
SIEM export, SAP BTP Audit Log Service integration, or compliance-grade audit.

Audit failure semantics are deliberate: failure to write a required event for
an allowed mutation fails closed before mutation dispatch; failure to write a
deny event never converts that deny into an allow; and ordinary unambiguous
read-only operations remain available because they are not selected for audit.
Audit diagnostics use stderr or bounded error payloads, never stdout.

A target architecture for central collection, correlation, integrity sealing,
retention, SIEM/export, privacy, and validation boundaries is documented in
[centralized audit pipeline design](/security-audit-pipeline). That page is a
design boundary only: it does not change the implemented behavior described
here or imply that the future pipeline already exists.

Evidence:

- [shared policy contract and evaluator](https://github.com/abapify/adt-cli/blob/main/packages/adt-services/src/write-safety/policy.ts)
- [write-safety inventory matching](https://github.com/abapify/adt-cli/blob/main/packages/adt-services/src/write-safety/policy-inventory.ts)
- [explicit SDK/service enforcement boundary](https://github.com/abapify/adt-cli/blob/main/packages/adt-services/src/write-safety/enforcement.ts)
- [SDK/service enforcement tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-services/src/write-safety/enforcement.test.ts)
- [MCP write-safety configuration](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/write-safety-config.ts)
- [MCP invocation adapter](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/tools/write-safety.ts)
- [CLI write-safety boundary and adapter](https://github.com/abapify/adt-cli/blob/main/packages/adt-cli/src/lib/write-safety.ts)
- [CLI write-safety configuration](https://github.com/abapify/adt-cli/blob/main/packages/adt-cli/src/lib/write-safety-config.ts)
- [CLI write-safety tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-cli/src/lib/write-safety.test.ts)
- [shared audit contract, selection, and sink tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-services/src/write-safety/audit.test.ts)
- [MCP audit wrapper tests](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/tests/write-safety-audit.test.ts)

## Local secret-handling guidance

- Treat `~/.adt/` like `~/.ssh/`. Session storage specifies mode `0600` for
  session files and mode `0700` when creating the session directory, but
  cookies and basic-auth credentials can still be present as local filesystem
  secrets for refresh and reuse. They are not encrypted by an OS keychain,
  TPM, or HSM; verify permissions on any pre-existing files.
- Prefer hidden interactive credential prompts or CI secret injection. Do not
  place passwords in shell arguments, shell history, tickets, chat, or
  repository files.
- Treat downloaded SAP BTP service-key JSON as a secret. Store it outside the
  repository, restrict file permissions, and rotate it if exposed.
- Use separate operating-system users or machines for mutually untrusted work.
  File permissions help only within that OS trust boundary; use full-disk
  encryption and normal endpoint controls for data at rest.
- For MCP HTTP multi-system configuration, keep only `baseUrl` and `client` in
  disk configuration. The loader drops `username` and `password` with a
  warning; supply credentials at runtime through the surface-appropriate
  session-connect operation (`sap_admin` action `connect` in the default
  facade surface, or fine-grained `sap_connect` in `full`/`both`) or a
  controlled secrets injector.
- For `adt-server`, mount broker, REST bearer, capability, and cursor secrets
  as separate files with owner-only permissions. Rotate them independently and
  never reuse the outbound broker credential as the inbound REST bearer token.
- Protect MCP TLS private keys the same way. The deployment documentation uses
  read-only mounts and non-root container execution examples.

Evidence:

- [owner-only CLI session storage](https://github.com/abapify/adt-cli/blob/main/packages/adt-auth/src/storage/file-storage.ts)
- [hidden password prompts](https://github.com/abapify/adt-cli/blob/main/packages/adt-cli/src/lib/commands/auth/login.ts)
- [credential-dropping multi-system loader](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/http/multi-system.ts)
- [authentication guide](/getting-started/auth)
- [REST local secret setup](/rest-api)
- [MCP deployment guide](https://github.com/abapify/adt-cli/blob/main/docs/deployment/mcp-http.md)

## Logging, audit, and deployment evidence

Current repository evidence is operational rather than compliance-grade:

- MCP HTTP logs session lifecycle and server errors to operator output; this
  is not a centralized or tamper-evident audit trail. The optional write-safety
  JSONL sink above is local structured decision evidence only and has the same
  non-centralized, non-tamper-evident boundary. A future centralized pipeline
  design is documented separately, but no central collector, exporter, SIEM
  adapter, WORM backend, or SAP BTP audit adapter is implemented by that
  design slice.
- The sidecar reports bounded operation outcome metadata to its broker when
  releasing leases, and the scoped-execution API exposes deployment-owned
  authorization/outcome hooks. Persistence, retention, integrity, review, and
  SIEM integration are deployment responsibilities and are not proven by this
  repository today.
- Readiness probing is bounded and reports only a safe failure classification
  to deployment diagnostics rather than probe error details.
- Deployment documentation covers local and operator-managed HTTP MCP use,
  mandatory TLS, loopback exposure, Docker/compose examples, reverse-proxy
  trust assumptions, and multi-system credential handling. It does not by
  itself prove an enterprise production deployment.

Evidence:

- [lease outcome reporting](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/broker.ts)
- [readiness failure handling](https://github.com/abapify/adt-cli/blob/main/packages/adt-server/src/server.ts)
- [MCP HTTP server logging pipeline](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/src/lib/http/server.ts)
- [deployment guide](https://github.com/abapify/adt-cli/blob/main/docs/deployment/mcp-http.md)

## Current gaps and roadmap boundaries

These are explicit parity and roadmap gaps, not hidden weaknesses. Design
around them today rather than assuming undocumented controls exist.

1. **No complete cross-surface write-policy control plane yet.** A centralized
   shared write-policy evaluator exists, MCP tool registration enforces it by
   default, the CLI enforces it when explicitly configured, and trusted
   programmatic callers can explicitly opt into the SDK/service helper. Direct
   SDK/service callers that do not opt in, arbitrary unwrapped plugin internals,
   embedding-supplied bypass transports, non-HTTP in-process mutations, and
   future REST write behavior do not flow through one universal control plane.
2. **No ARC-style hosted operator control plane yet.** The shared evaluator
   can express write/risk gates plus object, package, and transport scopes, and
   MCP tool registration applies it across the registered tool surface. There
   is still no ARC-1-style hosted governance layer combining server ceilings,
   identity-aware user role scopes, centrally governed per-user quota policy,
   dynamic tool pruning, centralized audit, and validated BTP operation. The
   HTTP MCP transport now has an optional local per-HTTP-handler per-principal
   tool-call quota, but it is disabled by default and is not a hosted or
   multi-instance governance control. Existing OAuth and
   destination-aware scoped-invocation machinery is narrower and
   deployment-specific. A [proposed control-plane design](/security-control-plane)
   now defines the future parity boundary, but it does not implement or
   validate hosted governance.
3. **No validated BTP principal-propagation or enterprise deployment proof.**
   Service-key authentication and BTP-related test evidence exist, but the
   repository does not yet prove a Destination Service / Cloud Connector /
   XSUAA deployment that propagates end-user principals into SAP under
   enterprise acceptance criteria.
4. **No centralized, tamper-evident, production, or compliance audit claim.**
   A local write-safety JSONL sink exists when explicitly configured. The
   [centralized audit pipeline design](/security-audit-pipeline) now defines a
   target architecture and validation boundaries, but there is still no
   implemented central collector or exporter, tamper-evident chaining,
   retention-managed deployment, SIEM adapter, validated SAP BTP Audit Log
   Service adapter, production operating evidence, certification, or legal
   compliance claim to cite here.
5. **CLI write safety is opt-in and bounded.** Without an
   `ADT_WRITE_SAFETY_*` value or `writeSafety` object, interactive CLI behavior
   remains unchanged; an unimportable discovered config fails closed. Even
   when configured, exact inventory coverage applies only to known canonical
   command paths, unknown plugin commands use unknown-operation semantics, and
   the pre-action hook is not a sandbox for dynamic plugin module loading or
   arbitrary downstream plugin behavior.
6. **No full REST write gateway or complete TUI claim.** REST object writes
   are intentionally absent today. Their future contract is predefined above —
   exact `rest` inventory identities, server-owned policy enforcement, audit,
   effective-correlation runtime activation, and authentication separate from
   write authorization — but no REST write endpoint exists yet. The TUI remains
   an emerging read-only exploration surface.

The public [comparison page](/comparison) tracks these product-parity themes
against ARC-1 conceptually. Follow repository changelog entries, tests, and
future specification changes for concrete delivery evidence; this page does
not invent dates or timelines.

## Practical reviewer checklist

Before approving a deployment:

1. Pin exact package versions and re-read the linked source and tests at those
   versions.
2. Decide which surface you are approving: local CLI/SDK, stdio MCP,
   standalone HTTP MCP, REST sidecar, or destination-aware invocation MCP.
   Their trust boundaries differ.
3. Keep unauthenticated MCP bound to loopback or place it behind an
   authenticated private transport. Prefer bearer or OIDC for direct remote
   access; configure an explicit OIDC audience, and use proxy trust only
   behind a correctly configured proxy.
4. Treat the broker, sidecar host, secret files, and TLS keys as trusted
   security infrastructure. Restrict network and filesystem access accordingly.
5. Exercise write and operational actions only in a disposable SAP system
   first, and remember that SAP authorization remains the final system-side
   gate.
6. Require separate landscape evidence for BTP, principal propagation,
   production audit, high availability, network segmentation, backup, and
   incident-response requirements. None is claimed as validated here.
