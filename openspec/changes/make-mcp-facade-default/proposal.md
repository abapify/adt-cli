# Make the Canonical MCP Facade the Default Tool Surface

## Why

The approved product parity plan recommends a facade-first MCP architecture while preserving fine-grained tools as an advanced/configurable surface. The canonical facade now has complete coverage for the currently modeled projection actions across `sap_read`, `sap_search`, `sap_navigate`, `sap_quality`, `sap_activate`, `sap_write`, and `sap_transport`; `sap_admin` covers every typed projection action except the deliberately unimplemented coarse `gcts` action. Describing the production facade as partial/experimental is no longer truthful, and keeping the legacy `full` surface as the absent default contradicts the product decision. This is a pre-1.0 breaking default-surface migration, not a removal of capability.

## What changes

- **Default surface flip**: absent/default MCP tool-surface resolution changes from `full` to `facade` in the shared resolver used by stdio and HTTP server construction. Explicit server options continue to win over `MCP_TOOL_SURFACE`; invalid values fail fast exactly as today.
- **Escape hatches preserved**: `full` is the explicit advanced fine-grained-only escape hatch; `both` is the explicit transitional/debug surface. Neither mode is removed or weakened; no fine-grained capability is removed.
- **Truthful facade descriptions**: facade tool descriptions drop misleading `EXPERIMENTAL partial` language in favor of truthful production/canonical language while preserving concise safety/risk warnings and exact action boundaries.
- **Benchmark redesign**: the deterministic ergonomics benchmark explicitly measures the advanced/full fine-grained baseline surface, the implemented production facade surface, and the optimized projection surface. Explicit surface modes keep measurement independent of the developer machine's `MCP_TOOL_SURFACE`. Artifact schema bumps to `mcp-ergonomics-benchmark/v4`; stale `implemented_partial_experimental` language is removed. The headline comparison is full fine-grained baseline versus implemented production facade for tool count, serialized sizes, approximate heuristic tokens, and canonical scripted round trips.
- **Mechanical action coverage proof**: for every canonical projected scripted step, the referenced facade tool must exist in the implemented production facade `tools/list` surface and its `action` must be present in that tool's actual action enum. Production and optimized-projection action models are compared in both directions; `sap_admin` is compared exactly against the implemented typed actions, and the projected coarse `gcts` action is documented as intentionally excluded/unimplemented rather than counted as missing coverage. Generic `operation`/`parameters` dispatch remains deliberately unimplemented because it weakens validation/write-safety.
- **Initial ratchet schema budgets**: production facade total `tools/list` serialized JSON <= 40000 UTF-8 bytes / <= 10000 approximate heuristic tokens; aggregate facade input schemas <= 32000 UTF-8 bytes / <= 8000 approximate heuristic tokens; each individual facade tool input schema <= 15000 UTF-8 bytes / <= 3750 approximate heuristic tokens. These are initial ratchet budgets, not proof of optimal ergonomics, enforced through the benchmark test/check in CI with explicit constants and failure messages.
- **Migration documentation**: README, HTTP deployment doc, and website MCP docs document the new default, the `full`/`both` opt-in for clients relying on fine-grained tool names, precedence, and fail-fast invalid values.
- **Truthful boundaries preserved**: composite creation/clone actions keep their documented no-activation/no-rollback boundaries while `checkin_apply` preserves shared activation behavior controlled by `activate` (default true); `sap_navigate` `impact` remains a deterministic client-side references+callers composite rather than SAP-native transitive closure; no live SAP validation is claimed anywhere.

## Non-goals

- No changes to tool implementations, endpoint behavior, write-safety policy, destination/scoped execution, auth, or session lifecycle semantics.
- No removal or weakening of `full` or `both` modes or any fine-grained tool.
- No implementation of coarse `gcts` dispatch or generic `operation`/`parameters` dispatch.
- No claim that the facade replaces every fine-grained/advanced tool.
- No live SAP validation.
