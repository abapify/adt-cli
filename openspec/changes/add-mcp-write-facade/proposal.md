# Why

The MCP ergonomics benchmark projects a `sap_write` intent, but only the
fine-grained mutating `update_source` tool exists today. This change implements
a deliberately narrow, opt-in partial production facade slice for source-write
behavior that already exists and is covered by local/mock fixture tests. It
reduces tool-call round trips without claiming proof of live SAP behavior.

This slice is explicitly partial. It is not the complete projected write
facade, not a replacement for fine-grained write tools, and not evidence of
live SAP/BTP behavior. Source writing mutates SAP repository state and uses SAP
locks and transport correlation, so the default read-only write-safety posture
must deny facade source writes unless writes are explicitly enabled.

## What Changes

- Add production `sap_write` with exactly `update_source` and `edit_method`
  actions.
- Extract reusable source-write operation implementation so fine-grained
  `update_source` and facade dispatch share behavior rather than divergent
  copies.
- Preserve `update_source` semantics: facade `update_source` corresponds to
  fine-grained action `update`; facade `edit_method` corresponds to
  fine-grained action `editMethod`.
- Validate exact zod action enums and action-specific input requirements before
  client resolution or SAP I/O. Reject raw `objectUri`/`objectUris` escape
  hatches and irrelevant union fields.
- Classify both implemented facade actions as write operations in the scope
  catalogue and bind each exact facade action to the existing object
  source-write write-safety inventory operation.
- Register `sap_write` only in the opt-in `facade` and `both` surfaces; default
  `full` remains unchanged and lifecycle tools remain outside facade mode.
- Update benchmark ownership boundaries so artifacts truthfully report the
  expanded implemented partial facade while keeping create/delete/clone/checkin
  write actions projection-only.
- Regenerate generated benchmark and MCP reference documentation through their
  owning generators.

## Capabilities

### Modified Capabilities

- `adt-mcp`: expands the opt-in partial facade with source-write operations
  while preserving the default production surface exactly.
- `write-safety`: adds exact source-backed bindings for the new mixed-action
  facade operations to the existing object source-write inventory entry.

## Impact

- **Affected packages**: `adt-mcp`, `adt-services`, focused MCP/CLI parity
  tests, benchmark artifacts, and generated MCP documentation.
- **Out of scope**: create/delete/clone/checkin facade actions,
  `sap_transport`, `sap_admin`/`sap_manage`, lifecycle tools in facade-only
  mode, REST writes, live SAP/BTP validation, facade-by-default behavior,
  removal or deprecation of fine-grained tools, raw URI write selectors, and
  any facade action other than `update_source` or `edit_method`.
- **Compatibility**: default `full` mode remains unchanged. `sap_write` is
  advertised only when explicitly configured through `facade` or `both` mode.
