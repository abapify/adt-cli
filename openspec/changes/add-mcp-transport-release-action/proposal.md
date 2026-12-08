## Why

The fine-grained MCP tool `cts_release_transport`, canonical CLI command
`adt cts tr release`, and SDK service `CtsTransportLifecycleService.release`
already share one transport-release implementation. The opt-in
`sap_transport` facade still leaves that exact mutation as projection-only
even though the facade already has the write-gated registration, validation,
write-safety, audit, and parity machinery needed to expose it safely.

This slice adds exactly one additional facade action, `release`, as a thin
adapter over the existing shared lifecycle behavior. It does not implement
update, delete, reassign, filtered search, task administration beyond the
already implemented creation actions, or any other transport mutation. All
behavioral evidence is mock/fixture/static-registration evidence only; no live
SAP or BTP validation is claimed.

## What Changes

- Extend the public implemented `sap_transport` action enum to exactly
  `inspect_current`, `list`, `inspect`, `objects`, `metadata`, `create_task`,
  `create_request_with_task`, `release` in that order.
- Implement `sap_transport/release` as a thin MCP operation wrapper over
  `CtsTransportLifecycleService.release`, matching fine-grained
  `cts_release_transport` and returning exactly the shared
  `ReleaseTransportResult` JSON shape with no facade-specific fields.
- Require path-safe `transport` using the same facade transport selector
  validation as other transport-specific actions. Accept optional boolean
  `releaseAll` only for `release`, defaulting through the shared service to
  false. Validate before client resolution or SAP I/O.
- Reject malformed transports, non-boolean `releaseAll`, read/list filters,
  creation/task fields, update/reassign/delete-shaped fields, raw
  `objectUri`/`objectUris`/`transportUri` fields, server-generated creation
  input where irrelevant, and unknown fields before execution.
- Classify `sap_transport/release` as operation class `write` in the MCP
  operation-class catalogue.
- Bind facade `release` to the existing write-safety identity
  `sap.transport.request.release` only. Preserve the fine-grained MCP,
  canonical CLI, and SDK bindings on that same identity and do not create a
  duplicate identity.
- Preserve the exact caller-supplied transport and boolean `releaseAll` input
  as pre-dispatch write-policy evidence. Positive and negative transport scope
  behavior must match fine-grained `cts_release_transport` semantics,
  including the existing fail-closed treatment of `releaseAll=true` when exact
  child-task transport context is required.
- Keep default read-only mode denying release before client resolution or SAP
  I/O. Full explicit write plus transport-mutation opt-in admits it through
  the ordinary destination-admission, write-safety, audit, and enforcement
  wrappers. Scoped execution remains fail-closed because it has no truthful
  write-capable transport-release resource envelope.
- Add resettable mock/fixture success, validation-order, write-safety,
  destination/scope projection, and real CLI↔MCP parity coverage.
- Update benchmark canonical source/projection language and regenerate
  benchmark artifacts through their owning Nx target. Update owned hand-written
  MCP/README/website sections and regenerate generated documentation through
  its owning generator.

## Deliberately Deferred

`update`, delete, reassign, general filtered transport search, transport task
management beyond exact task creation, object administration, `sap_admin` or
`sap_manage`, additional facade write actions, default MCP surface changes,
live SAP/BTP validation, and unrelated lifecycle features remain out of scope.

## Capabilities

### Modified Capabilities

- `adt-mcp`: expands the opt-in partial transport facade with exactly one
  write-gated transport-release action while preserving existing read and
  creation actions plus the default MCP surface boundary.
- `write-safety`: binds facade release to the existing canonical transport
  release mutation inventory and proves default denial, explicit admission,
  exact evidence, and transport-scope semantics.
- `adt-cli`: preserves canonical CLI release as the shared-service surface and
  adds reset-fixture CLI↔MCP parity evidence without live SAP/BTP claims.

## Impact

- **Affected packages**: `adt-services` write-safety inventory/tests,
  `adt-mcp` facade implementation/tests/docs source, `adt-cli` parity tests,
  benchmark generated artifacts, website generated documentation, and OpenSpec
  change artifacts.
- **Out of scope**: other mutating transport facade actions, default MCP
  surface changes, raw URI selectors, live SAP/BTP validation, and unrelated
  object-write or administration facades.
- **Compatibility**: existing `inspect_current`, `list`, `inspect`, `objects`,
  `metadata`, `create_task`, and `create_request_with_task` behavior remains
  unchanged. `sap_transport` remains absent from the default `full` surface
  unless facade or both mode is explicitly selected. Default read-only write
  safety remains in force for mutations.
