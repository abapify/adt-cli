---
title: MCP Overview
sidebar_position: 1
description: Model Context Protocol server exposing SAP ADT tooling to AI assistants.
---

# MCP Overview

`@abapify/adt-mcp` is a [Model Context Protocol](https://modelcontextprotocol.io/) server that bridges MCP-aware clients — Claude Code, Cursor, VS Code Copilot, and others — to SAP ABAP Development Tools (ADT). SAP-facing ADT tools use the same typed contracts as the [`adt` CLI](../cli/overview.md) and the XSD-driven schema pipeline where endpoint contracts exist; those typed paths do not hand-build ADT XML or hand-parse ADT responses. Explicit exceptions are MCP transport-session lifecycle actions and local-only facade actions such as `lint`, `lint_and_fix`, and `list_rules`, which do not perform SAP I/O. The RFC ancillary surface uses a documented SOAP-over-HTTP transport outside the ADT contract pipeline, while documented raw `client.fetch` ADT paths such as `pretty_print` and `run_query` return responses that are not validated against `@abapify/adt-schemas`.

The server is a **thin MCP adapter**. SAP-facing business logic lives in `@abapify/adt-client`, `@abapify/adt-contracts`, `@abapify/adt-services`, and the domain packages.

## Why an MCP server?

- **Agentic ABAP workflows.** When the applicable write-safety gates allow them, an AI assistant can search objects, read source, run syntax checks, execute ATC, create transports, and commit to gCTS — all inside the same conversation.
- **Type safety for SAP-facing ADT contracts.** SAP-facing typed-contract ADT tool responses are parsed against the schemas in `@abapify/adt-schemas`; raw `client.fetch` paths such as `pretty_print` and `run_query`, local-only, session-lifecycle, and RFC SOAP actions are explicit exceptions.
- **Shared SAP session mechanics.** For SAP-facing calls, CSRF sessions and security-session semantics are handled by `@abapify/adt-client`; lock protocol and ETag refresh are handled by `@abapify/adk` and `@abapify/adt-locks` — see [`@abapify/adt-client`](../sdk/packages/adt-client.md).

## Installing and running

`adt-mcp` ships with two transports:

- **stdio (`adt-mcp`)** — stateless connection-per-call
- **Streamable HTTP (`adt-mcp-http`)** — session-scoped (`Mcp-Session-Id`) client reuse

For HTTP deployment details, see the dedicated guide: [Deploying the adt-mcp HTTP server](https://github.com/abapify/adt-cli/blob/main/docs/deployment/mcp-http.md).

```bash
# From the monorepo
bunx nx build adt-mcp

# Run directly
node packages/adt-mcp/dist/bin/adt-mcp.mjs
```

### Claude Code / Claude Desktop

Add the following to your `~/.config/claude/claude_desktop_config.json` (or equivalent):

```json
{
  "mcpServers": {
    "adt": {
      "command": "node",
      "args": ["/absolute/path/to/packages/adt-mcp/dist/bin/adt-mcp.mjs"]
    }
  }
}
```

### Cursor

In **Settings → MCP Servers**:

```json
{
  "adt": {
    "command": "node",
    "args": ["/absolute/path/to/packages/adt-mcp/dist/bin/adt-mcp.mjs"]
  }
}
```

### VS Code (Copilot / other MCP clients)

Point the client at the same binary using its MCP server configuration UI for stdio mode, or configure `http://<host>:<port>/mcp` for Streamable HTTP mode.

## Tool surface selection

The default production surface is the canonical intent-based facade: `sap_admin`, `sap_read`, `sap_search`, `sap_navigate`, `sap_quality`, `sap_activate`, `sap_write`, and `sap_transport`. This is a pre-1.0 breaking default-surface migration: **no fine-grained capability is removed**, but clients that rely on fine-grained tool names without configuring a surface must explicitly opt into the advanced surface. Select the surface with `MCP_TOOL_SURFACE` (or `--tool-surface` for `adt-mcp-http`):

- `facade` — default; canonical intent facade tools only.
- `full` — explicit advanced escape hatch; fine-grained tools only.
- `both` — explicit transitional/debug surface; fine-grained tools plus the facade tools.
- `hyperfocused` — explicit opt-in low-discovery-cost surface; exactly one universal `sap` tool.

Explicit server options (the CLI flag or the `toolSurface` server option) win over `MCP_TOOL_SURFACE`. Invalid values fail startup.

In `hyperfocused` mode, `sap` requires one fully qualified canonical facade action such as `sap_read.source` or `sap_admin.connect`. The discovery schema deliberately stays compact and does not enumerate every action-specific field; it optimizes discovery token cost, not schema guidance. Runtime dispatch applies the canonical facade input schema before write-safety evaluation and then applies exact action-specific facade validation before client acquisition or SAP I/O; dispatch reuses the existing facade implementations. Write-safety identity and `denyActions` remain canonical (`sap_write.delete_object`, `sap_admin.gcts_*`); `sap` is not a policy operation identity. Destination/scoped execution is unsupported in this slice and fails fast. There is no CLI command because this is an MCP surface-composition feature, not a shared-service or CLI behavior change.

The canonical facade provides complete coverage for the currently modeled projection actions. `sap_admin` supports exactly MCP transport-session lifecycle `connect` and `disconnect` plus read-only `system_info`, `discovery`, typed FLP/STRUST reads, write/destructive-delete-gated STRUST mutations, external-side-effects-gated `rfc`, and the typed read/write/destructive gCTS actions listed in its action enum; `sap_read` supports exactly `source`, `object`, `object_structure`, `package_overview`, and `system_info`; `sap_search` supports exactly `objects`, `object_source`, and `packages`; `sap_navigate` supports exactly `definition`, `references`, `callers`, `callees`, `impact`, and `type_hierarchy`; `sap_quality` supports exactly `syntax_check`, local-only `lint`, `unit_tests`, `atc_run`, local-only `lint_and_fix`, and local-only `list_rules`; `sap_activate` supports exactly `object`, `objects`, and `package`; `sap_write` supports exactly `create_object_with_source`, `update_source`, `edit_method`, `delete_object`, `clone_object`, `checkin_dry_run`, and `checkin_apply`; `sap_transport` supports exactly read-only `inspect_current`, `list`, `inspect`, `objects`, and `metadata` plus write-gated `create_task`, `create_request_with_task`, `release`, `reassign`, `update`, and destructive `delete`. These tools use shared service implementations and enforcement wrappers; composite actions reuse the same underlying typed paths as the fine-grained tools, and raw object or transport URI escape hatches are rejected. `sap_navigate` preserves the documented parent-URI limitation for nested-symbol definition input; `impact` is a deterministic client-side references+callers composite, not a SAP-native endpoint or complete transitive impact analysis. Facade `lint`, `lint_and_fix`, and `list_rules` never resolve a client or perform SAP I/O. Facade activation, object creation/source writing, and checkin apply mutate SAP repository state and are denied by default read-only write safety; activation requires explicit general write and activation enablement, while source writing requires explicit general write enablement. Source writing uses SAP locks and optional transport correlation. Transport `create_task` is a deliberately write-gated mutating transport facade action; it is denied before client resolution by default, requires general write plus transport-mutation enablement, and preserves the exact caller-supplied transport as policy evidence. `create_request_with_task` is the canonical composite request-plus-initial-task creation action; because its transport number is server-generated, positive transport scopes fail closed. `release` delegates to the same lifecycle service and exact result shape as fine-grained `cts_release_transport` and canonical CLI `adt cts tr release`, preserves exact transport and boolean `releaseAll` policy evidence, and shares the existing `sap.transport.request.release` write-safety identity. `reassign` delegates to the same lifecycle service and exact `ReassignTransportResult` shape as fine-grained `cts_reassign_transport` and canonical CLI `adt cts tr reassign`; `newOwner` is required and nonblank after trimming, `recursive` is optional boolean and accepted only for `reassign`, exact transport plus owner/recursive policy evidence is preserved, and the action shares the existing `sap.transport.request.reassign` write-safety identity. `update` delegates to the same lifecycle service and exact sparse update result shape as fine-grained `cts_update_transport` and canonical CLI `adt cts tr set`; at least one nonblank non-padded `description`, `target`, or `project` is required, exact transport plus supplied update-field policy evidence is preserved, and the action shares the existing `sap.transport.request.update` write-safety identity. Facade `delete_object` and `clone_object` are implemented write-gated actions; `clone_object` reuses the fine-grained clone implementation for `PROG`, `CLAS`, and `INTF` without activation or rollback. There is no canonical CLI clone command, so no CLI clone parity is claimed. Fine-grained `sap_connect`/`sap_disconnect` remain production tools in the explicit full/both surfaces; facade `connect`/`disconnect` are exact MCP transport-session lifecycle aliases with no CLI counterpart. Coarse `gcts`, coarse `certificates` dispatch, coarse `flp` dispatch, and generic `operation`/`parameters` dispatch are deliberately unimplemented and fail closed: generic dispatch weakens validation and write-safety, and gCTS/RFC operations are exposed as exact typed actions instead. The four typed FLP facade reads, two typed STRUST facade reads, and two typed STRUST facade mutations are MCP ancillary administration surfaces and exact aliases over fine-grained behavior for valid facade inputs. Facade `certificates_upload` shares the existing `sap.strust.certificate.write` write-safety identity and requires general write enablement; facade `certificates_delete` shares `sap.strust.certificate.delete` and requires destructive-delete enablement. Both are denied before client resolution in the default read-only posture. PEM never enters write-safety input evidence or audit evidence: upload evidence is limited to `context`/`applic`, and delete evidence to `context`/`applic`/`certId`. The mutations perform no confirmation, activation, rollback, or extra orchestration. Exact canonical `adt flp` and `adt strust` commands already exist, including `adt strust put` and `adt strust delete -y`; the facade creates no CLI command, and parity evidence is bounded mock evidence through the CLI↔fine-grained MCP parity chain plus facade/fine equality, not live validation. CLI delete confirmation behavior without `-y` remains CLI-only. The STRUST fixtures are explicitly TODO-synthetic because sapcli uses RFC rather than ADT and no real ADT capture was available, so that evidence is weaker than ordinary sanitized SAP fixture evidence. Facade `flp_list_tiles` rejects an empty `catalogId` and facade `flp_get_tile` requires non-empty `tileId` before client resolution as documented validation hardening. Facade `certificates_list` requires non-empty `context` and `applic` before client resolution as documented validation hardening, while `certificates_list_pses` accepts routing fields only. Facade `certificates_upload` additionally requires non-empty `pem`, and facade `certificates_delete` requires non-empty `certId`, before client resolution; fine-grained compatibility schemas only require strings. Facade `unit_tests` and `atc_run` are implemented safe-execute external-execution actions with exact operation-specific scoped grants; they are not ordinary reads and are write-safety-gated.

Package object listings are explicitly bounded. In `sap_read` action `package_overview` (and fine-grained package listing tools), `count` means returned rows rather than an exact package total; additive `objectListing` metadata reports the display limit, one-extra quickSearch probe, raw/filtered row counts, tri-state completeness evidence (`complete`, `truncated`, or `unknown`), and unavailable exact total count. SAP quickSearch exposes no modeled total-count evidence in the typed contract, so completeness is limited to observable probe response evidence and cannot prove the absence of undocumented server-side caps.

## Write safety

The MCP server is read-only-safe by default. Catalogued read tools continue to run, while exact inventoried mutating tools are denied before their handler or any SAP request is reached. To enable ordinary writes, set `MCP_WRITE_SAFETY_ALLOW_WRITES=1` in the server environment. Activation, transport mutation, destructive deletion, and external side effects remain behind separate `MCP_WRITE_SAFETY_ALLOW_*` gates. Invalid write-safety configuration fails startup, and denials expose stable `WRITE_SAFETY_*` reason codes without echoing credentials or invocation input values.

For the complete operator surface, see the [package README](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/README.md#write-safety).

## Calling a tool

Tools are invoked through the standard MCP `tools/call` request.

- In **stdio mode**, tools carry connection parameters (`baseUrl`, `username`, `password`, `client`) per call.
- In **HTTP mode**, call the session-connect operation once per MCP session, then reuse that cached client across subsequent tool calls on the same `Mcp-Session-Id`. In the default facade surface this is `sap_admin` with action `connect`; the fine-grained `sap_connect` tool exists only in the explicit `full`/`both` surfaces.

Example raw JSON-RPC request:

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "sap_search",
    "arguments": {
      "baseUrl": "https://sap.example.com:44300",
      "username": "DEVELOPER",
      "password": "***",
      "client": "100",
      "action": "objects",
      "query": "ZCL_MY"
    }
  }
}
```

The response is a single text content item whose `text` field contains a JSON-serialised result:

```json
{
  "content": [
    { "type": "text", "text": "[ { \"name\": \"ZCL_MY_CLASS\", ... } ]" }
  ]
}
```

Errors are returned with `isError: true` and a human-readable message.

## Tool catalog

The available tools are grouped by category. Each page documents the input schema (Zod), implementation source, action-specific behavior or examples where present, and whether it belongs to the default facade surface or the explicit advanced `full`/`both` surface. For the exact current count and serialized schema cost, see the deterministic [MCP ergonomics benchmark](ergonomics-benchmark.md).

### Canonical intent facade (default production surface)

- [`sap_admin`](tools/sap_admin.md) — canonical administration facade for session lifecycle, system discovery, typed FLP/STRUST/RFC actions, and typed gCTS actions; connect/disconnect are MCP transport-session lifecycle actions with no CLI counterpart, and ancillary actions reuse existing fine-grained behavior; exact canonical `adt flp`, `adt strust`, `adt rfc`, and `adt gcts` CLI commands already exist while this facade adds no CLI surface
  STRUST facade parity evidence is synthetic mock evidence only: the existing STRUST fixtures are TODO-synthetic because sapcli uses RFC rather than ADT and no real ADT capture was available.
- [`sap_read`](tools/sap_read.md) — canonical read facade (`source`, `object`, `object_structure`, `package_overview`, `system_info`)
- [`sap_search`](tools/sap_search.md) — canonical search facade (`objects`, `object_source`, `packages`)
- [`sap_navigate`](tools/sap_navigate.md) — canonical read-only navigation facade (`definition`, `references`, `callers`, `callees`, `impact`, `type_hierarchy`)
- [`sap_quality`](tools/sap_quality.md) — canonical quality facade (`syntax_check`, `lint`, `unit_tests`, `atc_run`, `lint_and_fix`, `list_rules`)
- [`sap_activate`](tools/sap_activate.md) — canonical write-gated activation facade (`object`, `objects`, `package`)
- [`sap_write`](tools/sap_write.md) — canonical write-gated object-creation/source-write/delete/clone/checkin facade (`create_object_with_source`, `update_source`, `edit_method`, `delete_object`, `clone_object`, `checkin_dry_run`, `checkin_apply`)
- [`sap_transport`](tools/sap_transport.md) — canonical transport facade (`inspect_current`, `list`, `inspect`, `objects`, `metadata`, write-gated `create_task`, `create_request_with_task`, `release`, `reassign`, `update`, and destructive `delete`)

These eight tools form the default production surface (`facade`). The explicit `hyperfocused` surface does not register them by name; it exposes their implemented canonical action matrix through the single `sap` tool with fully qualified action enum entries. The fine-grained tools catalogued below are the advanced surface: they appear only when `MCP_TOOL_SURFACE` / `--tool-surface` is `full` or `both` and are absent from the default facade surface. No fine-grained capability is removed; the advanced tools remain fully supported through the explicit escape hatches.

### Discovery & system

- [`discovery`](tools/discovery.md) — list available ADT services
- [`system_info`](tools/system_info.md) — SAP system / session information
- [`get_installed_components`](tools/get_installed_components.md) — installed software components
- [`get_features`](tools/get_features.md) — enabled ADT feature toggles
- [`lookup_user`](tools/lookup_user.md) — resolve an SAP user

### Search & navigation

- [`search_objects`](tools/search_objects.md) — quick search (object name prefix)
- [`get_object`](tools/get_object.md) — fetch an object's metadata by URI
- [`grep_objects`](tools/grep_objects.md) — regex search over source
- [`grep_packages`](tools/grep_packages.md) — regex search across packages
- [`find_definition`](tools/find_definition.md) — jump to symbol definition
- [`find_references`](tools/find_references.md) — find references to a symbol
- [`get_callers_of`](tools/get_callers_of.md) — callers of a function/method
- [`get_callees_of`](tools/get_callees_of.md) — callees of a function/method
- [`get_object_structure`](tools/get_object_structure.md) — outline / structure
- [`get_type_hierarchy`](tools/get_type_hierarchy.md) — class / interface hierarchy
- [`pretty_print`](tools/pretty_print.md) — format ABAP source

### Source code

- [`get_source`](tools/get_source.md) — read source code
- [`update_source`](tools/update_source.md) — write source (lock-aware)
- [`activate_object`](tools/activate_object.md) — activate an object
- [`activate_package`](tools/activate_package.md) — activate a whole package
- [`check_syntax`](tools/check_syntax.md) — syntax check
- [`lock_object`](tools/lock_object.md) — acquire an edit lock
- [`unlock_object`](tools/unlock_object.md) — release an edit lock
- [`run_unit_tests`](tools/run_unit_tests.md) — AUnit execution
- [`get_test_classes`](tools/get_test_classes.md) — list unit-test classes
- [`run_abap`](tools/run_abap.md) — ad-hoc ABAP execution
- [`run_query`](tools/run_query.md) — data preview

### Objects – generic CRUD

- [`create_object`](tools/create_object.md) — create PROG / CLAS / INTF / FUGR / DEVC / …
- [`delete_object`](tools/delete_object.md) — delete an object
- [`clone_object`](tools/clone_object.md) — duplicate an object
- [`get_include`](tools/get_include.md) — read a class / program include
- [`create_package`](tools/create_package.md) — create a DEVC package
- [`get_package`](tools/get_package.md) — read package metadata
- [`stat_package`](tools/stat_package.md) — package statistics
- [`list_package_objects`](tools/list_package_objects.md) — enumerate package contents

### Function groups & modules

- [`get_function_group`](tools/get_function_group.md) — read FUGR metadata
- [`get_function`](tools/get_function.md) — read a function module
- [`create_function_group`](tools/create_function_group.md) — create FUGR
- [`create_function_module`](tools/create_function_module.md) — create FM
- [`delete_function_module`](tools/delete_function_module.md) — delete FM

### DDIC

- [`get_domain`](tools/get_domain.md) — read a DOMA domain
- [`get_data_element`](tools/get_data_element.md) — read a DTEL data element
- [`get_structure`](tools/get_structure.md) — read a structure
- [`get_table`](tools/get_table.md) — read a TABL table
- [`get_table_contents`](tools/get_table_contents.md) — preview rows

### CDS

- [`get_cds_ddl`](tools/get_cds_ddl.md) — read a CDS DDL view (DDLS)
- [`get_cds_dcl`](tools/get_cds_dcl.md) — read a CDS DCL role (DCLS)

### RAP / services

- [`get_bdef`](tools/get_bdef.md), [`create_bdef`](tools/create_bdef.md), [`delete_bdef`](tools/delete_bdef.md) — behavior definitions
- [`get_srvd`](tools/get_srvd.md), [`create_srvd`](tools/create_srvd.md), [`delete_srvd`](tools/delete_srvd.md) — service definitions
- [`get_srvb`](tools/get_srvb.md), [`create_srvb`](tools/create_srvb.md), [`delete_srvb`](tools/delete_srvb.md) — service bindings
- [`publish_service_binding`](tools/publish_service_binding.md) — publish a binding
- [`unpublish_srvb`](tools/unpublish_srvb.md) — unpublish a binding

### BAdI

- [`get_badi`](tools/get_badi.md) — read a BAdI implementation
- [`create_badi`](tools/create_badi.md) — create a BAdI implementation
- [`delete_badi`](tools/delete_badi.md) — delete a BAdI implementation

### CTS transports

- [`cts_list_transports`](tools/cts_list_transports.md) — list transports of a user
- [`cts_search_transports`](tools/cts_search_transports.md) — search with filters
- [`cts_get_transport`](tools/cts_get_transport.md) — read a transport
- [`cts_create_transport`](tools/cts_create_transport.md) — create a transport
- [`cts_update_transport`](tools/cts_update_transport.md) — update a transport
- [`cts_release_transport`](tools/cts_release_transport.md) — release a transport
- [`cts_reassign_transport`](tools/cts_reassign_transport.md) — reassign owner
- [`cts_delete_transport`](tools/cts_delete_transport.md) — delete a transport

### ATC

- [`atc_run`](tools/atc_run.md) — run ATC checks on an object / package

### gCTS (git-enabled CTS)

- [`gcts_list_repos`](tools/gcts_list_repos.md), [`gcts_get_repo`](tools/gcts_get_repo.md)
- [`gcts_create_repo`](tools/gcts_create_repo.md), [`gcts_clone_repo`](tools/gcts_clone_repo.md), [`gcts_delete_repo`](tools/gcts_delete_repo.md)
- [`gcts_list_branches`](tools/gcts_list_branches.md), [`gcts_create_branch`](tools/gcts_create_branch.md)
- [`gcts_checkout_branch`](tools/gcts_checkout_branch.md), [`gcts_switch_branch`](tools/gcts_switch_branch.md)
- [`gcts_commit`](tools/gcts_commit.md), [`gcts_log`](tools/gcts_log.md), [`gcts_pull`](tools/gcts_pull.md)
- [`gcts_config`](tools/gcts_config.md)

### abapGit

- [`get_git_types`](tools/get_git_types.md) — list serializable object types
- [`git_export`](tools/git_export.md) — export to abapGit format

### Import / checkin

- [`import_object`](tools/import_object.md), [`import_package`](tools/import_package.md), [`import_transport`](tools/import_transport.md)
- [`checkin`](tools/checkin.md) — push local files to SAP (inverse of import)

### STRUST (SSL certificates)

- [`list_pses`](tools/list_pses.md), [`list_certs`](tools/list_certs.md)
- [`upload_cert`](tools/upload_cert.md), [`delete_cert`](tools/delete_cert.md)

### Fiori Launchpad

- [`list_flp_catalogs`](tools/list_flp_catalogs.md)
- [`list_flp_groups`](tools/list_flp_groups.md)
- [`list_flp_tiles`](tools/list_flp_tiles.md)
- [`get_flp_tile`](tools/get_flp_tile.md)

### RFC

- [`call_rfc`](tools/call_rfc.md) — invoke a classic RFC via SOAP-over-HTTP

## Architecture notes

- **Dual state model.** stdio is stateless; Streamable HTTP is session-scoped and caches `AdtClient` per MCP session.
- **Session lifecycle (HTTP).** The session-connect operation binds a SAP client to an MCP session — `sap_admin` action `connect` in the default facade surface, or fine-grained `sap_connect` in explicit `full`/`both`. Disconnect uses the corresponding alias (`sap_admin` action `disconnect` or fine-grained `sap_disconnect`); transport close / TTL also releases locks and tears down the SAP session.
- **Schema-driven.** For typed contract paths, ADT request bodies and response parsing go through schemas in `@abapify/adt-schemas` — never a manual ADT XML parser. Raw `client.fetch` ADT paths such as `pretty_print` and `run_query`, plus the RFC SOAP transport outside `/sap/bc/adt/*`, are explicit exceptions.
- **Contract-backed.** SAP-facing fine-grained tools delegate to typed contracts and shared services where endpoint contracts exist; documented raw `client.fetch` paths are explicit exceptions. Canonical facade composite actions may orchestrate multiple underlying typed paths; local-only quality actions and MCP session-lifecycle actions do not perform SAP I/O. Raw object or transport URI escape hatches are rejected; the `get_source_version` `uri` input is a narrow exception outside destination mode and is constrained to a validated server-relative `/sap/bc/adt/` path, with a size-bounded source read.
- **Mock server for testing.** `createMockAdtServer()` starts an in-process HTTP server backed by fixtures; see `packages/adt-mcp/tests/integration.test.ts` for examples.

## Known limitations

- **stdio credentials in arguments.** Stateless stdio calls include connection parameters in each invocation.
- **HTTP session affinity required.** Streamable HTTP clients must preserve and resend `Mcp-Session-Id`.
- **No streaming.** Tools return a single JSON blob; long-running operations (package import, ATC runs) do not stream progress.

## See also

- [adt-mcp package AGENTS guide](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/AGENTS.md) — internal conventions
- [CLI overview](../cli/overview.md) — same contracts, CLI surface
