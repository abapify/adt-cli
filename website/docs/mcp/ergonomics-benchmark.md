---
title: MCP Ergonomics Benchmark
sidebar_position: 2
description: How to read and rerun the deterministic MCP surface benchmark.
---

# MCP Ergonomics Benchmark

The repository ships a deterministic, offline benchmark for the explicit advanced full fine-grained MCP tool surface, the canonical implemented production facade (the default surface), the explicit implemented hyperfocused opt-in surface, and a clearly labelled optimized projection of the end-state compact facade schema shape.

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
- canonical task coverage by the full fine-grained baseline surface;
- a real-registration measurement of the implemented production facade — `sap_admin`/`sap_read`/`sap_search`/`sap_navigate`/`sap_quality`/`sap_activate`/`sap_write`/`sap_transport` — in explicit `facade` mode, independent of the developer machine's `MCP_TOOL_SURFACE`;
- a comparison of the full fine-grained baseline against the implemented production facade for tool count, serialized sizes, approximate tokens, and canonical scripted round trips;
- exact byte/character and approximate-heuristic-token comparisons for the explicit hyperfocused surface against both the full baseline and production facade, without claiming round-trip changes or a fixed ARC token number;
- a mechanical action-coverage proof in both directions: for every canonical projected scripted step, the facade tool exists in the implemented surface and its `action` is present in that tool's actual `tools/list` action enum; production and optimized projection action models must also align exactly after the projected coarse `gcts` action is documented as an intentional exclusion rather than missing coverage;
- an initial ratchet schema budget enforced in CI (see the artifact for exact constants);
- an optimized-projection measurement of the compact end-state schema shape as a cost target only.

## Evidence boundaries

The benchmark does **not** contact or validate a live SAP system. Canonical round trips are curated correct scripted sequences, not real LLM agent success rates. Tool-selection error rate is **not measured** and is not inferred from static schema metrics. The production facade measurement is real registration evidence for the canonical default surface; the facade provides complete coverage for the currently modeled projection actions. Quality covers `syntax_check`, local-only `lint`, local-only `lint_and_fix`, local-only `list_rules`, safe-execute `unit_tests`, and safe-execute `atc_run`; activation covers `object`/`objects`/`package`; `sap_write` covers the `create_object_with_source` composite plus `update_source`/`edit_method`, write-gated object delete and clone actions, and two-phase `checkin_dry_run`/`checkin_apply`; transport covers read-only `inspect_current`/`list`/`inspect`/`objects`/`metadata` plus write-gated `create_task`, `create_request_with_task`, `release`, `reassign`, `update`, and destructive `delete`. Activation, source writing, and transport creation/release/reassignment/update/delete mutate SAP state and are write-gated. `sap_admin` implements exact MCP transport-session lifecycle `connect`/`disconnect` aliases plus read-only `system_info`/`discovery`, typed FLP/STRUST actions, write/destructive-delete-gated certificate mutations, external-side-effects-gated `rfc`, and the typed gCTS actions; `connect`/`disconnect` have no CLI counterpart and are not SAP repository operations. Coarse `gcts`, coarse `certificates` dispatch, coarse `flp` dispatch, and generic `operation`/`parameters` dispatch are deliberately unimplemented and fail closed — generic dispatch weakens validation and write-safety, and gCTS/RFC operations are exposed as exact typed actions instead. Composite creation and clone actions never activate; `checkin_apply` preserves the shared activation behavior controlled by `activate` (default true). Composite actions add no rollback beyond the shared fine-grained behavior. `sap_navigate` `impact` is a deterministic client-side references+callers composite, not SAP-native transitive closure. Hyperfocused is explicit opt-in, not the default. It measures the real one-tool `sap` registration schema; that schema is intentionally compact and less instructive, while runtime validation remains typed and canonical. Destination/scoped execution is unsupported for hyperfocused in this slice. The optimized projection is a compact end-state schema-cost target only; no implemented facade action is projection-only.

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

`packages/adt-mcp/tests/mcp-ergonomics-benchmark.test.ts` validates canonical task coverage, evidence paths, production-facade, hyperfocused, and optimized-projection labelling, absence of facade tools from the explicit full fine-grained baseline surface, mechanical action coverage against actual `tools/list` action enums in both directions, the intentional coarse `gcts` exclusion, initial ratchet schema budget enforcement, prominent evidence boundaries, and byte-for-byte artifact freshness. `adt-mcp:mcp-ergonomics:check` fails stale artifacts, schema-budget violations, and production/projection facade action coverage mismatches.
