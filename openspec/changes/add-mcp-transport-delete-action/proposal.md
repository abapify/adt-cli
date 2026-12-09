## Why

Canonical CLI `adt cts tr delete` and fine-grained MCP `cts_delete_transport`
already expose transport deletion, but they delegate independently to the
client service. The opt-in `sap_transport` facade still cannot represent that
existing destructive mutation even though the write-safety inventory already
has the canonical `sap.transport.request.delete` identity.

This slice extracts exactly one shared transport-delete behavior into
`CtsTransportLifecycleService.delete` in `@abapify/adt-services` and uses it
from canonical CLI, fine-grained MCP, and one new write-gated destructive
`sap_transport/delete` facade action. It does not implement broader task
management, object deletion, filtered transport search, or any other facade
action. All behavioral evidence is mock/fixture/static-registration evidence
only; no live SAP or BTP validation is claimed.

## What Changes

- Extend the public implemented `sap_transport` action enum to exactly
  `inspect_current`, `list`, `inspect`, `objects`, `metadata`, `create_task`,
  `create_request_with_task`, `release`, `reassign`, `update`, `delete` in
  that order.
- Add `CtsTransportLifecycleService.delete` as the single shared mutation
  implementation. It trims and uppercases the transport identifier exactly in
  the style of adjacent lifecycle mutations, delegates through
  `client.services.transports.delete` and therefore the existing typed DELETE
  contract, propagates errors, and returns exactly
  `{status:'deleted', transport}` with the normalized transport.
- Refactor fine-grained `cts_delete_transport` into a thin adapter over a new
  `executeTransportDelete` operation in `transport-operations.ts`; facade
  delete uses the same operation and exact shared result shape.
- Refactor canonical `adt cts tr delete` so parsing, pre-delete detail lookup,
  warning display, mandatory interactive confirmation or `-y/--yes`, progress,
  and compatibility output remain CLI-owned while the mutation delegates to
  the shared service. CLI JSON intentionally remains
  `{deleted: transport, success: true}` because changing that canonical output
  would be breaking; MCP fine-grained and facade output use the shared shape.
  This compatibility decision is explicit and deliberate.
- Do not introduce lock/unlock semantics. The existing ADK delete method and
  typed DELETE contract do not use lock semantics, and this slice does not
  invent SAP behavior beyond that source-backed path.
- Require a path-safe facade `transport`; reject missing, blank,
  whitespace-padded, non-string, path-significant, percent-encoded, query, or
  fragment values, raw URI fields, read/list fields, creation/update/release/
  reassign fields, unknown fields, and irrelevant fields before client
  resolution or SAP I/O. Dispatch remains explicit and static.
- Classify facade `delete` as write/destructive in the action catalogue, bind
  it only to the existing `sap.transport.request.delete` inventory identity,
  and add truthful facade and shared-service evidence paths without a
  duplicate identity. Preserve exact caller-supplied transport evidence before
  dispatch. Default read-only denial happens before client resolution;
  admission requires the normal full write plus destructive-delete policy
  semantics already attached to that identity; no additional transport-mutation
  prerequisite is invented. Positive/negative transport scope
  behavior matches fine-grained `cts_delete_transport`, and scoped execution
  remains fail-closed when it cannot truthfully represent the destructive
  mutation.
- Make the resettable mock fixture DELETE stateful for the addressed transport:
  request logging proves the DELETE path, known transports are removed from
  read-back state, and unknown transports do not receive vacuous success.
- Update benchmark canonical/projection language truthfully: delete is now
  implemented and write/destructive-gated; broader task management remains
  projection-only. Regenerate benchmark artifacts and owned generated docs
  through their owning generators.

## Deliberately Deferred

Broader task management, object deletion, filtered transport search, all other
transport mutations, default MCP surface changes, raw URI selectors, lock
semantics for delete, live SAP/BTP validation, and unrelated lifecycle or
facade features remain out of scope.

## Capabilities

### Modified Capabilities

- `adt-services`: owns the shared transport-delete normalization, typed
  delegation, result shape, and unit coverage.
- `adt-mcp`: exposes fine-grained and facade delete as thin adapters with
  exact validation ordering, write classification, action dispatch, scope, and
  parity coverage.
- `write-safety`: binds facade delete to canonical
  `sap.transport.request.delete` and proves gate, scope, evidence, and wrapper
  behavior.
- `adt-cli`: keeps canonical CLI delete as parsing, warning, confirmation,
  progress, and compatibility output over the shared service and proves
  CLI↔facade parity through reset mock fixtures.
- `adt-fixtures`: records and executes resettable mock DELETE state faithfully
  enough for read-back and request evidence.

## Impact

- **Affected packages**: `adt-services`, `adt-mcp`, `adt-cli`, `adt-fixtures`,
  benchmark artifacts, website/generated docs, and OpenSpec change artifacts.
- **Out of scope**: broader task management, object deletion, other transport
  mutations, live SAP/BTP validation, and unrelated facades.
- **Compatibility**: canonical CLI human and JSON behavior remain compatible;
  CLI JSON remains `{deleted: transport, success: true}`. Fine-grained MCP and
  facade expose the canonical shared `{status:'deleted', transport}` shape.
