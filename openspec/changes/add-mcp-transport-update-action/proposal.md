## Why

Canonical CLI `adt cts tr set` and fine-grained MCP `cts_update_transport`
implement the same SAP transport metadata mutation through divergent paths.
The CLI used the ADK object update path, while the MCP adapter manually
constructed XML and performed its own lock/unlock calls. The ADK path also
failed to propagate the acquired lock handle to the typed PUT contract, so the
implementations could not be treated as interchangeable evidence of the ADT
lock protocol.

This slice extracts exactly one shared transport-update mutation into
`CtsTransportLifecycleService.update` in `@abapify/adt-services` and uses it
from canonical CLI, fine-grained MCP, and one new write-gated
`sap_transport/update` facade action. It does not implement delete, filtered
search, owner updates, or any other transport mutation. All behavioral
evidence is mock/fixture/static-registration evidence only; no live SAP or BTP
validation is claimed.

## What Changes

- Extend the public implemented `sap_transport` action enum to exactly
  `inspect_current`, `list`, `inspect`, `objects`, `metadata`, `create_task`,
  `create_request_with_task`, `release`, `reassign`, `update` in that order.
- Add `CtsTransportLifecycleService.update` as the single shared mutation
  implementation. Canonical CLI parses arguments/progress/output only;
  fine-grained `cts_update_transport` and facade `sap_transport/update` are
  thin adapters over the same operation wrapper/service.
- Preserve CLI `--description`, `--target`, `--from-json`, and the existing
  JSON `desc` alias; add equivalent `--project` input. Preserve fine-grained
  MCP `project` support. Do not implement owner updates.
- Use a typed contract/schema path for the update body. The narrow
  `transportUpdateBodySchema` delegates serialization to the generated
  `transportmanagmentSingle` schema; no manual XML string construction is
  copied into `adt-services` or retained in the MCP adapter. The typed PUT
  contract now carries an explicit `lockHandle` query option. This is a typed
  contract/ADK path, not a low-level `client.fetch` bypass.
- Fix the proven ADK lock-propagation gap: `@requiresLock()` acquires the
  lock, `AdkTransportRequest.update` refreshes metadata under that lock,
  passes the active lock handle to the PUT, and the decorator unlocks in its
  finally-equivalent path. Mock regression evidence records lock acquisition,
  post-lock metadata read, PUT with `lockHandle`, and unlock order.
- Treat the ADT PUT as replacement of mutable transport-header metadata. The
  ADK update carries forward post-lock refreshed `desc`, `target`, and
  `cts_project` values for fields the caller did not change so a one-field
  update cannot accidentally clear sibling metadata or overwrite a concurrent
  pre-lock metadata change with stale fallback values. This is a deliberate
  compatibility/correctness decision, not live SAP validation.
- Preserve CLI lock recovery behavior by wiring canonical CLI update to the
  file-backed lock store consumed by `adt locks cleanup`; programmatic/MCP
  service use remains free to choose its own lock-store policy.
- Use exactly one canonical success JSON shape across CLI JSON, fine-grained
  MCP, and facade output for equivalent input:
  `{status:'updated', transport, ...supplied update fields}`. Optional
  `description`, `target`, and `project` occur only when supplied. CLI JSON is
  intentionally expanded from the previous sparse `{transport,status}` output
  for exact cross-surface parity; this output compatibility decision is
  explicit.
- Require path-safe facade `transport` and at least one of `description`,
  `target`, or `project`; reject blank or whitespace-padded values, non-string
  values, read/list filters, creation/task fields, release/reassign-shaped
  fields, delete-shaped fields, raw URI fields, server-generated creation
  input, unknown fields, and irrelevant fields before client resolution or SAP
  I/O.
- Classify `sap_transport/update` as `write`, bind it only to existing
  write-safety identity `sap.transport.request.update`, preserve exact
  transport and update-field input evidence before dispatch, and keep default
  read-only denial before client resolution. Positive/negative transport scope
  behavior matches fine-grained `cts_update_transport`; scoped execution fails
  closed when it cannot truthfully represent the write-class mutation.
- Update the mock fixture server so typed metadata update requires the active
  lock handle, mutates the resettable fixture store for the addressed primary,
  created, or task transport, returns 404 for unknown transport identifiers,
  and preserves XML entity semantics for creation/update metadata;
  reassign-shaped PUTs remain distinguishable.
- Update benchmark canonical/projection language truthfully: update is
  implemented and write-gated; delete and broader task management remain
  projection-only. Regenerate benchmark artifacts and owned documentation
  through owning targets.

## Deliberately Deferred

Delete, filtered transport search, owner updates, task administration beyond
already implemented creation actions, all other transport mutations, default
MCP surface changes, raw URI selectors, live SAP/BTP validation, and unrelated
lifecycle features remain out of scope.

## Capabilities

### Modified Capabilities

- `adt-services`: owns the shared typed transport-update mutation,
  normalization, validation, ADK lock behavior, result shape, and write-safety
  inventory evidence.
- `adt-mcp`: exposes fine-grained and facade update as thin adapters with
  exact validation ordering, write classification, action dispatch, scope, and
  parity coverage.
- `write-safety`: binds facade update to canonical
  `sap.transport.request.update` and proves gate, scope, evidence, and wrapper
  behavior.
- `adt-cli`: keeps canonical CLI update as argument parsing/progress/output
  over the shared service and proves exact CLI↔facade parity through reset
  mock fixtures.

## Impact

- **Affected packages**: `adk`, `adt-contracts`, `adt-services`, `adt-mcp`,
  `adt-cli`, `adt-fixtures`, benchmark artifacts, website/generated docs, and
  OpenSpec change artifacts.
- **Out of scope**: delete, filtered search, owner mutation, other transport
  mutations, live SAP/BTP validation, and unrelated facades.
- **Compatibility**: `cts_update_transport` and `adt cts tr set` retain their
  supported inputs. CLI JSON output is intentionally expanded to exact shared
  parity. Whitespace-padded update values now fail shared validation on all
  surfaces; this deliberate fail-closed behavior prevents ambiguous metadata
  writes.
