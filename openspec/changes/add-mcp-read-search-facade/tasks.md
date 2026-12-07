# Tasks

## 1. Shared operations and facade tools

- [x] 1.1 Extract reusable read/search operation logic from `get_source`, `get_object`, `get_object_structure`, `get_package`, `system_info`, `search_objects`, `grep_objects`, and `grep_packages` without changing fine-grained behavior.
- [x] 1.2 Implement production `sap_read` with exactly `source`, `object`, `object_structure`, `package_overview`, and `system_info` actions.
- [x] 1.3 Implement production `sap_search` with exactly `objects`, `object_source`, and `packages` actions.
- [x] 1.4 Validate action-specific required inputs deterministically and reject `objectUri`/`objectUris` before client resolution or SAP I/O.

## 2. Tool surface configuration and registration

- [x] 2.1 Add `full | facade | both` tool-surface resolution from server options and `MCP_TOOL_SURFACE`, with `full` as default and fail-fast invalid values.
- [x] 2.2 Wire `MCP_TOOL_SURFACE` into stdio and HTTP server construction and add `--tool-surface` to the HTTP CLI.
- [x] 2.3 Register facade tools through the existing write-safety/destination/scoped registration path.
- [x] 2.4 Add exact `sap_read` and `sap_search` actionClasses rows to `MCP_TOOL_SCOPE_CATALOGUE`.

## 3. Write safety

- [x] 3.1 Pass facade actions through MCP write-safety invocation construction.
- [x] 3.2 Add source-backed read inventory controls for all implemented facade actions without changing write enforcement.

## 4. Benchmark and documentation

- [x] 4.1 Update the ergonomics benchmark to measure the default surface and real facade-mode surface separately while retaining the projection-only full facade comparison.
- [x] 4.2 Regenerate committed benchmark JSON/Markdown through `bunx nx run adt-mcp:mcp-ergonomics:update --skip-nx-cache`.
- [x] 4.3 Update README/docs only for the implemented partial surface and explicitly document remaining out-of-scope facade tools.

## 5. Tests and verification

- [x] 5.1 Add in-memory `listTools` coverage for default/full, facade, both, and invalid surface configuration.
- [x] 5.2 Add facade dispatch integration coverage using the mock/fixture server for representative read and search actions.
- [x] 5.3 Add parity/regression coverage proving fine-grained read/search output behavior remains unchanged after extraction.
- [x] 5.4 Add write-safety tests proving facade reads are admitted under the MCP read-only-safe default without write opt-in.
- [x] 5.5 Add destination/scoped execution tests for exact action projection, read admission, scoped fail-closed behavior, and raw URI rejection.
- [x] 5.6 Keep benchmark freshness tests passing.
- [x] 5.7 Run required Nx test/typecheck/lint/build, benchmark update/check, strict OpenSpec validation, formatting, and `git diff --check` verification.
