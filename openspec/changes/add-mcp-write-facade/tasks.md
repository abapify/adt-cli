# Tasks

## 1. Shared operation and facade tool

- [x] 1.1 Extract reusable source-write operation logic from `update_source` without changing fine-grained behavior.
- [x] 1.2 Implement production `sap_write` with exactly `update_source` and `edit_method` actions.
- [x] 1.3 Validate action-specific required inputs before client resolution or SAP I/O; reject raw URI escape hatches, irrelevant union fields, and invalid empty selectors.

## 2. Registration and enforcement

- [x] 2.1 Register `sap_write` only in `facade` and `both` surfaces through normal `server.tool` wrappers.
- [x] 2.2 Add exact `sap_write` actionClasses rows to `MCP_TOOL_SCOPE_CATALOGUE` with both actions classified write.
- [x] 2.3 Pass facade actions through MCP write-safety invocation construction and destination-mode raw URI strict schema metadata.
- [x] 2.4 Add source-backed object source-write inventory bindings for both implemented facade actions and keep scoped write envelopes fail-closed.

## 3. Tests

- [x] 3.1 Add facade validation-before-client-resolution coverage.
- [x] 3.2 Add write-safety default-denial and explicit write-policy allowance coverage before client resolution or SAP I/O.
- [x] 3.3 Add mock/fixture delegation and result-parity coverage with fine-grained `update_source` full-source update and editMethod.
- [x] 3.4 Update tool-surface, destination catalogue/projection, and write-safety tests.
- [x] 3.5 Update CLI/MCP parity tests only for real corresponding `adt source put` behavior.

## 4. Benchmark and documentation

- [x] 4.1 Update benchmark implemented-facade representation honestly for the partial mutating write-gated implementation while keeping create/delete/clone/checkin actions projection-only.
- [x] 4.2 Regenerate committed benchmark artifacts through the owning update target.
- [x] 4.3 Regenerate MCP reference documentation through the docs generator and update user-facing partial-facade text if required.

## 5. Verification

- [x] 5.1 Run strict OpenSpec validation for this change.
- [x] 5.2 Run required Nx test/typecheck/lint/build targets for adt-services, adt-mcp, and adt-cli.
- [x] 5.3 Run benchmark freshness/check and website docs generation/check/build targets.
- [x] 5.4 Run formatting and `git diff --check`.
