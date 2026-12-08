# Tasks

## 1. Shared ATC operation and facade

- [x] 1.1 Extract fine-grained `atc_run` behavior into shared operation code without changing valid fine-grained behavior.
- [x] 1.2 Extend `sap_quality` with exactly `atc_run` as the fourth action and dispatch it to the shared implementation.
- [x] 1.3 Validate action-specific input before client resolution/SAP I/O, including canonical nested scope, optional variant, irrelevant union fields, and raw URI rejection.

## 2. Enforcement and inventory

- [x] 2.1 Classify facade `atc_run` as `safe_execute` while syntax/lint remain read and AUnit remains safe-execute.
- [x] 2.2 Allow signed operation identity `atc_run` on exactly the `atc_run` and `sap_quality` safe-execute surfaces; keep AUnit surface identity unchanged.
- [x] 2.3 Reuse exact scoped ATC canonical object-key/count/variant comparison for facade dispatch and keep package/transport scopes, mismatched grants, read grants, and wrong surfaces fail-closed.
- [x] 2.4 Add exact `sap_quality#atc_run` binding to `sap.execution.atc_run` without weakening fine-grained or CLI bindings.
- [x] 2.5 Expose facade ATC nested scope evidence in invocation construction with exact object/package/transport evidence where knowable and fail-closed omission where unknowable.

## 3. Tests

- [x] 3.1 Add facade/fine-grained ATC output parity for canonical objects scope using existing mock fixtures.
- [x] 3.2 Add validation-before-client-resolution tests and update the irrelevant-field matrix coverage for every quality action.
- [x] 3.3 Update exact enum/surface matrix/docs projection tests, including scoped read projection excluding ATC/AUnit.
- [x] 3.4 Update write-safety posture, exact facade action binding, and invocation evidence tests.
- [x] 3.5 Add scoped execution tests for exact ATC grant, wrong object keys, package/transport scope, exact package-object expansion, object-count mismatch, read grant, AUnit grant, wrong surface, and syntax/lint fail-closed.
- [x] 3.6 Run existing ATC/AUnit regression tests and real existing CLI/MCP parity tests only where corresponding behavior is already covered.

## 4. Benchmark and documentation

- [x] 4.1 Update benchmark source text so implemented ATC is truthfully distinguished from projection-only `lint_and_fix`/`list_rules` and remaining complete quality behavior.
- [x] 4.2 Regenerate benchmark artifacts through `bunx nx run adt-mcp:mcp-ergonomics:update`.
- [x] 4.3 Update generated/owned documentation inputs and verify freshness checks/website build if docs shape changed.

## 5. Verification

- [x] 5.1 Run strict OpenSpec validation for this change.
- [x] 5.2 Run focused tests plus affected Nx test/typecheck/lint/build targets.
- [x] 5.3 Run formatting and `git diff --check`; leave edits uncommitted.
