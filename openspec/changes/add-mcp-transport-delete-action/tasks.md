# Tasks

## 1. Shared typed mutation implementation

- [x] 1.1 Add `CtsTransportLifecycleService.delete` as the single shared mutation implementation and export its input/result types.
- [x] 1.2 Normalize transport identifiers exactly like adjacent lifecycle mutations, delegate through the existing typed contract path, propagate errors, and return exactly `{status:'deleted', transport}`.
- [x] 1.3 Add shared service unit coverage for normalization, delegation, and error propagation without introducing lock semantics.
- [x] 1.4 Encode typed transport document path parameters as exactly one URI path segment and reject blank or exact dot-only identifiers before dispatch.

## 2. CLI and MCP adapters

- [x] 2.1 Refactor canonical `adt cts tr delete` to delegate mutation behavior to the shared service while retaining parsing, pre-delete detail lookup, warning, mandatory confirmation or `-y/--yes`, progress, non-zero/not-found behavior, and compatibility output.
- [x] 2.2 Preserve canonical CLI JSON as `{deleted: transport, success: true}` and document that compatibility decision.
- [x] 2.3 Add `executeTransportDelete` in `transport-operations.ts` and refactor fine-grained `cts_delete_transport` into a thin adapter over it with the shared result shape.

## 3. Facade operation implementation

- [x] 3.1 Extend `SAP_TRANSPORT_ACTIONS` exactly to `inspect_current`, `list`, `inspect`, `objects`, `metadata`, `create_task`, `create_request_with_task`, `release`, `reassign`, `update`, `delete` in that order.
- [x] 3.2 Validate path-safe required `transport` and reject blank, whitespace-padded, non-string, malformed, raw URI, read/list, creation, update, release, reassign, unknown, and irrelevant fields before client resolution or SAP I/O.
- [x] 3.3 Implement explicit static dispatch for delete and exact shared output; add no other facade actions.

## 4. Safety catalogues and invocation evidence

- [x] 4.1 Classify `sap_transport/delete` as `write` in the operation-class catalogue.
- [x] 4.2 Bind facade delete only to existing write-safety inventory identity `sap.transport.request.delete` and add truthful facade/shared-service evidence without a duplicate identity.
- [x] 4.3 Preserve exact caller-supplied transport evidence pre-dispatch and prove default read-only denial before client resolution.
- [x] 4.4 Add regression coverage for full write plus destructive-delete admission, positive/negative transport scope parity with fine-grained delete, and fail-closed scoped/destination behavior.

## 5. Fixture, facade, CLI parity, and regression tests

- [x] 5.1 Make mock fixture DELETE stateful for the addressed transport, retain chronological request evidence, and avoid vacuous always-204 behavior.
- [x] 5.2 Add facade success coverage for exact output, exact DELETE path evidence, and read-back absence after deletion against reset mock fixtures.
- [x] 5.3 Add validation-order tests proving malformed transport and irrelevant/unknown/raw fields fail before client resolution.
- [x] 5.4 Add real CLI↔MCP parity coverage for canonical `adt cts tr delete DEVK900001 -y --json` and facade `sap_transport/delete` against reset mock fixture state.
- [x] 5.5 Preserve or strengthen existing fine-grained `cts_delete_transport` coverage and regression-proof that the mock records/executes DELETE for the addressed transport.

## 6. Benchmark and documentation

- [x] 6.1 Update benchmark canonical source/projection truthfully: delete is implemented and write/destructive-gated; broader task management remains projection-only.
- [x] 6.2 Regenerate benchmark artifacts through the owning Nx target and verify freshness.
- [x] 6.3 Update hand-written MCP README/website documentation source sections only through normal source paths, regenerate owned generated docs, and build the website.
- [x] 6.4 State explicitly that evidence is mock/fixture/static-registration only and not live SAP/BTP validation.

## 7. Verification

- [x] 7.1 Run strict OpenSpec validation for `add-mcp-transport-delete-action`.
- [x] 7.2 Run focused adt-services, adt-mcp, and adt-cli parity tests changed by this slice.
- [x] 7.3 Run `bunx nx run-many -t test,typecheck,lint,build -p adk,adt-contracts,adt-services,adt-mcp,adt-cli --skip-nx-cache`.
- [x] 7.4 Run benchmark update/check and docs generation/check plus website build through owning targets.
- [x] 7.5 Run formatting write/check and `git diff --check`.
