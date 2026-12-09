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

For a shared, session-aware server run `adt-mcp-http` (Streamable HTTP). See [MCP setup](https://adt-cli.netlify.app/getting-started/mcp-setup) for client-specific configuration details.

## Tool surface selection

The default production surface is unchanged: `full` exposes the existing fine-grained tools only. An explicit opt-in partial facade is available for evaluation:

- `MCP_TOOL_SURFACE=full` (default): fine-grained tools only.
- `MCP_TOOL_SURFACE=facade`: only the implemented experimental `sap_admin`, `sap_read`, `sap_search`, `sap_navigate`, `sap_quality`, `sap_activate`, `sap_write`, and `sap_transport` tools.
- `MCP_TOOL_SURFACE=both`: fine-grained tools plus `sap_admin`, `sap_read`, `sap_search`, `sap_navigate`, `sap_quality`, `sap_activate`, `sap_write`, and `sap_transport`.

`adt-mcp-http` also accepts `--tool-surface full|facade|both`; the CLI value wins over the environment. Invalid values fail startup.

This is a partial slice containing read-only/local tools plus explicitly write-gated mutating activation, source-write, and transport-mutation tools. `sap_admin` supports exactly MCP transport-session lifecycle `connect` and `disconnect` plus read-only `system_info`, `discovery`, `flp_list_catalogs`, `flp_list_groups`, `flp_list_tiles`, `flp_get_tile`, `certificates_list_pses`, `certificates_list`, write-gated `certificates_upload`, destructive-delete-gated `certificates_delete`, external-side-effects-gated `rfc`, read-only `gcts_list_repos`, `gcts_get_repo`, `gcts_list_branches`, `gcts_log`, `gcts_config_get`, and `gcts_config_list`, write-gated `gcts_config_set` and `gcts_config_unset`, transport-mutation-gated `gcts_create_branch`, `gcts_checkout_branch`, `gcts_switch_branch`, `gcts_create_repo`, `gcts_clone_repo`, and `gcts_pull`, destructive-delete-gated `gcts_delete_repo` and `gcts_delete_branch`, and external-side-effects-gated `gcts_commit` and `gcts_push`; `sap_read` supports exactly `source`, `object`, `object_structure`, `package_overview`, and `system_info`; `sap_search` supports exactly `objects`, `object_source`, and `packages`; `sap_navigate` supports exactly `definition`, `references`, `callers`, `callees`, `impact`, and `type_hierarchy`; `sap_quality` supports exactly `syntax_check`, local-only `lint`, `unit_tests`, `atc_run`, local-only `lint_and_fix`, and local-only `list_rules`; `sap_activate` supports exactly `object`, `objects`, and `package`; `sap_write` supports exactly `create_object_with_source`, `update_source`, `edit_method`, `delete_object`, `clone_object`, `checkin_dry_run`, and `checkin_apply`; `sap_transport` supports exactly read-only `inspect_current`, `list`, `inspect`, `objects`, and `metadata` plus write-gated `create_task`, `create_request_with_task`, `release`, `reassign`, `update`, and destructive `delete`. They delegate to shared service implementations and enforcement wrappers; composite actions reuse the same underlying typed paths as the corresponding fine-grained tools. Raw object or transport URI escape hatches are not accepted. `sap_navigate` preserves the documented parent-URI limitation for nested-symbol definition input; its `impact` action is a deterministic client-side references+callers composite, not a SAP-native endpoint or complete transitive impact analysis. Facade `lint`, `lint_and_fix`, and `list_rules` never resolve a client or perform SAP I/O. Facade activation, object creation/source writing, and checkin apply mutate SAP repository state: default read-only write safety denies them before client resolution or SAP I/O, while checkin dry-run is admitted only as documented input-suppressed non-mutating behavior and remains write-class for destination admission. Activation dispatch requires both `MCP_WRITE_SAFETY_ALLOW_WRITES=1` and `MCP_WRITE_SAFETY_ALLOW_ACTIVATION=1`; source-write dispatch requires `MCP_WRITE_SAFETY_ALLOW_WRITES=1`, uses SAP locks and optional transport correlation, and remains subject to any configured scopes. Transport `create_task` is a deliberately write-gated mutating transport facade action; it is denied before client resolution by default, requires general write plus transport-mutation enablement, and preserves the exact caller-supplied transport as policy evidence. `create_request_with_task` is the canonical composite request-plus-initial-task creation action shared with CLI `adt cts tr create`; because its transport number is server-generated, caller input is never accepted as transport evidence and positive transport scopes fail closed. Omitted owner preserves ADK current-user behavior; explicit owner is verified against the initial task whose exact SAP-reported status is modifiable. It is bound to both existing request-create and task-create write-safety identities. Transport `release` delegates to the same lifecycle service and exact result shape as fine-grained `cts_release_transport` and canonical CLI `adt cts tr release`; it is denied before client resolution by default, requires general write plus transport-mutation enablement, preserves exact transport and boolean `releaseAll` policy evidence, and shares the existing `sap.transport.request.release` write-safety identity. Transport `reassign` delegates to the same lifecycle service and exact `ReassignTransportResult` shape as fine-grained `cts_reassign_transport` and canonical CLI `adt cts tr reassign`; it requires nonblank `newOwner`, accepts optional boolean `recursive` only for that action, preserves exact transport plus owner/recursive policy evidence, and shares the existing `sap.transport.request.reassign` write-safety identity. Transport `update` delegates to the same lifecycle service and exact sparse update result shape as fine-grained `cts_update_transport` and canonical CLI `adt cts tr set`; it requires at least one nonblank non-padded `description`, `target`, or `project`, preserves exact transport plus supplied update-field policy evidence, and shares the existing `sap.transport.request.update` write-safety identity. Transport `delete` delegates to the same lifecycle service and exact `{ status: 'deleted', transport }` result shape as fine-grained `cts_delete_transport`; canonical CLI `adt cts tr delete` preserves its compatibility JSON `{ deleted: transport, success: true }` while delegating mutation to the shared service. Facade delete preserves exact transport policy evidence, is denied before client resolution by default, requires general write plus destructive-delete enablement, and shares the existing `sap.transport.request.delete` write-safety identity. Facade `delete_object` delegates to the exact shared deletion behavior used by fine-grained `delete_object` (typed-contract DELETE for the whitelisted types, quickSearch-resolved direct DELETE otherwise) as one request-scoped operation with strict validation first and exactly one client resolution; it requires an explicit unpadded nonblank `objectType` because destructive object evidence must be explicit, preserves the exact `{ status: 'deleted', objectName, objectType }` success shape and `Delete object failed:`/`Object '<NAME>' not found` failure behavior, performs no confirmation prompt, activation, or rollback, is denied before client resolution by default, requires general write plus destructive-delete enablement, and shares the existing `sap.repository.object.delete` write-safety identity. Qualified subtype identifiers such as `FUGR/FF` never collapse to a same-named base object during fallback resolution: the quickSearch result must match both object name and exact subtype before any DELETE is issued. Facade `clone_object` delegates to the exact shared clone behavior used by fine-grained `clone_object` for `PROG`, `CLAS`, and `INTF`, validates clone-specific fields before client resolution, executes one request-scoped operation, preserves the exact success shape and error-prefix behavior, performs no activation or rollback, is write-gated before client resolution by default, and shares the existing `sap.repository.object.clone` write-safety identity. There is no canonical CLI clone command; no CLI clone parity is claimed. Other unimplemented `sap_transport` actions and administration actions are not implemented; in particular coarse `gcts`, coarse `certificates` dispatch, coarse `flp` dispatch, and generic `operation`/`parameters` dispatch remain outside the `sap_admin` slice. Admin `connect`/`disconnect` are MCP transport-session lifecycle aliases with no CLI counterpart; fine-grained `sap_connect`/`sap_disconnect` remain compatibility production tools. The four typed FLP facade reads, two typed STRUST facade reads, and two typed STRUST facade mutations are MCP ancillary administration surfaces in this slice and exact aliases over fine-grained FLP/STRUST behavior for valid facade inputs. Facade `certificates_upload` shares the existing `sap.strust.certificate.write` write-safety identity and requires general write enablement; facade `certificates_delete` shares `sap.strust.certificate.delete` and requires destructive-delete enablement. Both are denied before client resolution in the default read-only posture. PEM never enters write-safety input evidence or audit evidence: upload evidence is limited to `context`/`applic`, and delete evidence to `context`/`applic`/`certId`. The mutations perform no confirmation, activation, rollback, or extra orchestration. Exact canonical `adt flp` and `adt strust` commands already exist, including `adt strust put` and `adt strust delete -y`; this slice creates no CLI command, and parity evidence is bounded mock evidence through the CLI↔fine-grained MCP parity chain plus facade/fine equality, not live validation. CLI delete confirmation behavior without `-y` remains CLI-only. The STRUST fixtures are explicitly TODO-synthetic because sapcli uses RFC rather than ADT and no real ADT capture was available, so that evidence is weaker than ordinary sanitized SAP fixture evidence. Facade `flp_list_tiles` rejects an empty `catalogId` and facade `flp_get_tile` requires non-empty `tileId` before client resolution as documented validation hardening. Facade `certificates_list` requires non-empty `context` and `applic` before client resolution as documented validation hardening, while `certificates_list_pses` accepts routing fields only. Facade `certificates_upload` additionally requires non-empty `pem`, and facade `certificates_delete` requires non-empty `certId`, before client resolution; fine-grained compatibility schemas only require strings. Facade `unit_tests` and `atc_run` are safe-execute external-execution actions with exact operation-specific scoped grants; they are not ordinary reads and are write-safety-gated. Facade-only mode is not the default.

## Write safety

The server starts in a read-only-safe posture. Read tools work normally, while repository/transport/activation/destructive/external-side-effect mutations are denied before their handler or any SAP request runs. `sap_connect`/`sap_disconnect` and exact `sap_admin` `connect`/`disconnect` aliases remain available as HTTP transport control-plane operations needed to establish and clean up read-only sessions; stateful mutation batching through `changeset_*` remains write-gated.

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

`MCP_WRITE_SAFETY_ALLOW_WRITES=1` is the general write opt-in. High-risk operation classes still need their own explicit gates. For example, `run_abap` needs external-side-effects plus activation, and also destructive-delete unless `keepClass=true` is passed:

- `MCP_WRITE_SAFETY_ALLOW_ACTIVATION=1`
- `MCP_WRITE_SAFETY_ALLOW_TRANSPORT_MUTATION=1`
- `MCP_WRITE_SAFETY_ALLOW_DESTRUCTIVE_DELETE=1`
- `MCP_WRITE_SAFETY_ALLOW_EXTERNAL_SIDE_EFFECTS=1`

Optional scope restrictions are available as comma-separated environment lists: `MCP_WRITE_SAFETY_ALLOW_OBJECT_TYPES`, `MCP_WRITE_SAFETY_DENY_OBJECT_TYPES`, `MCP_WRITE_SAFETY_ALLOW_PACKAGE_PATTERNS`, `MCP_WRITE_SAFETY_DENY_PACKAGE_PATTERNS`, `MCP_WRITE_SAFETY_ALLOW_TRANSPORTS`, and `MCP_WRITE_SAFETY_DENY_TRANSPORTS`. When those restrictions are configured, operations whose affected object or package scope is knowable only after dispatch fail closed instead of treating a root package or type hint as proof of every affected object. Transport scopes are hierarchy-aware: the input task selector is evaluated before dispatch, and if SAP lock correlation returns a different parent request, the effective `corrNr` on the mutation request is evaluated again before that request is sent; distinct child and parent identities must both be admissible. Lock acquisition may be required for that discovery and is not side-effect-free, but the repository mutation is still denied before dispatch and existing cleanup releases the lock. The enforcement boundary is the shared ADT HTTP adapter for mutation requests carrying `corrNr`; mutations outside that adapter, correlations outside `corrNr`, or embedding-supplied client implementations that do not use the shared client/adapter are outside this enforcement slice. `MCP_WRITE_SAFETY_READ_ONLY=1` is an explicit kill switch, and `MCP_WRITE_SAFETY_UNKNOWN_OPERATIONS=deny` selects the strict unknown-operation mode; because the shared read inventory is intentionally sparse, that strict mode can also deny catalogued reads that have no exact inventory row. Invalid values fail server startup; denials return a stable `WRITE_SAFETY_*` reason code without echoing credentials or tool input values.

Optional local decision audit is disabled by default. Set shared `ADT_WRITE_SAFETY_AUDIT_LOG` to an absolute JSONL path, or use the HTTP server's `--write-safety-audit-log` flag/embedding option to override it explicitly. Empty or relative configured values fail startup. The `write-safety-audit/v1` events record every deny and every mutation-relevant or unknown/ambiguous allow at initial surface evaluation and distinct effective-transport pre-dispatch evaluation, correlated by a fresh UUID per tool invocation. Ordinary unambiguous successful reads are not audited by default.

Events contain exact object/package/transport audit-subject metadata when known (bounded to 256 characters per optional string field, with empty/overlong values omitted) and truthful principal metadata: trusted transport identity only when the existing MCP identity hook supplies it. A connection username is labeled as `connection-username` only when it actually establishes the connection used by the invocation; ignored, undeclared, empty, or overlong identity values are omitted and never represented as verified end-user principals. Raw input, source code, passwords, tokens, headers, URLs, SAP response payloads, and credential material are never serialized. Files are created owner-only where supported, final symlink paths are avoided where supported, missing parent directories are not created, and rotation/retention are operator responsibilities. Audit failure for an allowed mutation fails closed before dispatch; deny outcomes remain denied; unaudited ordinary reads remain available. This is not centralized, tamper-evident, BTP Audit Log Service, SIEM, or compliance-grade audit.

## Features

- ABAP read/write, activation, ATC, ABAP Unit, and transports as MCP tools
- Same service layer as `adt`; MCP adds a read-only-safe transport default
- stdio (`adt-mcp`) and Streamable HTTP (`adt-mcp-http`) transports

## MCP ergonomics benchmark

The package includes a deterministic offline benchmark that inspects the real registered MCP tool surface through the MCP SDK without contacting SAP. It measures exact tool count, compact serialized `tools/list` bytes/characters, input-schema bytes/characters, canonical scripted task round trips, and an explicitly approximate characters-per-token heuristic. It separately measures the implemented partial `sap_admin`/`sap_read`/`sap_search`/`sap_navigate`/`sap_quality`/`sap_activate`/`sap_write`/`sap_transport` facade through real registration in explicit facade mode, then compares the default surface with a **projection-only** model of the complete proposed intent facade. `sap_admin` implements exact MCP transport-session lifecycle `connect`/`disconnect` aliases plus read-only `system_info`/`discovery`, typed `flp_list_catalogs`/`flp_list_groups`/`flp_list_tiles`/`flp_get_tile` and `certificates_list_pses`/`certificates_list` actions, and write/destructive-delete-gated `certificates_upload`/`certificates_delete` mutations, external-side-effects-gated `rfc`, and typed read-only plus granularly write-gated gCTS actions including `gcts_push` and `gcts_delete_branch`, while coarse `gcts`, coarse certificate dispatch, other ancillary-service administration, and generic operation dispatch remain projection-only or unimplemented; write-gated transport `create_task`, composite `create_request_with_task`, `release`, `reassign`, `update`, and destructive `delete` are implemented and other task-management transport facade actions remain projection-only. `sap_navigate`, `sap_quality`, `sap_activate`, `sap_write`, and `sap_transport` remain in the end-state projection even though partial slices are implemented; facade ATC is implemented as safe-execute `atc_run` and quality `lint_and_fix`/`list_rules` are implemented local-only lint helper actions, while the `create_object_with_source` composite is implemented without activation or rollback, write-gated object delete and clone actions are implemented without confirmation, activation, or rollback semantics, and facade activation/source writing/checkin apply are mutating and write-gated rather than default behavior.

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
