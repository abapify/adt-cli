# Tasks

## 1. Facade operation implementation

- [x] 1.1 Add a thin shared MCP transport operation wrapper for `CtsTransportLifecycleService.reassign` without copying lifecycle, verification, normalization, or ADK logic.
- [x] 1.2 Extend `sap_transport` with exactly one additional action `reassign` and preserve the exact enum order `inspect_current`, `list`, `inspect`, `objects`, `metadata`, `create_task`, `create_request_with_task`, `release`, `reassign`.
- [x] 1.3 Validate required path-safe `transport`, required nonblank trimmed `newOwner`, and optional boolean `recursive` before client resolution or SAP I/O.
- [x] 1.4 Reject irrelevant read/list/creation/release/update/delete-shaped fields, raw URI escape hatches, server-generated creation input, and unknown payload fields before execution.
- [x] 1.5 Document that `newOwner` and `recursive` are accepted only by `reassign` and rejected by every other facade action.

## 2. Safety catalogues and invocation evidence

- [x] 2.1 Classify `sap_transport/reassign` as `write` in the operation-class catalogue and update action projection tests.
- [x] 2.2 Bind facade `reassign` to existing write-safety inventory entry `sap.transport.request.reassign` without creating a duplicate inventory identity.
- [x] 2.3 Preserve exact caller-supplied transport plus `newOwner` and boolean `recursive` input evidence in write-safety invocation construction.
- [x] 2.4 Add regression coverage for default read-only denial, explicit write/transport-mutation opt-in admission, exact transport evidence, positive/negative transport scope behavior, and recursive child-task ambiguity/fail-closed behavior matching the fine-grained tool.

## 3. Facade, CLI parity, and regression tests

- [x] 3.1 Add facade integration coverage proving success delegates to shared reassignment and returns exactly the shared `ReassignTransportResult` shape through mock fixtures.
- [x] 3.2 Add validation-order tests for malformed transport, missing/blank/malformed owner, non-boolean recursive, irrelevant fields, unknown fields, and raw URI escape hatches before client resolution.
- [x] 3.3 Add real CLI↔MCP parity coverage for canonical `adt cts tr reassign <transport> <new-owner> --json` and `sap_transport/reassign` using reset mock state.
- [x] 3.4 Preserve and extend destination/scoped registration coverage where existing patterns require it.
- [x] 3.5 Correct mock transport-owner behavior so parent-request reassignment does not implicitly cascade to child tasks, and prove recursive false/true read-back ownership boundaries.

## 4. Benchmark and documentation

- [x] 4.1 Update benchmark source truthfully: `reassign` is implemented and write-gated; update/delete remain projection-only.
- [x] 4.2 Regenerate benchmark artifacts through the owning Nx target and verify freshness.
- [x] 4.3 Update hand-written documentation source sections where owned, regenerate MCP/website docs through owning generators, and build the website if docs content changes.
- [x] 4.4 State explicitly that evidence is mock/fixture/static-registration only and not live SAP/BTP validation.

## 5. Verification

- [x] 5.1 Run `bunx openspec validate add-mcp-transport-reassign-action --strict`.
- [x] 5.2 Run focused adt-mcp transport facade/write-safety/scope/parity tests changed by this slice.
- [x] 5.3 Run `bunx nx run-many -t test,typecheck,lint,build -p adt-services,adt-mcp,adt-cli --skip-nx-cache`.
- [x] 5.4 Run benchmark/docs generation and freshness checks through owning targets.
- [x] 5.5 Run formatting write/check and `git diff --check`.
