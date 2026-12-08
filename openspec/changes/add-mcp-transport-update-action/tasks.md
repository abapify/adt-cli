# Tasks

## 1. Shared typed mutation implementation

- [x] 1.1 Add `CtsTransportLifecycleService.update` as the single shared mutation implementation and export its input/result types.
- [x] 1.2 Preserve description/target CLI support, fine-grained MCP project support, `--from-json`, and the existing `desc` alias; add CLI `--project` input without owner updates.
- [x] 1.3 Implement a narrow typed update-body schema that delegates XML serialization to the generated transport-management schema and fix the typed PUT contract so it accepts a lock-handle query parameter.
- [x] 1.4 Fix the proven ADK lock-propagation gap and prove lock acquisition, PUT lockHandle propagation, and finally-equivalent unlock ordering through resettable mock request evidence.
- [x] 1.5 Use exactly one canonical success JSON shape `{status:'updated', transport, ...supplied update fields}` with optional fields present only when supplied.

## 2. CLI and MCP adapters

- [x] 2.1 Refactor canonical `adt cts tr set` to delegate mutation behavior to the shared service while retaining argument parsing, progress, and output responsibility.
- [x] 2.2 Refactor fine-grained `cts_update_transport` into a thin adapter over the shared operation/service without manual XML or local lock orchestration.
- [x] 2.3 Add `executeTransportUpdate` in `transport-operations.ts` and use it for facade update with output exactly equal to the shared result shape.

## 3. Facade operation implementation

- [x] 3.1 Extend `SAP_TRANSPORT_ACTIONS` exactly to `inspect_current`, `list`, `inspect`, `objects`, `metadata`, `create_task`, `create_request_with_task`, `release`, `reassign`, `update` in that order.
- [x] 3.2 Validate path-safe `transport`, at least one update field, non-string input, and blank/whitespace-padded values before client resolution or SAP I/O.
- [x] 3.3 Reject irrelevant read/list filters, creation/task fields, release/reassign/delete-shaped fields, raw URI fields, server-generated creation input, unknown fields, and irrelevant fields before execution.
- [x] 3.4 Keep explicit static action dispatch and reject update-only fields on every non-update action where those fields are not valid creation input.

## 4. Safety catalogues and invocation evidence

- [x] 4.1 Classify `sap_transport/update` as `write` in the operation-class catalogue.
- [x] 4.2 Bind facade update only to existing write-safety inventory identity `sap.transport.request.update` and update truthful CLI/fine-grained MCP/facade/shared-service/ADK/contract evidence without a duplicate identity.
- [x] 4.3 Preserve exact caller-supplied transport and `description`/`target`/`project` input evidence pre-dispatch for facade and fine-grained MCP.
- [x] 4.4 Add regression coverage for default read-only denial, write-only denial, full write plus transport-mutation admission, exact positive/negative transport scope parity, and production registration behavior.

## 5. Facade, CLI parity, and regression tests

- [x] 5.1 Add facade integration coverage for exact output for description-only, target-only, and project-capable input using reset mock fixtures.
- [x] 5.2 Add validation-order tests proving malformed transport, missing update fields, blank/padded/non-string fields, irrelevant/unknown/raw URI fields, and update-only fields on other actions fail before client resolution.
- [x] 5.3 Add real CLI↔MCP parity coverage comparing canonical `adt cts tr set <transport> --description <text> --json` and facade update against reset mock fixture state.
- [x] 5.4 Preserve and extend fine-grained MCP project support and CLI `--from-json`/`desc` alias regression coverage.
- [x] 5.5 Preserve destination/scoped registration coverage and fail-closed scoped behavior without weakening destination admission or write-safety ordering.

## 6. Benchmark and documentation

- [x] 6.1 Update benchmark canonical source/projection truthfully: update is implemented and write-gated; delete remains projection-only.
- [x] 6.2 Regenerate benchmark artifacts through the owning Nx target and verify freshness.
- [x] 6.3 Update hand-written MCP README/website documentation source sections, regenerate owned generated docs, and build the website.
- [x] 6.4 State explicitly that evidence is mock/fixture/static-registration only and not live SAP/BTP validation.

## 7. Verification

- [x] 7.1 Run `bunx openspec validate add-mcp-transport-update-action --strict`.
- [x] 7.2 Run focused adk/adt-contracts/adt-services/adt-mcp/adt-cli tests changed by this slice.
- [x] 7.3 Run `bunx nx run-many -t test,typecheck,lint,build -p adk,adt-contracts,adt-services,adt-mcp,adt-cli --skip-nx-cache`.
- [x] 7.4 Run benchmark update/check and docs generation/check plus website build through owning targets.
- [x] 7.5 Run formatting write/check and `git diff --check`.
