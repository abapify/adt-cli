# Tasks

## 1. Shared AUnit operation and facade

- [x] 1.1 Extract fine-grained `run_unit_tests` behavior into shared operation code without changing valid fine-grained behavior.
- [x] 1.2 Extend `sap_quality` with exactly `unit_tests` as the third action and dispatch it to the shared implementation.
- [x] 1.3 Validate action-specific input before client resolution/SAP I/O, including non-empty objectName, coverage disagreement, irrelevant union fields, and raw URI rejection.

## 2. Enforcement and inventory

- [x] 2.1 Classify facade `unit_tests` as `safe_execute` while syntax/lint remain read.
- [x] 2.2 Reuse the exact scoped `run_unit_tests` resource/policy comparison for facade dispatch and keep unsupported scoped shapes fail-closed.
- [x] 2.3 Admit signed scoped policies that name `sap_quality` only when their operation identity is `run_unit_tests`; reject ATC/wrong-operation drift.
- [x] 2.4 Add exact `sap_quality#unit_tests` binding to `sap.execution.unit_tests` without weakening fine-grained bindings.

## 3. Tests

- [x] 3.1 Add facade/fine-grained no-coverage parity using existing mock fixtures.
- [x] 3.2 Add coverage parity for supported fixtures, including JaCoCo/sonar-generic normalization and disagreement validation.
- [x] 3.3 Add validation-before-client-resolution tests for missing objectName, unknown action, irrelevant fields, and URI escape hatches.
- [x] 3.4 Update enum/surface/docs projection and write-safety posture tests.
- [x] 3.5 Add scoped execution tests for exact grant, object mismatch, missing objectType evidence, coverage mismatch, read grant, ATC grant, and wrong-operation envelope.
- [x] 3.6 Run fine-grained regression and real existing CLI/MCP parity tests only where corresponding CLI behavior exists.

## 4. Benchmark and documentation

- [x] 4.1 Update benchmark source text so implemented unit_tests and projection-only complete quality behavior are truthfully distinguished.
- [x] 4.2 Regenerate benchmark artifacts through `bunx nx run adt-mcp:mcp-ergonomics:update`.
- [x] 4.3 Regenerate docs through `bunx nx run docs-gen:docs:gen` and verify freshness checks/website build if needed.

## 5. Verification

- [x] 5.1 Run strict OpenSpec validation for this change.
- [x] 5.2 Run focused tests plus affected Nx test/typecheck/lint/build targets.
- [x] 5.3 Run formatting and `git diff --check`.
