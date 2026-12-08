# Tasks

## 1. Shared service implementation

- [x] 1.1 Add reusable transport object payload shaping in `@abapify/adt-services` and refactor existing CLI/MCP object read paths without behavior changes.
- [x] 1.2 Add `inspect_current` composite service logic covering typed current-user resolution, default/explicit filters, deterministic first-match selection, no-match failure, header retrieval, and unfiltered object composition with explicit ADK context.
- [x] 1.3 Add service-level tests for owner resolution, defaults, overrides, first-match selection, no-match failure, and deterministic output composition.

## 2. CLI and MCP adapters

- [x] 2.1 Add `adt cts tr inspect-current` with `--json` and human-readable output as a thin shared-service adapter.
- [x] 2.2 Extend `sap_transport` with `inspect_current` as the first exact enum action and a thin shared-service adapter.
- [x] 2.3 Validate malformed or irrelevant fields before client resolution/SAP I/O, including object filters, `transport`, `maxResults`, raw URI fields, and malformed owner/trfunction/status.
- [x] 2.4 Preserve behavior and parity of existing `list`, `inspect`, `objects`, and `metadata` actions.

## 3. Safety catalogues and integration tests

- [x] 3.1 Classify `inspect_current` as read in the operation-class catalogue and exact write-safety inventory binding.
- [x] 3.2 Add facade integration tests for exact enum order, successful dispatch, validation before client resolution, irrelevant field/raw URI rejection, and default read-only write-safety admission.
- [x] 3.3 Add real CLI/MCP parity coverage for deterministic `inspect_current` JSON output using the existing mock harness.
- [x] 3.4 Update scoped/read projection and inventory tests that enumerate facade actions.

## 4. Benchmark and documentation

- [x] 4.1 Update benchmark source truthfully: `inspect_current` implemented while mutating transport actions remain projection-only.
- [x] 4.2 Regenerate benchmark artifacts through the owning update target and run the owning check.
- [x] 4.3 Regenerate MCP reference/website docs through owning generators and run docs checks/builds.
- [x] 4.4 Keep prior change directories untouched except factual references required by implementation state.

## 5. Verification

- [x] 5.1 Run strict OpenSpec validation for this change.
- [x] 5.2 Run focused service/MCP/CLI transport tests.
- [x] 5.3 Run `bunx nx run-many -t test,typecheck,lint,build -p adt-services,adt-mcp,adt-cli --skip-nx-cache`.
- [x] 5.4 Run formatting checks and `git diff --check`.
