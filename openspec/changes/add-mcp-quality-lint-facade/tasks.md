# Tasks

## 1. Facade contract and dispatch

- [x] 1.1 Extend `sap_quality` with exactly `lint_and_fix` and `list_rules` after the existing four actions.
- [x] 1.2 Dispatch both actions through the exact shared `executeLintOperation` implementation without changing fine-grained `lint_abap` behavior.
- [x] 1.3 Enforce action-specific input shape and irrelevant-field validation before client resolution or SAP I/O, including `source` rejection for `list_rules` and raw URI rejection everywhere.

## 2. Classification and inventory

- [x] 2.1 Classify `lint_and_fix` and `list_rules` as `read` in the operation-class/scope catalogue.
- [x] 2.2 Add both actions to the exact read-only quality facade inventory binding without adding SAP external mutation or execution bindings.

## 3. Tests

- [x] 3.1 Add facade/fine-grained output parity tests for canonical `lint_and_fix` and `list_rules` inputs.
- [x] 3.2 Add local execution tests proving both actions do not resolve clients or perform SAP I/O.
- [x] 3.3 Add missing `source` validation-before-client-resolution coverage for `lint_and_fix`.
- [x] 3.4 Extend irrelevant union field and raw URI escape-hatch validation coverage.
- [x] 3.5 Update exact action enum, surface matrix, scoped/read projection, write-safety inventory, and documentation projection tests.
- [x] 3.6 Run existing ATC/AUnit/quality regressions.

## 4. Benchmark and documentation

- [x] 4.1 Update benchmark source text so implemented local lint helpers are truthfully distinguished from remaining projection-only facade behavior.
- [x] 4.2 Regenerate benchmark artifacts through `bunx nx run adt-mcp:mcp-ergonomics:update` and verify `mcp-ergonomics:check`.
- [x] 4.3 Update generated MCP/website documentation through owning generators and verify docs checks/website build when applicable.

## 5. Verification

- [x] 5.1 Run strict OpenSpec validation for this change.
- [x] 5.2 Run focused tests plus affected Nx test/typecheck/lint/build targets.
- [x] 5.3 Run formatting, format check, and `git diff --check`; leave edits uncommitted.
