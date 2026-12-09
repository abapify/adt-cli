# Design: Canonical Facade as Default MCP Tool Surface

## Context

`resolveMcpToolSurface` in `packages/adt-mcp/src/lib/tool-surface.ts` is the single resolution point shared by stdio server construction (`createMcpServer`), HTTP server construction (`startHttpServer`), and the `adt-mcp-http` bin. Registration ownership stays in the existing tool-surface registry pattern in `packages/adt-mcp/src/lib/tools/index.ts`; no facade registration logic is duplicated.

## Decisions

### Default resolution flip, precedence unchanged

- The absent default in `resolveMcpToolSurface` changes from `full` to `facade`. Resolution order is unchanged: explicit server options win over `MCP_TOOL_SURFACE`, which wins over the absent default. Invalid values throw `McpToolSurfaceConfigError` before any listener starts, exactly as today.
- The three exact modes are preserved: `facade` (canonical production default), `full` (explicit advanced fine-grained-only escape hatch), `both` (explicit transitional/debug surface). Mode parsing is unchanged.
- Internal registration helper defaults (`registerToolDefinitions`, `registerTools`) align to `facade` so embedded construction that bypasses the resolver still matches the production default.

### Facade truthfulness boundaries

- The facade is canonical for the modeled intent surface, not a replacement for every fine-grained/advanced tool. Fine-grained tools remain fully available through explicit `full`/`both`.
- Complete coverage is claimed only for the currently modeled projection actions. `sap_admin` implements every typed projection action except the deliberately unimplemented coarse `gcts` action; coarse `certificates`/`flp` dispatch and generic `operation`/`parameters` dispatch remain deliberately unimplemented because they weaken validation/write-safety. Unlisted actions fail closed.
- Composite creation and clone actions never activate; `checkin_apply` preserves the shared activation behavior controlled by `activate` (default true). Composite actions add no rollback beyond the shared fine-grained behavior. `sap_navigate` `impact` is a deterministic client-side references+callers composite, not SAP-native transitive closure.

### Benchmark redesign (artifact schema v4)

- Three surfaces are measured through the real registration path with explicit surface modes: `fullFineGrainedBaseline` (explicit `full`), `productionFacade` (explicit `facade`, status `implemented_production_default`), and `optimizedProjection` (status `optimized_projection_target`).
- The comparison headline is baseline versus production facade. The projection remains a compact end-state schema-cost target only; no implemented facade action is projection-only.
- `facadeActionCoverage` mechanically proves per canonical projected step that the facade tool exists in the implemented surface and the action is present in the actual `tools/list` action enum captured from the real registration payload. It also compares both directions between production action enums and the optimized projection action model: projection actions missing from production (after documented exclusions) and production actions absent from the projection are deterministic coverage failures. `sap_admin` is compared exactly against implemented typed actions; projected coarse `gcts` is documented under `intentionallyUnimplemented` rather than counted as missing coverage.
- Initial ratchet schema budgets are explicit constants (`FACADE_SCHEMA_BUDGETS`) enforced in the benchmark test and the `mcp-ergonomics:check` command with deterministic failure messages. They are initial ratchet budgets, not proof of optimal ergonomics; truthful size reductions do not loosen them.
- Canonical task field names (`currentSequence`/`projectedSequence`) are retained for continuity; the artifact semantics text explains that `currentSequence` is the fine-grained baseline and `projectedSequence` is the now-implemented facade sequence.

### Test and embedded-consumer migration policy

- Tests of fine-grained tools explicitly configure `full` or `both`; default-surface tests assert the facade intentionally. Assertions are not weakened to pass.
- HTTP/invocation/changeset/destination integration tests that exercise fine-grained tools select the advanced surface explicitly through the shared test fixture or per-server options.
- Embedded consumers whose contracts are exact fine-grained tool names opt into the advanced surface explicitly instead of silently depending on the pre-migration default. The signed ADT Server MCP sidecar selects `full` because invocation constraints authorize exact fine-grained operation names such as `get_object`; Pilot workflow tests/examples and local development configuration select `full` because the current workflow calls `list_package_objects`, `cts_get_transport`, and `atc_run` by name. This preserves behavior without weakening the facade-first production default.

## Risks

- Pre-1.0 breaking surface migration: clients relying on fine-grained tool names without configuring a surface must opt into `full` or `both`. Documented in README, deployment doc, and website docs.
- No live SAP validation is performed or claimed; all evidence is mock/fixture/registration evidence.
