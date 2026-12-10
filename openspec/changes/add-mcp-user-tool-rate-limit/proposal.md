# Add per-user MCP tool-call quota controls

## Why

The Layer-1 MCP HTTP edge limiter bounds requests per client IP before
authentication, but it cannot provide fairness between authenticated
principals sharing one proxy address, nor can it distinguish bearer/no-auth
deployments truthfully. ARC-1 documents a separate Layer-2 per-user MCP
tool-call quota whose adoption-safe default is disabled. This change adds the
same optional control to the adt-cli MCP Streamable HTTP composition without
weakening request admission, authentication, write safety, destination/scoped
execution, session identity binding, or the Layer-1 edge limiter.

## What changes

- Add an optional fixed-window (60 second) per-principal MCP tool-call quota,
  default `0` (disabled), with precedence explicit embedded server option
  `mcpUserRateLimitPerMinute` (including explicit `0`) >
  `--user-rate-limit-per-minute` > `MCP_USER_RATE_LIMIT_PER_MINUTE` > default.
- Validate values as strict base-10 safe integers from 0 through 1000000;
  malformed, signed, fractional, exponent-form, negative, non-finite, unsafe,
  or over-ceiling values fail startup fast.
- Share one in-memory fixed-window limiter across all HTTP MCP sessions owned
  by one server handler/process. Memory is bounded, expiry-bounded, and uses
  the existing Layer-1 generic fixed-window machinery; key churn must not
  evict and reset established active user allowances. Multi-instance global
  fairness is explicitly not provided.
- Derive the quota identity once during MCP session initialization from
  already-authenticated transport evidence: proxy `x-forwarded-user`, OAuth
  `UserHint.user`, or invocation principal. Bearer mode, auth mode `none`, and
  accepted identity-less credentials share one explicit anonymous bucket.
  Stdio has no authenticated transport identity and is exempt; direct
  `registerTools` composition does not silently acquire quota semantics.
- Encode identity kind/value as a canonical JSON tuple and store only a
  fixed-length SHA-256 digest as the bucket key. Raw principals/PII are not
  stored in the limiter map and neither raw identity nor digest appears in
  tool-error responses.
- Keep the derived key stable for the MCP session lifetime even if later
  requests present different credentials; this intentionally prevents session
  handoff from resetting quota and does not weaken destination-mode session
  identity mismatch checks.
- Enforce once at the top of every admitted MCP `tools/call` dispatch, before
  write-safety evaluation/audit, destination/scoped admission, counters,
  one-shot grant consumption, destination lease lookup/creation, client
  resolution, and SAP/network I/O. Reads, writes, transport/session lifecycle
  tools, and calls later denied by write safety or scope count once;
  `tools/list`, initialize, health, and non-tool JSON-RPC methods do not.
- Return over-limit calls as MCP tool error results (not HTTP 429 and not a
  transport/session failure) whose text is deterministic JSON with exactly the
  semantic fields `error: "rate_limited"`, `retryAfterSeconds`,
  `limitPerMinute`, and `message`, with no tool arguments, credentials,
  source payload, raw user key, or key digest.
- Reuse or extract the existing generic fixed-window limiter without changing
  Layer-1 behavior or tests. Cost weighting is out of scope: every admitted
  tool-call dispatch costs one.

## Impact

- **Affected package**: `packages/adt-mcp` implementation, tests, README, HTTP
  CLI usage; deployment/env/compose examples; website security and ARC
  comparison wording.
- **Compatibility**: additive pre-1.0 optional control, disabled by default.
  Typical multi-user enablement is an operator decision. No behavior change or
  per-key bookkeeping occurs when disabled.
- **Security boundaries**: no hosted multi-tenant governance, central audit,
  global multi-instance fairness, SAP-bound concurrency control, cost
  weighting, or live SAP/BTP validation is claimed. Evidence is static,
  in-memory, mock, and loopback coverage only.
- **Rollback**: remove the additive option/flag/env configuration; because
  the default is disabled, absence of the new configuration restores prior
  behavior.
