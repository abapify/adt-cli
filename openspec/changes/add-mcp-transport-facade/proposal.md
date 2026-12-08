## Why

The MCP ergonomics benchmark projects a `sap_transport` intent, but only
fine-grained CTS transport tools exist today. This change implements a narrow,
explicitly opt-in, read-only partial production facade slice for transport
inspection behavior that already exists and is covered by local/mock fixture
tests. It reduces tool-call round trips without claiming proof of live SAP
behavior.

This slice is explicitly partial and read-only. It is not the complete
projected transport facade, not a replacement for or removal of fine-grained
CTS tools, and not evidence of live SAP/BTP behavior.

## What Changes

- Add production `sap_transport` with exactly `list`, `inspect`, `objects`,
  and `metadata` actions.
- Extract reusable transport operation implementations so the corresponding
  fine-grained tools and facade dispatch share behavior rather than divergent
  copies.
- Preserve fine-grained behavior:
  - `list` matches `cts_list_transports`, including default/maxResults slicing
    and output shape; it is not a disguised `cts_search_transports` filter
    action.
  - `inspect` matches `cts_get_transport`.
  - `objects` matches `cts_transport_objects`, including comma-separated
    selector parsing, transport merging, `source_transport` mapping, filter
    echo shape, and output shape. Comma- or whitespace-only selectors are
    treated as absent on both surfaces; this deliberate edge-case correction
    makes the fine-grained tool return unfiltered objects with the
    corresponding wildcard filter echo instead of an empty active filter.
  - `metadata` matches typed `cts_transport_metadata` behavior.
- Validate exact zod action enums and action-specific input requirements before
  client resolution or SAP I/O. Reject empty strings, raw object/transport URI
  escape hatches, and union fields irrelevant to the selected action.
- Classify all implemented facade actions as read operations in the scope
  catalogue and exact write-safety inventory; pass actions through destination
  admission, scoped execution, write-safety evaluation, audit, and effective
  enforcement machinery without bypasses.
- Register `sap_transport` only in the opt-in `facade` and `both` surfaces;
  default `full` remains unchanged and lifecycle tools remain outside facade
  mode.
- Keep `inspect_current`, `create_request_with_task`, `create_task`, `update`,
  `release`, delete/task-management operations, and every other mutating or
  composite transport action projection-only.
- Update benchmark ownership boundaries honestly for a partial read-only
  transport implementation and regenerate generated benchmark/docs artifacts
  through owning generators.

## Capabilities

### Modified Capabilities

- `adt-mcp`: expands the opt-in partial facade with read-only transport
  inspection while preserving the default production surface exactly.
- `write-safety`: adds exact source-backed read controls for the new
  mixed-action facade operations.

## Impact

- **Affected packages**: `adt-mcp`, `adt-services`, focused MCP/CLI parity
  tests, benchmark artifacts, and generated MCP documentation.
- **Out of scope**: mutating transport operations, `inspect_current`,
  owner/status/trfunction search-filter facade behavior, raw URI selectors,
  `sap_admin`/`sap_manage`, lifecycle tools in facade-only mode, REST writes,
  live SAP/BTP validation, facade-by-default behavior, removal or deprecation
  of fine-grained tools, and any facade action other than `list`, `inspect`,
  `objects`, or `metadata`.
- **Compatibility**: default `full` mode remains unchanged. `sap_transport` is
  advertised only when explicitly configured through `facade` or `both` mode.
