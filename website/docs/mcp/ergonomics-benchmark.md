---
title: MCP Ergonomics Benchmark
sidebar_position: 2
description: How to read and rerun the deterministic MCP surface benchmark.
---

# MCP Ergonomics Benchmark

The repository ships a deterministic, offline benchmark for the current default fine-grained MCP tool surface, the implemented explicit-opt-in partial facade, and a clearly labelled projection of the remaining full intent-based facade shape.

Generated artifacts:

- [Human-readable benchmark report](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/benchmark/generated/mcp-ergonomics-benchmark.md)
- [Machine-readable JSON artifact](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/benchmark/generated/mcp-ergonomics-benchmark.json)
- [Benchmark source](https://github.com/abapify/adt-cli/tree/main/packages/adt-mcp/src/benchmark)

## What it measures

The runner uses the real `createMcpServer()` registration path, connects through the MCP SDK `InMemoryTransport`, and calls `listTools()` only. It reports:

- exact advertised tool count;
- exact compact serialized `tools/list` result UTF-8 bytes and Unicode characters;
- exact summed input-schema UTF-8 bytes and Unicode characters;
- an approximate token estimate using the explicit `ceil(unicode_characters / 4)` heuristic;
- minimum scripted `tools/call` round trips for canonical agent tasks;
- canonical task coverage by the current advertised surface;
- a real-registration measurement of the implemented partial `sap_admin`/`sap_read`/`sap_search`/`sap_navigate`/`sap_quality`/`sap_activate`/`sap_write`/`sap_transport` facade in explicit `facade` mode;
- a projection-only comparison for the full proposed `sap_read`, `sap_search`, `sap_write`, `sap_activate`, `sap_quality`, `sap_transport`, `sap_navigate`, and `sap_admin` shape.

## Evidence boundaries

The benchmark does **not** contact or validate a live SAP system. Canonical round trips are curated correct scripted sequences, not real LLM agent success rates. Tool-selection error rate is **not measured** and is not inferred from static schema metrics. The implemented `sap_admin`/`sap_read`/`sap_search`/`sap_navigate`/`sap_quality`/`sap_activate`/`sap_write`/`sap_transport` measurement is real registration evidence for that partial experimental slice only; quality covers `syntax_check`, local-only `lint`, local-only `lint_and_fix`, local-only `list_rules`, safe-execute `unit_tests`, and safe-execute `atc_run`, activation covers only `object`/`objects`/`package`, `sap_write` covers the `create_object_with_source` composite plus `update_source`/`edit_method`, write-gated object delete and clone actions, and two-phase `checkin_dry_run`/`checkin_apply`, and transport covers read-only `inspect_current`/`list`/`inspect`/`objects`/`metadata` plus write-gated `create_task`, `create_request_with_task`, `release`, `reassign`, `update`, and destructive `delete`. Activation, source writing, and transport creation/release/reassignment/update/delete mutate SAP state and are write-gated. `sap_admin` implements exact MCP transport-session lifecycle `connect`/`disconnect` aliases plus read-only `system_info`/`discovery`, typed `flp_list_catalogs`/`flp_list_groups`/`flp_list_tiles`/`flp_get_tile` and `certificates_list_pses`/`certificates_list` actions, and write/destructive-delete-gated `certificates_upload`/`certificates_delete` mutations; `connect`/`disconnect` have no CLI counterpart and are not SAP repository operations. `gcts`, `rfc`, coarse `certificates` dispatch, ancillary-service administration beyond those typed FLP/STRUST actions, coarse `flp` dispatch, and generic operation dispatch are not implemented and remain projection-only or unimplemented. The complete multi-tool intent facade remains projection data as a whole, and other task-management transport facade actions remain projection-only. `sap_navigate`, `sap_quality`, `sap_activate`, `sap_write`, and `sap_transport` remain in the projection as target end-state modeling even though partial slices are implemented; facade ATC is implemented, quality `lint_and_fix`/`list_rules` are implemented local-only lint helper actions, create_object_with_source is implemented without activation or rollback, and object delete/clone facade actions are implemented without confirmation, activation, or rollback semantics.

## Rerun the benchmark

From the repository root:

```bash
# Regenerate the JSON and Markdown artifacts
bunx nx run adt-mcp:mcp-ergonomics:update --skip-nx-cache

# Fail if the committed artifacts no longer match the real tool surface
bunx nx run adt-mcp:mcp-ergonomics:check --skip-nx-cache
```

The artifacts contain no timestamps or random values. A tool registration, description, or input-schema change makes the freshness check fail until the artifacts are regenerated.

## Regression coverage

`packages/adt-mcp/tests/mcp-ergonomics-benchmark.test.ts` validates canonical task coverage, evidence paths, implemented-partial versus projection-only labelling, absence of facade tools from the default surface, presence of the implemented partial administration facade tool in the measured partial surface, prominent evidence boundaries, and byte-for-byte artifact freshness.
