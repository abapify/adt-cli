# Tasks

## 1. Facade operation implementation

- [x] 1.1 Add a thin shared MCP transport operation wrapper for `CtsTransportLifecycleService.release` without copying lifecycle, verification, normalization, or ADK logic.
- [x] 1.2 Extend `sap_transport` with exactly one additional action `release` and preserve the exact enum order `inspect_current`, `list`, `inspect`, `objects`, `metadata`, `create_task`, `create_request_with_task`, `release`.
- [x] 1.3 Validate required path-safe `transport` and optional boolean `releaseAll` before client resolution or SAP I/O, with shared-service default false semantics.
- [x] 1.4 Reject read/list filters, creation/task fields, update/reassign/delete-shaped fields, raw URI fields, irrelevant server-generated creation input, and unknown fields before execution.
- [x] 1.5 Document `releaseAll` precisely as optional only for `release` and rejected by every other facade action.
- [x] 1.6 Return exactly the shared `ReleaseTransportResult` shape with no facade-specific fields.

## 2. Safety and enforcement integration

- [x] 2.1 Classify `sap_transport/release` as `write` in the server operation-class catalogue.
- [x] 2.2 Bind facade `release` to existing inventory identity `sap.transport.request.release` only, preserving fine-grained MCP, canonical CLI, and SDK bindings without a duplicate identity.
- [x] 2.3 Preserve exact caller-supplied `transport` and boolean `releaseAll` as pre-dispatch write-policy evidence.
- [x] 2.4 Prove default read-only denial before client resolution, transport-mutation gate behavior, full opt-in admission, and positive/negative transport scope semantics matching fine-grained `cts_release_transport`.
- [x] 2.5 Preserve destination-admission, audit, and enforcement wrappers; keep scoped execution fail-closed where no truthful write-capable transport-release resource envelope exists.

## 3. Tests and parity

- [x] 3.1 Add resettable mock-server success coverage for facade release, exact output keys/shape, parity with fine-grained MCP output, and explicit `releaseAll` false/true behavior.
- [x] 3.2 Add validation-order coverage for missing/blank/malformed transport, non-boolean `releaseAll`, irrelevant fields, raw URI fields, mutation-shaped fields, and unknown fields before client resolution.
- [x] 3.3 Extend enum/order and destination/scope registration coverage for implemented read/write action projections.
- [x] 3.4 Add real CLI↔MCP parity coverage for canonical `adt cts tr release <transport> --json` and `sap_transport/release` using reset mock state and exact JSON comparison.
- [x] 3.5 Preserve existing tests without snapshot weakening or deletion.

## 4. Benchmark and documentation

- [x] 4.1 Update benchmark canonical source and facade projection truthfully: `release` is implemented while update/delete/reassign remain projection-only.
- [x] 4.2 Regenerate benchmark artifacts through `bunx nx run adt-mcp:mcp-ergonomics:update` and verify with `bunx nx run adt-mcp:mcp-ergonomics:check`.
- [x] 4.3 Update hand-written MCP README/website sections where owned, regenerate MCP/website docs through the owning generator, and run docs checks/builds.
- [x] 4.4 State explicitly that evidence is mock/fixture/static-registration only and not live SAP/BTP validation.

## 5. Verification

- [x] 5.1 Run `bunx openspec validate add-mcp-transport-release-action --strict`.
- [x] 5.2 Run focused adt-mcp transport facade/write-safety/scope/parity tests.
- [x] 5.3 Run `bunx nx run-many -t test,typecheck,lint,build -p adt-services,adt-mcp,adt-cli --skip-nx-cache`.
- [x] 5.4 Run formatting write/check and `git diff --check`.
