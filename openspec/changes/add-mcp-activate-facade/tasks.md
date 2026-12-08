# Tasks

## 1. Shared operations and facade tool

- [x] 1.1 Extract reusable activation operation logic from `activate_object` and `activate_package` without changing fine-grained behavior.
- [x] 1.2 Implement production `sap_activate` with exactly `object`, `objects`, and `package` actions.
- [x] 1.3 Validate action-specific required inputs before client resolution or SAP I/O; reject raw URI escape hatches and omit all other facade actions.

## 2. Registration and enforcement

- [x] 2.1 Register `sap_activate` only in `facade` and `both` surfaces through normal `server.tool` wrappers.
- [x] 2.2 Add exact `sap_activate` actionClasses rows to `MCP_TOOL_SCOPE_CATALOGUE` with all actions classified write.
- [x] 2.3 Pass facade actions through MCP write-safety invocation construction and destination-mode raw URI strict schema metadata.
- [x] 2.4 Add source-backed activation inventory bindings for all implemented facade actions and keep scoped write envelopes fail-closed.

## 3. Tests

- [x] 3.1 Add facade validation-before-client-resolution coverage.
- [x] 3.2 Add write-safety default-denial and explicit activation/write-policy allowance coverage before client resolution or SAP I/O.
- [x] 3.3 Add mock/fixture delegation and result-parity coverage with fine-grained `activate_object` and `activate_package`.
- [x] 3.4 Update tool-surface, destination catalogue/projection, and write-safety tests.
- [x] 3.5 Update CLI/MCP parity tests only where real corresponding CLI behavior exists.

## 4. Benchmark and documentation

- [x] 4.1 Update benchmark implemented-facade representation honestly for the partial mutating activation implementation while preserving projection-only boundaries for unimplemented facade tools.
- [x] 4.2 Regenerate committed benchmark artifacts through the owning update target.
- [x] 4.3 Regenerate MCP reference documentation through the docs generator and update user-facing partial-facade text if required.

## 5. Verification

- [x] 5.1 Run strict OpenSpec validation for this change.
- [x] 5.2 Run required Nx test/typecheck/lint/build targets for adt-services, adt-mcp, and adt-cli.
- [x] 5.3 Run benchmark freshness/check and website docs generation/check/build targets.
- [x] 5.4 Run formatting and `git diff --check`.
