## Why

The MCP server currently exposes a large fine-grained tool catalogue. The
ergonomics benchmark models an intent facade only as projection data, but no
production facade exists. This change implements the first deliberately narrow
production slice: read and search intents that reuse the existing read/search
behavior without weakening write-safety, destination admission, or scoped
execution boundaries.

This slice is explicitly partial. It does not implement the full projected
facade and does not validate against a live SAP/BTP system.

## What Changes

- Add opt-in production `sap_read` and `sap_search` MCP tools.
- Add explicit tool-surface configuration with `full` (default), `facade`, and
  `both` modes, resolved from server options and `MCP_TOOL_SURFACE`; invalid
  values fail fast.
- Extract reusable read/search operation logic so fine-grained tools and facade
  actions share implementation behavior rather than divergent copies.
- Validate facade actions deterministically with zod-backed action enums and
  action-specific input requirements; reject raw SAP URI escape hatches.
- Classify facade actions exactly in the MCP scope catalogue and write-safety
  inventory as read-only operations.
- Update the deterministic MCP ergonomics benchmark so it separately reports
  the default fine-grained surface, the implemented read/search facade surface
  measured through real registration, and the still projection-only full facade.
- Document the partial experimental boundary.

## Capabilities

### Modified Capabilities

- `adt-mcp`: adds an opt-in partial facade tool surface while preserving the
  existing default production surface exactly.
- `write-safety`: adds exact source-backed read control bindings for the new
  mixed-action facade operations.

## Impact

- **Affected packages**: `adt-mcp`, `adt-services`, focused tests, benchmark
  artifacts, and user-facing MCP documentation.
- **Out of scope**: `sap_write`, `sap_activate`, `sap_quality`,
  `sap_transport`, `sap_navigate`, `sap_admin`/`sap_manage`, REST writes, audit
  sinks, live SAP/BTP validation, facade-by-default behavior, and any weakening
  of destination admission, scoped execution, or write enforcement.
- **Compatibility**: default `full` mode remains unchanged and exposes only the
  existing fine-grained tools. Facade tools appear only when explicitly
  configured through `facade` or `both` mode.
