# Tasks

## 1. Shared read operations and facade contract

- [x] 1.1 Extract exact fine-grained discovery behavior into a shared MCP read operation helper and make the fine-grained `discovery` tool a thin adapter with unchanged output, filter, blank/whitespace semantics, and error prefix.
- [x] 1.2 Reuse `executeSystemInfoRead` exactly for facade `system_info`; do not fork it or alter `sap_read/system_info`.
- [x] 1.3 Add `sap_admin` with `SAP_ADMIN_ACTIONS` exactly `['system_info', 'discovery']`, explicit static dispatch, truthful experimental partial read-only description, and no generic `operation`/`parameters` input.
- [x] 1.4 Validate action-specific input before client resolution or SAP I/O, including cross-action, raw URI, irrelevant, and unknown field rejection.
- [x] 1.5 Register `sap_admin` only for `facade`/`both` surfaces and never for the default `full` legacy surface.

## 2. Safety and destination integration

- [x] 2.1 Map `sap_admin` inventory actions through its canonical `action` argument.
- [x] 2.2 Add exact read inventory bindings for `sap_admin#system_info` and `sap_admin#discovery` with truthful source-backed evidence; do not bind connect/disconnect or ancillary services.
- [x] 2.3 Classify exactly `system_info` and `discovery` as read in the destination/scope catalogue while unknown/unimplemented actions fail closed as write.
- [x] 2.4 Add destination canonical raw URI rejection coverage for `sap_admin` while preserving admission/write-safety ordering.

## 3. Tests and parity evidence

- [x] 3.1 Prove fine-grained `system_info` and `discovery` outputs remain unchanged while using shared implementations.
- [x] 3.2 Prove facade/fine-grained output parity for `system_info` with omitted/default scope and explicit `system` scope.
- [x] 3.3 Prove facade/fine-grained output parity for discovery with no filter and with a filter, including array-vs-`{workspaces}` output-shape distinction and blank/whitespace filter semantics.
- [x] 3.4 Prove validation ordering and rejection of unknown/cross-action/raw URI fields before client resolution or SAP I/O.
- [x] 3.5 Prove default read-only write safety admits exactly the two reads, unknown/unimplemented actions fail closed, and no connect/disconnect binding is added.
- [x] 3.6 Prove destination/scope read classification, unknown-action fail-closed behavior, raw URI rejection, and registration presence in facade/both plus absence in full.
- [x] 3.7 Update existing CLI↔MCP parity tests for `info` and `discovery` to exercise facade `sap_admin` actions, documenting human CLI output versus JSON MCP output without claiming exact stdout JSON parity.

## 4. Benchmark and documentation truth

- [x] 4.1 Include `sap_admin` in implemented facade tools while stating that only `system_info`/`discovery` are implemented and connect/disconnect/gcts/rfc/flp/certificates remain projection-only.
- [x] 4.2 Update stale benchmark tests/assertions that require `sap_admin` to be absent from the implemented facade.
- [x] 4.3 Add truthful `scope`/`filter` fields to the projection input schema without implementing generic `operation`/`parameters` in production.
- [x] 4.4 Regenerate benchmark artifacts and generated MCP docs through owning generators; update truthful hand-written documentation and build the website if docs change.

## 5. Verification

- [x] 5.1 Run `bunx openspec validate add-mcp-admin-read-facade --strict`.
- [x] 5.2 Run focused admin/read-operation/write-safety/scope/registration tests and relevant CLI parity tests.
- [x] 5.3 Run the required affected Nx test/typecheck/lint/build set, benchmark update/check, generated docs check, and website build when applicable.
- [x] 5.4 Run `bunx nx format:write`, `bunx nx format:check`, and `git diff --check`; leave the worktree uncommitted.
