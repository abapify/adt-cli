## Why

The opt-in `sap_transport` facade currently implements only read actions even
though task creation is already a carefully inventoried fine-grained CTS
capability shared by CLI and MCP. Adding exactly one mutating facade action,
`create_task`, tests the intended write-gated facade pattern without widening
the facade into general transport management.

This is deliberately the first mutating transport facade action. It reuses the
existing `CtsTransportLifecycleService.createTask` implementation through a
thin MCP operation wrapper. It does not implement composite transport request
creation, update, release, delete, reassign, or any other transport mutation.
All evidence comes from mocks/fixtures and static registration tests; no live
SAP/BTP validation is claimed.

## What Changes

- Extend the public `sap_transport` action enum to exactly `inspect_current`,
  `list`, `inspect`, `objects`, `metadata`, `create_task` in that order.
- Implement `sap_transport/create_task` with required path-safe `transport`
  and required SAP `owner` inputs. Reuse the shared owner-token predicate
  introduced for `inspect_current`; dotted SAP user names such as `JOHN.DOE`
  remain valid while wildcard, whitespace, comma, path/query/fragment,
  percent-encoded, leading/trailing/consecutive-dot, and overlong values are
  rejected before client resolution or SAP I/O.
- Return exactly the shared service result shape: `status`, `transport`,
  `task`, `owner`. Do not copy task creation, verification, normalization, or
  ADK logic into the facade.
- Reject object-list filters, list/search filters, inspect-current filters,
  transport create/update fields, raw `objectUri`/`objectUris`/`transportUri`,
  and every other non-create_task payload field before execution; besides
  connection/session fields, only `transport` and `owner` are action-specific
  create-task payload fields.
- Classify `create_task` as operation class `write` in the MCP scope catalogue
  and bind it to the existing write-safety inventory entry
  `sap.transport.task.create`; do not create a duplicate inventory identity.
- Preserve the caller-supplied exact `transport` as pre-dispatch policy
  evidence for `create_task`; do not fabricate object or package evidence.
- Keep default read-only posture denying `sap_transport/create_task` before
  client resolution. Explicit write opt-in plus transport-mutation enablement
  admits it under the existing central evaluator semantics.
- Add mock/fixture CLI↔MCP parity for canonical
  `adt cts tr task create <transport> <owner> --json` and
  `sap_transport/create_task` JSON payloads.
- Update benchmark and generated MCP/website documentation truthfully through
  owning generators: `create_task` is implemented, while
  `create_request_with_task`, update, release, delete, and reassign remain
  projection-only and no live SAP/BTP validation is claimed.

## Deliberately Deferred

`create_request_with_task`, `update`, `release`, delete, reassign, task
management beyond exact task creation, general filtered transport search,
`sap_admin` or `sap_manage`, additional facade write actions, create/delete/
clone/checkin object writes, default MCP surface changes, live SAP/BTP
validation, and unrelated lifecycle features remain out of scope.

## Capabilities

### Modified Capabilities

- `adt-mcp`: expands the opt-in partial transport facade with one deliberately
  write-gated exact task-creation action while preserving all existing read
  actions and the default MCP surface.
- `write-safety`: binds the facade action to the existing transport task
  creation mutation inventory and proves default denial, explicit opt-in
  admission, and exact transport evidence.

## Impact

- **Affected packages**: `adt-services` write-safety inventory/tests,
  `adt-mcp` facade implementation/tests/docs source, `adt-cli` parity tests,
  benchmark generated artifacts, website generated documentation, and OpenSpec
  change artifacts.
- **Out of scope**: composite or other mutating transport facade actions,
  default MCP surface changes, raw URI selectors, live SAP/BTP validation, and
  unrelated object-write or administration facades.
- **Compatibility**: existing `inspect_current`, `list`, `inspect`, `objects`,
  and `metadata` behavior remains unchanged. `sap_transport` remains absent
  from the default `full` surface unless facade or both mode is explicitly
  selected. Default read-only write safety remains in force for mutations.
