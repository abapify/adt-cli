# Tasks

## 1. Shared operations and facade tool

- [x] 1.1 Extract reusable transport operation logic from `cts_list_transports`, `cts_get_transport`, `cts_transport_objects`, and `cts_transport_metadata` without changing fine-grained behavior.
- [x] 1.2 Implement production `sap_transport` with exactly `list`, `inspect`, `objects`, and `metadata` actions.
- [x] 1.3 Validate action-specific required inputs before client resolution or SAP I/O; reject irrelevant union fields, empty strings, and raw object/transport URI escape hatches.

## 2. Registration and enforcement

- [x] 2.1 Register `sap_transport` only in `facade` and `both` surfaces through normal `server.tool` wrappers.
- [x] 2.2 Add exact `sap_transport` actionClasses rows to `MCP_TOOL_SCOPE_CATALOGUE` with all actions classified read.
- [x] 2.3 Pass facade actions through MCP write-safety invocation construction and destination-mode strict schema metadata where applicable.
- [x] 2.4 Add source-backed read inventory bindings for all implemented facade actions and keep unsupported scoped envelopes fail-closed.

## 3. Tests

- [x] 3.1 Add facade validation-before-client-resolution coverage.
- [x] 3.2 Add exact public action enum and irrelevant-field rejection coverage, including transport/owner/status/trfunction on `list`.
- [x] 3.3 Add mock/fixture delegation and result-parity coverage with fine-grained CTS tools for all four actions.
- [x] 3.4 Add read-only write-safety coverage proving these actions are not denied merely because default read-only write safety is enabled.
- [x] 3.5 Update tool-surface, destination catalogue/projection, scoped fail-closed, and write-safety tests.
- [x] 3.6 Update CLI/MCP parity tests only where real corresponding CLI behavior exists.

## 4. Benchmark and documentation

- [x] 4.1 Update benchmark implemented-facade representation honestly for the partial read-only transport implementation while preserving projection-only boundaries for unimplemented actions/tools.
- [x] 4.2 Regenerate committed benchmark artifacts through the owning update target.
- [x] 4.3 Regenerate MCP reference documentation through the docs generator and update user-facing partial-facade text if required.

## 5. Verification

- [x] 5.1 Run strict OpenSpec validation for this change.
- [x] 5.2 Run required Nx test/typecheck/lint/build targets for adt-services, adt-mcp, and adt-cli.
- [x] 5.3 Run benchmark freshness/check and website docs generation/check/build targets.
- [x] 5.4 Run formatting and `git diff --check`.
