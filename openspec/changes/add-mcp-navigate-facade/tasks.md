# Tasks

## 1. Shared operations and facade tool

- [x] 1.1 Extract reusable navigation operation logic from `find_definition`, `find_references`, `get_callers_of`, `get_callees_of`, and `get_type_hierarchy` without changing fine-grained behavior.
- [x] 1.2 Implement production `sap_navigate` with exactly `definition`, `references`, `callers`, `callees`, `impact`, and `type_hierarchy` actions.
- [x] 1.3 Validate action-specific required inputs and bounded `maxResults` before client resolution or SAP I/O; reject raw URI escape hatches and irrelevant result bounds.
- [x] 1.4 Implement `impact` as an explicitly labeled deterministic references+callers composite over one resolved target client.

## 2. Registration and enforcement

- [x] 2.1 Register `sap_navigate` only in `facade` and `both` surfaces through normal `server.tool` wrappers.
- [x] 2.2 Add exact `sap_navigate` actionClasses rows to `MCP_TOOL_SCOPE_CATALOGUE` with every action classified read.
- [x] 2.3 Pass facade actions through MCP write-safety invocation construction and destination-mode raw URI strict schema metadata.
- [x] 2.4 Add source-backed read inventory controls for all implemented navigation facade actions.

## 3. Tests

- [x] 3.1 Add facade validation-before-client-resolution coverage.
- [x] 3.2 Add mock/fixture delegation and result-parity coverage with fine-grained navigation tools.
- [x] 3.3 Update tool-surface, destination catalogue/projection, and write-safety tests.
- [x] 3.4 Update CLI/MCP parity tests for definition, references, callers, and callees without inventing parity for impact or type hierarchy.

## 4. Benchmark and documentation

- [x] 4.1 Generalize benchmark implemented-facade representation honestly for read/search/navigation while preserving projection-only boundaries for unimplemented facade tools.
- [x] 4.2 Regenerate committed benchmark artifacts through the owning update target.
- [x] 4.3 Regenerate MCP reference documentation through the docs generator and update user-facing partial-facade text.

## 5. Verification

- [x] 5.1 Run strict OpenSpec validation for this change.
- [x] 5.2 Run required Nx test/typecheck/lint/build targets for adt-services, adt-mcp, and adt-cli.
- [x] 5.3 Run benchmark freshness/check and website docs generation/check/build targets.
- [x] 5.4 Run formatting and `git diff --check`.
