# Tasks

## 1. Shared composite service and canonical CLI

- [x] 1.1 Add a transport-agnostic `createRequestWithTask` service in `@abapify/adt-services` that delegates to `AdkTransportRequest.create`, rejects blank/malformed mutating input before delegation, inspects the reloaded model returned by ADK creation without an extra post-mutation GET, verifies an initial task whose exact SAP-reported status is D, verifies explicit owner when present, and returns exactly the existing CLI JSON shape.
- [x] 1.2 Refactor `adt cts tr create` to use the shared service without changing interactive behavior, stream separation, or JSON shape.
- [x] 1.3 Add optional CLI `--owner` solely for deterministic parity; omitted owner preserves ADK current-user behavior.
- [x] 1.4 Keep fine-grained MCP `cts_create_transport` unchanged and document its non-composite boundary.

## 2. Facade implementation and validation

- [x] 2.1 Extend `sap_transport` with exactly one additional action `create_request_with_task` and exact enum order `inspect_current`, `list`, `inspect`, `objects`, `metadata`, `create_task`, `create_request_with_task`.
- [x] 2.2 Implement the facade action as a thin adapter over the shared service, returning exactly the CLI-compatible payload with no facade-specific fields.
- [x] 2.3 Validate required description, optional `K|W` type, optional target/project/owner, owner syntax, and blank/whitespace boundaries before client resolution or SAP I/O.
- [x] 2.4 Reject server-generated `transport` input, raw URI selectors, read/list filters, create-task fields, update/release/delete/reassign-shaped fields, and unknown/irrelevant fields before execution.

## 3. Safety catalogues and invocation evidence

- [x] 3.1 Classify `sap_transport/create_request_with_task` as `write` in the operation-class catalogue and update action/destination projection tests.
- [x] 3.2 Bind the facade action and canonical CLI `cts tr create` truthfully to both `sap.transport.request.create` and `sap.transport.task.create`; do not create a duplicate composite identity or rebind fine-grained `cts_create_transport` to task creation.
- [x] 3.3 Ensure invocation construction omits transport/object/package evidence for server-generated creation and add fail-closed positive transport scope coverage.
- [x] 3.4 Add regression coverage for default read-only denial, write/transport-mutation admission, existing read-action classifications, create_task behavior, and unknown/projection-only release denial.

## 4. Mock, facade, and CLI parity tests

- [x] 4.1 Extend resettable mock fixture state so the created transport read-back contains the initial modifiable task owner implied by the typed newrequest body.
- [x] 4.2 Add facade success coverage verifying exact CLI-compatible keys/payload and initial task/owner verification.
- [x] 4.3 Add real CLI↔MCP parity for canonical explicit-owner input against reset mock state.
- [x] 4.4 Cover omitted-owner current-user behavior where fixture support permits, or explicitly document/test the fixture boundary.
- [x] 4.5 Add validation-order tests for malformed description/type/target/project/owner and all irrelevant/raw fields before client resolution.

## 5. Benchmark and documentation

- [x] 5.1 Update benchmark source truthfully: `create_request_with_task` is implemented while update/release/delete/reassign remain projection-only.
- [x] 5.2 Regenerate benchmark artifacts through `bunx nx run adt-mcp:mcp-ergonomics:update` and verify with `bunx nx run adt-mcp:mcp-ergonomics:check`.
- [x] 5.3 Update hand-written MCP/README and website documentation source sections where owned, regenerate docs through `bunx nx run docs-gen:docs:gen`, verify `bunx nx run docs-gen:docs:check`, and build the website if docs content changes.
- [x] 5.4 State explicitly in docs/specs that evidence is mock-only, owner omission means current user, output compatibility is intentional, and server-generated transport evidence is unavailable before dispatch.

## 6. Verification

- [x] 6.1 Run `bunx openspec validate add-mcp-transport-create-request-task --strict`.
- [x] 6.2 Run focused adt-mcp transport facade/write-safety/scope/parity tests and focused adt-cli CTS tests.
- [x] 6.3 Run `bunx nx run-many -t test,typecheck,lint,build -p adt-services,adt-mcp,adt-cli --skip-nx-cache`.
- [x] 6.4 Run formatting write/check and `git diff --check`.
