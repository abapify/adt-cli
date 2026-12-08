## Why

The fine-grained MCP tool `cts_reassign_transport`, canonical CLI command
`adt cts tr reassign`, and SDK service `CtsTransportLifecycleService.reassign`
already share one transport-reassignment implementation. The opt-in
`sap_transport` facade still leaves that exact mutation projection-only even
though the facade already has write-gated registration, validation,
write-safety, audit, and parity machinery.

This slice adds exactly one additional facade action, `reassign`, as a thin
adapter over the existing shared lifecycle behavior. It does not implement
update, delete, filtered search, task administration beyond already
implemented creation actions, or any other transport mutation. All behavioral
evidence is mock/fixture/static-registration evidence only; no live SAP or BTP
validation is claimed.

## What Changes

- Extend the public implemented `sap_transport` action enum to exactly
  `inspect_current`, `list`, `inspect`, `objects`, `metadata`, `create_task`,
  `create_request_with_task`, `release`, `reassign` in that order.
- Implement `sap_transport/reassign` as a thin MCP operation wrapper over
  `CtsTransportLifecycleService.reassign`, matching fine-grained
  `cts_reassign_transport` and returning exactly the shared
  `ReassignTransportResult` JSON shape with no facade-specific fields.
- Require path-safe `transport` using the same facade transport selector
  validation as other transport-specific actions. Require `newOwner` to be a
  nonblank SAP username after trimming and reject blank strings before client
  resolution or SAP I/O. Accept optional boolean `recursive` only for
  `reassign`, defaulting through the shared service to false.
- Reject malformed transports, blank `newOwner`, non-boolean `recursive`,
  read/list filters, creation/task fields, release-shaped fields,
  update/delete-shaped fields, raw `objectUri`/`objectUris`/`transportUri`
  fields, server-generated creation input, and unknown fields before execution.
- Document precisely that `newOwner` and `recursive` are accepted only for
  reassign and rejected by all other actions.
- Classify `sap_transport/reassign` as operation class `write` in the MCP
  operation-class catalogue.
- Bind facade `reassign` to the existing write-safety identity
  `sap.transport.request.reassign` only. Preserve the fine-grained MCP,
  canonical CLI, and SDK bindings on that same identity and do not create a
  duplicate identity.
- Preserve the exact caller-supplied transport plus `newOwner` and boolean
  `recursive` input as pre-dispatch write-policy evidence. Positive and
  negative transport scope behavior must match fine-grained
  `cts_reassign_transport` semantics, including any existing fail-closed
  treatment of `recursive=true` when exact child-task transport context is
  required.
- Keep default read-only mode denying reassign before client resolution or SAP
  I/O. Full explicit write plus transport-mutation opt-in admits it through
  the ordinary destination-admission, write-safety, audit, and enforcement
  wrappers. Scoped execution remains fail-closed if it cannot truthfully
  represent the write-capable transport-reassignment resource envelope.
- Add resettable mock/fixture success, validation-order, write-safety,
  destination/scope projection, and real CLI↔MCP parity coverage.
- Update benchmark canonical source/projection language and regenerate
  benchmark artifacts through their owning Nx target. Update owned hand-written
  MCP/README/website sections and regenerate generated documentation through
  its owning generator.

## Deliberately Deferred

`update`, delete, general filtered transport search, transport task management
beyond exact task creation, object administration, `sap_admin` or `sap_manage`,
additional facade write actions, default MCP surface changes, live SAP/BTP
validation, and unrelated lifecycle features remain out of scope.

## Capabilities

### Modified Capabilities

- `adt-mcp`: expands the opt-in partial transport facade with exactly one
  write-gated transport-reassignment action while preserving existing read,
  creation, and release actions plus the default MCP surface boundary.
- `write-safety`: binds facade reassign to the existing canonical transport
  reassignment mutation inventory and proves default denial, explicit
  admission, exact evidence, and transport-scope semantics.
- `adt-cli`: preserves canonical CLI reassign as the shared-service surface and
  adds reset-fixture CLI↔MCP parity evidence without live SAP/BTP claims.

## Impact

- **Affected packages**: `adt-services` write-safety inventory/tests,
  `adt-mcp` facade implementation/tests/docs source, `adt-cli` parity tests,
  `adt-fixtures` mock-server recursive-owner behavior, benchmark generated
  artifacts, website generated documentation, and OpenSpec change artifacts.
- **Out of scope**: update/delete or other mutating transport facade actions,
  default MCP surface changes, raw URI selectors, live SAP/BTP validation, and
  unrelated object-write or administration facades.
- **Compatibility**: existing `inspect_current`, `list`, `inspect`, `objects`,
  `metadata`, `create_task`, `create_request_with_task`, and `release` behavior
  remains unchanged. `sap_transport` remains absent from the default `full`
  surface unless facade or both mode is explicitly selected. Default read-only
  write safety remains in force for mutations.
