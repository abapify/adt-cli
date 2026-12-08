# Tasks

## 1. Facade operation implementation

- [x] 1.1 Add a thin shared MCP transport operation wrapper for `CtsTransportLifecycleService.createTask` without copying service, verification, normalization, or ADK logic.
- [x] 1.2 Extend `sap_transport` with exactly one additional action `create_task` and preserve the exact enum order `inspect_current`, `list`, `inspect`, `objects`, `metadata`, `create_task`.
- [x] 1.3 Validate required path-safe `transport` and required SAP `owner` before client resolution or SAP I/O, reusing the shared owner-token predicate and accepting dotted names while rejecting wildcard/malformed values.
- [x] 1.4 Reject irrelevant fields, transport create/update-shaped fields, unknown non-create_task payload fields, and raw URI escape hatches before execution.

## 2. Safety catalogues and invocation evidence

- [x] 2.1 Classify `sap_transport/create_task` as `write` in the operation-class catalogue and update action projection tests.
- [x] 2.2 Bind facade `create_task` to existing write-safety inventory entry `sap.transport.task.create` without creating a duplicate inventory identity.
- [x] 2.3 Preserve exact caller-supplied transport evidence in write-safety invocation construction and rename/restructure transport facade invocation helpers if the read-only name becomes misleading.
- [x] 2.4 Add regression coverage for default read-only denial, explicit write/transport-mutation opt-in admission, exact transport evidence, and continued unknown/denied projection-only actions such as `release`.

## 3. Facade, CLI parity, and regression tests

- [x] 3.1 Add facade integration coverage proving success delegates to shared task creation and returns exactly `status`, `transport`, `task`, `owner` through mock fixtures.
- [x] 3.2 Add validation-order tests for missing/blank/malformed transport and owner, dotted owner acceptance, wildcard owner rejection, irrelevant fields, unknown fields, and raw URI escape hatches before client resolution.
- [x] 3.3 Add real CLI↔MCP parity coverage for canonical `adt cts tr task create <transport> <owner> --json` and `sap_transport/create_task` using reset mock state.
- [x] 3.4 Add regression coverage for existing `inspect_current`, `list`, `inspect`, `objects`, and `metadata` behavior and their read classification.

## 4. Benchmark and documentation

- [x] 4.1 Update benchmark source truthfully: `create_task` is implemented and write-gated; composite `create_request_with_task` plus update/release/delete/reassign remain projection-only.
- [x] 4.2 Regenerate benchmark artifacts through `bunx nx run adt-mcp:mcp-ergonomics:update` and verify with `bunx nx run adt-mcp:mcp-ergonomics:check`.
- [x] 4.3 Update hand-written documentation source sections where owned, regenerate MCP/website docs through owning generators, and run docs checks/builds.
- [x] 4.4 State explicitly in docs/specs that this is the first mutating transport facade action, default read-only denial remains, exact transport policy evidence is required, and no live SAP/BTP validation is claimed.

## 5. Verification

- [x] 5.1 Run `bunx openspec validate add-mcp-transport-create-task --strict`.
- [x] 5.2 Run focused adt-mcp transport facade/write-safety/scope/parity tests.
- [x] 5.3 Run `bunx nx run-many -t test,typecheck,lint,build -p adt-services,adt-mcp,adt-cli --skip-nx-cache`.
- [x] 5.4 Run formatting write/check and `git diff --check`.
