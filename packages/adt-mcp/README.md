# @abapify/adt-mcp

[![npm](https://img.shields.io/npm/v/%40abapify%2Fadt-mcp)](https://www.npmjs.com/package/@abapify/adt-mcp)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/abapify/adt-cli/blob/main/LICENSE)

MCP server for SAP ADT operations – exposes adt-cli features as MCP tools.

## Install

```bash
npm install -g @abapify/adt-mcp
```

## Usage

For VS Code (`.vscode/mcp.json`):

```json
{
  "servers": {
    "adt": {
      "type": "stdio",
      "command": "npx",
      "args": ["@abapify/adt-mcp"]
    }
  }
}
```

For Claude Desktop / Cursor / Windsurf (`mcpServers` format):

```json
{
  "mcpServers": {
    "adt": {
      "command": "npx",
      "args": ["@abapify/adt-mcp"]
    }
  }
}
```

For a shared, session-aware server run `adt-mcp-http` (Streamable HTTP). See [MCP setup](https://adt-cli.netlify.app/getting-started/mcp-setup) for client-specific configuration details. The HTTP transport bounds uncompressed MCP JSON request bodies to 102400 bytes (100 KiB) by default; embedded servers can set the `maxRequestBodyBytes` server option, while the standalone binary accepts `--max-request-body-bytes` or `MCP_MAX_REQUEST_BODY_BYTES` within the 16 MiB ceiling. Non-identity request content encodings are rejected with 415. The 100 KiB default deliberately tightens the previous unconfigurable internal 4 MiB parser cap (a pre-1.0 breaking behavior change): large source writes may need to be split into smaller method/section edits or be covered by an explicit operator-approved higher cap. Early admission rejections (413/415) close the connection with an explicit `Connection: close` response rather than reusing a keep-alive connection whose unread upload is ambiguous; fully-consumed in-cap JSON parse errors keep normal keep-alive semantics. The transport also applies a per-client-IP fixed-window (60 second) edge rate limit to `/mcp` traffic, 600 requests per minute by default, evaluated before authentication so credential probing is bounded. Embedded servers can set the `mcpHttpRateLimitPerMinute` server option (0 disables); the standalone binary accepts `--http-rate-limit-per-minute` or `MCP_HTTP_RATE_LIMIT_PER_MINUTE` up to the 1000000 ceiling. Client keys resist naive address rotation: IPv4 and IPv4-mapped IPv6 forms share one bucket, other IPv6 clients key by their /56 prefix. The socket remote address is the only default source — `X-Forwarded-For` is never trusted implicitly; the explicit `--trust-proxy` / `MCP_TRUST_PROXY` / `trustProxy` opt-in is valid only behind a proxy that strips client-supplied forwarding headers and is independent of `--trust-forwarded-auth`. Embedded handlers honor truthy `MCP_TRUST_PROXY` when `trustProxy` is omitted, while explicit `trustProxy: false` wins over the environment. Rate-limit windows use a monotonic clock and clamp backwards wall-clock movement so a backward clock step cannot reset an exhausted allowance early. Over-limit requests receive a deterministic JSON 429 with `Retry-After` and `RateLimit-*` headers using the same connection-close semantics as early admission rejections. This is a per-process edge control only — with a bounded store whose reserved overflow bucket prevents same-window key churn from evicting and resetting established client buckets — not itself the optional per-user quota, not a multi-instance global limit, and not SAP-bound concurrency control. See `docs/deployment/mcp-http.md` for exact precedence, failure, connection, and security-header behavior.

HTTP deployments can additionally opt into the separate Layer-2 per-authenticated-principal MCP tool-call quota. It is disabled by default (`mcpUserRateLimitPerMinute: 0`); a positive value applies one fixed 60-second allowance to every registered `tools/call` dispatch, before write-safety/scope admission, leases, client resolution, and SAP/network I/O. Embedded servers can set the `mcpUserRateLimitPerMinute` option, while the standalone binary accepts `--user-rate-limit-per-minute` or `MCP_USER_RATE_LIMIT_PER_MINUTE` up to the 1000000 ceiling; malformed values fail startup. Trusted proxy user, accepted OAuth user, or verified invocation-principal evidence is captured once at session initialization and hashed into a canonical SHA-256 bucket key. Shared bearer, no-auth, or accepted identity-less sessions share one explicit anonymous bucket. The limiter is shared across HTTP MCP sessions in one server process/handler and is bounded in-memory per-process only — not a multi-instance global fairness control. Stdio is exempt, and direct embedded `registerTools` use remains an escape hatch without quota semantics. Denial is an MCP tool error result (`error: "rate_limited"`), not HTTP 429 or a session failure.

## Tool surface selection

The default production surface is the canonical intent-based facade: `sap_admin`, `sap_read`, `sap_search`, `sap_navigate`, `sap_quality`, `sap_activate`, `sap_write`, and `sap_transport`. This is a pre-1.0 breaking default-surface migration: **no fine-grained capability is removed**, but clients that rely on fine-grained tool names without configuring a surface must explicitly opt into the advanced surface.

- `MCP_TOOL_SURFACE=facade` (default): only the canonical intent facade tools.
- `MCP_TOOL_SURFACE=full`: explicit advanced escape hatch — fine-grained tools only.
- `MCP_TOOL_SURFACE=both`: explicit transitional/debug surface — fine-grained tools plus the facade tools.

`adt-mcp-http` also accepts `--tool-surface full|facade|both`. Explicit server options (the CLI flag or the `toolSurface` server option) win over `MCP_TOOL_SURFACE`. Invalid values fail startup.

For a stdio client that still requires exact fine-grained tool names, configure the advanced surface explicitly:

```json
{
  "mcpServers": {
    "adt": {
      "command": "npx",
      "args": ["@abapify/adt-mcp"],
      "env": { "MCP_TOOL_SURFACE": "full" }
    }
  }
}
```

The canonical facade surface contains read-only/local tools plus explicitly write-gated mutating activation, source-write, transport-mutation, and administration tools, and provides complete coverage for the currently modeled projection actions. `sap_admin` supports exactly MCP transport-session lifecycle `connect` and `disconnect` plus read-only `system_info`, `discovery`, `flp_list_catalogs`, `flp_list_groups`, `flp_list_tiles`, `flp_get_tile`, `certificates_list_pses`, `certificates_list`, write-gated `certificates_upload`, destructive-delete-gated `certificates_delete`, external-side-effects-gated `rfc`, read-only `gcts_list_repos`, `gcts_get_repo`, `gcts_list_branches`, `gcts_log`, `gcts_config_get`, and `gcts_config_list`, write-gated `gcts_config_set` and `gcts_config_unset`, transport-mutation-gated `gcts_create_branch`, `gcts_checkout_branch`, `gcts_switch_branch`, `gcts_create_repo`, `gcts_clone_repo`, and `gcts_pull`, destructive-delete-gated `gcts_delete_repo` and `gcts_delete_branch`, and external-side-effects-gated `gcts_commit` and `gcts_push`; `sap_read` supports exactly `source`, `object`, `object_structure`, `package_overview`, and `system_info`; `sap_search` supports exactly `objects`, `object_source`, and `packages`; `sap_navigate` supports exactly `definition`, `references`, `callers`, `callees`, `impact`, and `type_hierarchy`; `sap_quality` supports exactly `syntax_check`, local-only `lint`, `unit_tests`, `atc_run`, local-only `lint_and_fix`, and local-only `list_rules`; `sap_activate` supports exactly `object`, `objects`, and `package`; `sap_write` supports exactly `create_object_with_source`, `update_source`, `edit_method`, `delete_object`, `clone_object`, `checkin_dry_run`, and `checkin_apply`; `sap_transport` supports exactly read-only `inspect_current`, `list`, `inspect`, `objects`, and `metadata` plus write-gated `create_task`, `create_request_with_task`, `release`, `reassign`, `update`, and destructive `delete`. They delegate to shared service implementations and enforcement wrappers; composite actions reuse the same underlying typed paths as the corresponding fine-grained tools. Raw object or transport URI escape hatches are not accepted. `sap_navigate` preserves the documented parent-URI limitation for nested-symbol definition input; its `impact` action is a deterministic client-side references+callers composite, not a SAP-native endpoint or complete transitive impact analysis. Facade `lint`, `lint_and_fix`, and `list_rules` never resolve a client or perform SAP I/O. Facade activation, object creation/source writing, and checkin apply mutate SAP repository state: default read-only write safety denies them before client resolution or SAP I/O, while checkin dry-run is admitted only as documented input-suppressed non-mutating behavior and remains write-class for destination admission. Activation dispatch requires both `MCP_WRITE_SAFETY_ALLOW_WRITES=1` and `MCP_WRITE_SAFETY_ALLOW_ACTIVATION=1`; source-write dispatch requires `MCP_WRITE_SAFETY_ALLOW_WRITES=1`, uses SAP locks and optional transport correlation, and remains subject to any configured scopes. Transport `create_task` is a deliberately write-gated mutating transport facade action; it is denied before client resolution by default, requires general write plus transport-mutation enablement, and preserves the exact caller-supplied transport as policy evidence. `create_request_with_task` is the canonical composite request-plus-initial-task creation action shared with CLI `adt cts tr create`; because its transport number is server-generated, caller input is never accepted as transport evidence and positive transport scopes fail closed. Omitted owner preserves ADK current-user behavior; explicit owner is verified against the initial task whose exact SAP-reported status is modifiable. It is bound to both existing request-create and task-create write-safety identities. Transport `release` delegates to the same lifecycle service and exact result shape as fine-grained `cts_release_transport` and canonical CLI `adt cts tr release`; it is denied before client resolution by default, requires general write plus transport-mutation enablement, preserves exact transport and boolean `releaseAll` policy evidence, and shares the existing `sap.transport.request.release` write-safety identity. Transport `reassign` delegates to the same lifecycle service and exact `ReassignTransportResult` shape as fine-grained `cts_reassign_transport` and canonical CLI `adt cts tr reassign`; it requires nonblank `newOwner`, accepts optional boolean `recursive` only for that action, preserves exact transport plus owner/recursive policy evidence, and shares the existing `sap.transport.request.reassign` write-safety identity. Transport `update` delegates to the same lifecycle service and exact sparse update result shape as fine-grained `cts_update_transport` and canonical CLI `adt cts tr set`; it requires at least one nonblank non-padded `description`, `target`, or `project`, preserves exact transport plus supplied update-field policy evidence, and shares the existing `sap.transport.request.update` write-safety identity. Transport `delete` delegates to the same lifecycle service and exact `{ status: 'deleted', transport }` result shape as fine-grained `cts_delete_transport`; canonical CLI `adt cts tr delete` preserves its compatibility JSON `{ deleted: transport, success: true }` while delegating mutation to the shared service. Facade delete preserves exact transport policy evidence, is denied before client resolution by default, requires general write plus destructive-delete enablement, and shares the existing `sap.transport.request.delete` write-safety identity. Facade `delete_object` delegates to the exact shared deletion behavior used by fine-grained `delete_object` (typed-contract DELETE for the whitelisted types, quickSearch-resolved direct DELETE otherwise) as one request-scoped operation with strict validation first and exactly one client resolution; it requires an explicit unpadded nonblank `objectType` because destructive object evidence must be explicit, preserves the exact `{ status: 'deleted', objectName, objectType }` success shape and `Delete object failed:`/`Object '<NAME>' not found` failure behavior, performs no confirmation prompt, activation, or rollback, is denied before client resolution by default, requires general write plus destructive-delete enablement, and shares the existing `sap.repository.object.delete` write-safety identity. Qualified subtype identifiers such as `FUGR/FF` never collapse to a same-named base object during fallback resolution: the quickSearch result must match both object name and exact subtype before any DELETE is issued. Facade `clone_object` delegates to the exact shared clone behavior used by fine-grained `clone_object` for `PROG`, `CLAS`, and `INTF`, validates clone-specific fields before client resolution, executes one request-scoped operation, preserves the exact success shape and error-prefix behavior, performs no activation or rollback, is write-gated before client resolution by default, and shares the existing `sap.repository.object.clone` write-safety identity. There is no canonical CLI clone command; no CLI clone parity is claimed. Coarse `gcts`, coarse `certificates` dispatch, coarse `flp` dispatch, and generic `operation`/`parameters` dispatch are deliberately unimplemented and fail closed: generic dispatch weakens validation and write-safety, and gCTS operations are exposed as exact typed actions instead. Admin `connect`/`disconnect` are MCP transport-session lifecycle aliases with no CLI counterpart; fine-grained `sap_connect`/`sap_disconnect` remain production tools in the explicit `full`/`both` surfaces. The four typed FLP facade reads, two typed STRUST facade reads, and two typed STRUST facade mutations are MCP ancillary administration surfaces and exact aliases over fine-grained FLP/STRUST behavior for valid facade inputs. Facade `certificates_upload` shares the existing `sap.strust.certificate.write` write-safety identity and requires general write enablement; facade `certificates_delete` shares `sap.strust.certificate.delete` and requires destructive-delete enablement. Both are denied before client resolution in the default read-only posture. PEM never enters write-safety input evidence or audit evidence: upload evidence is limited to `context`/`applic`, and delete evidence to `context`/`applic`/`certId`. The mutations perform no confirmation, activation, rollback, or extra orchestration. Exact canonical `adt flp` and `adt strust` commands already exist, including `adt strust put` and `adt strust delete -y`; this slice creates no CLI command, and parity evidence is bounded mock evidence through the CLI↔fine-grained MCP parity chain plus facade/fine equality, not live validation. CLI delete confirmation behavior without `-y` remains CLI-only. The STRUST fixtures are explicitly TODO-synthetic because sapcli uses RFC rather than ADT and no real ADT capture was available, so that evidence is weaker than ordinary sanitized SAP fixture evidence. Facade `flp_list_tiles` rejects an empty `catalogId` and facade `flp_get_tile` requires non-empty `tileId` before client resolution as documented validation hardening. Facade `certificates_list` requires non-empty `context` and `applic` before client resolution as documented validation hardening, while `certificates_list_pses` accepts routing fields only. Facade `certificates_upload` additionally requires non-empty `pem`, and facade `certificates_delete` requires non-empty `certId`, before client resolution; fine-grained compatibility schemas only require strings. Facade `unit_tests` and `atc_run` are safe-execute external-execution actions with exact operation-specific scoped grants; they are not ordinary reads and are write-safety-gated.

## Write safety

The server starts in a read-only-safe posture. Read tools work normally, while repository/transport/activation/destructive/external-side-effect mutations are denied before their handler or any SAP request runs. The exact `sap_admin` `connect`/`disconnect` aliases remain available in the canonical facade surface as HTTP transport control-plane operations needed to establish and clean up read-only sessions; the fine-grained `sap_connect`/`sap_disconnect` tool names remain available in the explicit `full`/`both` surfaces. Stateful mutation batching through fine-grained `changeset_*` tools requires an explicit `full`/`both` surface and remains write-gated.

Enable ordinary writes explicitly with the existing environment configuration convention:

```json
{
  "mcpServers": {
    "adt": {
      "command": "npx",
      "args": ["@abapify/adt-mcp"],
      "env": { "MCP_WRITE_SAFETY_ALLOW_WRITES": "1" }
    }
  }
}
```

`MCP_WRITE_SAFETY_ALLOW_WRITES=1` is the general write opt-in. High-risk operation classes still need their own explicit gates. For example, advanced fine-grained `run_abap` needs external-side-effects plus activation, and also destructive-delete unless `keepClass=true` is passed:

- `MCP_WRITE_SAFETY_ALLOW_ACTIVATION=1`
- `MCP_WRITE_SAFETY_ALLOW_TRANSPORT_MUTATION=1`
- `MCP_WRITE_SAFETY_ALLOW_DESTRUCTIVE_DELETE=1`
- `MCP_WRITE_SAFETY_ALLOW_EXTERNAL_SIDE_EFFECTS=1`

Optional scope restrictions are available as comma-separated environment lists: `MCP_WRITE_SAFETY_ALLOW_OBJECT_TYPES`, `MCP_WRITE_SAFETY_DENY_OBJECT_TYPES`, `MCP_WRITE_SAFETY_ALLOW_PACKAGE_PATTERNS`, `MCP_WRITE_SAFETY_DENY_PACKAGE_PATTERNS`, `MCP_WRITE_SAFETY_ALLOW_TRANSPORTS`, and `MCP_WRITE_SAFETY_DENY_TRANSPORTS`. When those restrictions are configured, operations whose affected object or package scope is knowable only after dispatch fail closed instead of treating a root package or type hint as proof of every affected object. Transport scopes are hierarchy-aware: the input task selector is evaluated before dispatch, and if SAP lock correlation returns a different parent request, the effective `corrNr` on the mutation request is evaluated again before that request is sent; distinct child and parent identities must both be admissible. Lock acquisition may be required for that discovery and is not side-effect-free, but the repository mutation is still denied before dispatch and existing cleanup releases the lock. The enforcement boundary is the shared ADT HTTP adapter for mutation requests carrying `corrNr`; mutations outside that adapter, correlations outside `corrNr`, or embedding-supplied client implementations that do not use the shared client/adapter are outside this enforcement slice. `MCP_WRITE_SAFETY_DENY_ACTIONS` is a comma-separated list of exact case-sensitive operation/action deny rules such as `sap_write.delete_object` or `sap_admin.gcts_*` (requiring `facade`/`both`) and `update_source` (requiring `full`/`both`); one unescaped dot separates operation and action, while a literal dot inside either segment is written as `\.` in the shared grammar. Explicit denies win over reads, write enablement, scopes, risk gates, and the connect/disconnect control-plane carveout. Facade and fine-grained MCP tool identities remain distinct: `sap_write.delete_object` does not deny the fine-grained `delete_object` operation when the explicit `full`/`both` surface serves both forms. MCP startup validates rule grammar, the static tool/action catalogue, and exact operation membership in the resolved active tool surface. In supported production composition (`createMcpServer`, direct `registerTools`, and HTTP listener startup), a catalogued operation that cannot be served by the active surface fails closed before serving: `delete_object` is invalid for `facade`, `sap_write.delete_object` is invalid for `full`, and both exact forms are valid for `both`. This is intentionally strict security configuration rather than portable cross-surface no-op configuration. The resolved static policy is also projected into discovery: an operation-only rule omits the exactly named registered tool, exact/prefix action rules remove matching actions from dynamic action enums, and a dynamic tool is omitted when every otherwise advertised action is denied. `gcts_config` uses the same generic action projection as facade tools. This `tools/list` view is only a static startup/embedding-policy discovery projection — not hyperfocused mode or per-request dynamic policy pruning. It does not mutate registered handlers or direct-call schemas; a direct call to a hidden operation/action still reaches write-safety enforcement and returns `WRITE_SAFETY_ACTION_DENIED`. In destination/scoped composition this pruning is additional to class, scoped, safe-execute, frozen-source, and destination filtering rather than a replacement. The low-level `writeSafetyServer` wrapper has no tool-surface parameter and does not invent one, so active-surface validation belongs to the supported production registration/server composition boundaries. An embedder intentionally composing that low-level primitive must either use those boundaries or perform equivalent validation against its actual registry. In low-level custom composition, tools registered outside the ADT write-safety wrapper remain outside enforcement and discovery pruning, even when their names collide with catalogued operations. `MCP_WRITE_SAFETY_READ_ONLY=1` is an explicit kill switch, and `MCP_WRITE_SAFETY_UNKNOWN_OPERATIONS=deny` selects the strict unknown-operation mode; because the shared read inventory is intentionally sparse, that strict mode can also deny catalogued reads that have no exact inventory row. Invalid values fail server startup; denials return a stable `WRITE_SAFETY_*` reason code without echoing credentials or tool input values.

Optional local decision audit is disabled by default. Set shared `ADT_WRITE_SAFETY_AUDIT_LOG` to an absolute JSONL path, or use the HTTP server's `--write-safety-audit-log` flag/embedding option to override it explicitly. Empty or relative configured values fail startup. The `write-safety-audit/v1` events record every deny and every mutation-relevant or unknown/ambiguous allow at initial surface evaluation and distinct effective-transport pre-dispatch evaluation, correlated by a fresh UUID per tool invocation. Ordinary unambiguous successful reads are not audited by default.

Events contain exact object/package/transport audit-subject metadata when known (bounded to 256 characters per optional string field, with empty/overlong values omitted) and truthful principal metadata: trusted transport identity only when the existing MCP identity hook supplies it. A connection username is labeled as `connection-username` only when it actually establishes the connection used by the invocation; ignored, undeclared, empty, or overlong identity values are omitted and never represented as verified end-user principals. Raw input, source code, passwords, tokens, headers, URLs, SAP response payloads, and credential material are never serialized. Files are created owner-only where supported, final symlink paths are avoided where supported, missing parent directories are not created, and rotation/retention are operator responsibilities. Audit failure for an allowed mutation fails closed before dispatch; deny outcomes remain denied; unaudited ordinary reads remain available. This is not centralized, tamper-evident, BTP Audit Log Service, SIEM, or compliance-grade audit.

## Features

- ABAP read/write, activation, ATC, ABAP Unit, and transports as MCP tools
- Same service layer as `adt`; MCP adds a read-only-safe transport default
- stdio (`adt-mcp`) and Streamable HTTP (`adt-mcp-http`) transports

## MCP ergonomics benchmark

The package includes a deterministic offline benchmark that inspects the real registered MCP tool surface through the MCP SDK without contacting SAP. It measures exact tool count, compact serialized `tools/list` bytes/characters, input-schema bytes/characters, canonical scripted task round trips, and an explicitly approximate characters-per-token heuristic. It measures three surfaces: the explicit advanced full fine-grained baseline, the canonical implemented production facade (the default surface), and an optimized compact projection of the end-state schema shape. The comparison headline is full fine-grained baseline versus implemented production facade; the projection is a schema-cost target only, and no implemented facade action is projection-only.

The benchmark mechanically proves action coverage: for every canonical projected scripted step, the referenced facade tool exists in the implemented production facade `tools/list` surface and its `action` is present in that tool's actual action enum. `sap_admin` implements every typed projection action except the deliberately unimplemented coarse `gcts` action, which is documented as an intentional exclusion rather than missing coverage; generic `operation`/`parameters` dispatch is deliberately unimplemented because it weakens validation and write-safety. Composite creation and clone actions never activate; `checkin_apply` preserves the shared activation behavior controlled by `activate` (default true). Composite actions add no rollback beyond the shared fine-grained behavior. `sap_navigate` `impact` is a deterministic client-side references+callers composite, not SAP-native transitive closure.

The benchmark also enforces initial ratchet schema budgets in CI: the production facade total `tools/list` serialized JSON stays within 40000 UTF-8 bytes / 10000 approximate heuristic tokens, aggregate facade input schemas within 32000 UTF-8 bytes / 8000 approximate heuristic tokens, and each individual facade tool input schema within 15000 UTF-8 bytes / 3750 approximate heuristic tokens. These are initial ratchet budgets, not proof of optimal ergonomics. The same check fails deterministic facade action coverage mismatches in either direction: projected actions missing from production beyond the documented coarse `gcts` exclusion, or production actions absent from the optimized projection model.

Generated artifacts live in `packages/adt-mcp/benchmark/generated/`:

- [`mcp-ergonomics-benchmark.json`](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/benchmark/generated/mcp-ergonomics-benchmark.json) — machine-readable artifact
- [`mcp-ergonomics-benchmark.md`](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/benchmark/generated/mcp-ergonomics-benchmark.md) — human-readable report suitable for docs publication

From the repository root:

```bash
# Regenerate both artifacts
bunx nx run adt-mcp:mcp-ergonomics:update --skip-nx-cache

# Fail if the committed artifacts no longer match the real tool surface
bunx nx run adt-mcp:mcp-ergonomics:check --skip-nx-cache
```

Evidence boundaries are part of the artifact: no live SAP validation is performed, scripted round trips do not measure real LLM success, and tool-selection error rate is not inferred from static heuristics.

## Documentation

**[adt-cli.netlify.app/mcp/overview](https://adt-cli.netlify.app/mcp/overview)**

---

Part of [**abapify**](https://github.com/abapify/adt-cli) — open, typed tooling for SAP ABAP Development Tools (ADT): CLI, MCP server, and SDK.
