## Why

The MCP ergonomics benchmark projects a `sap_navigate` intent, but navigation
is currently available only through fine-grained tools. This change implements
a deliberately narrow, opt-in read-only production facade slice for behavior
that already exists and is covered by mocks/fixtures. It reduces tool-call
round trips without claiming proof of live SAP behavior.

This slice is explicitly partial. It is not the full projected facade, not a
replacement for fine-grained navigation tools, and not evidence of live SAP
/BTP behavior.

## What Changes

- Add production `sap_navigate` with exactly `definition`, `references`,
  `callers`, `callees`, `impact`, and `type_hierarchy` actions.
- Extract reusable navigation operation implementations so fine-grained tools
  and facade dispatch share behavior rather than divergent copies.
- Preserve the documented `find_definition` limitation: nested-symbol input can
  return only the parent object URI because the proprietary navigation/target
  POST protocol is not implemented and no typed protocol evidence exists here.
- Implement `impact` only as a deterministic client-side composite of the
  existing references and callers operations over one resolved target client;
  do not present it as a SAP-native endpoint or a complete transitive impact
  analysis.
- Validate exact zod action enums and action-specific input requirements before
  client resolution or SAP I/O. Reject raw `objectUri`/`objectUris` escape
  hatches, bound optional result limits, reject irrelevant `maxResults` for
  `type_hierarchy`, and never forward non-positive limits to SAP.
- Classify every implemented action as read in the scope catalogue and exact
  write-safety inventory; pass actions through destination admission, scoped
  execution, write-safety evaluation, audit, and effective-transport machinery.
- Register `sap_navigate` only in the opt-in `facade` and `both` surfaces;
  default `full` remains unchanged.
- Update benchmark ownership boundaries so the artifact truthfully reports the
  expanded implemented partial facade while write/activation/quality/transport
  /administration facade tools remain projection-only.
- Regenerate generated benchmark and MCP reference documentation through their
  owning generators.

## Capabilities

### Modified Capabilities

- `adt-mcp`: expands the opt-in partial facade with read-only navigation while
  preserving the default production surface exactly.
- `write-safety`: adds exact source-backed read control bindings for the new
  mixed-action navigation facade operations.

## Impact

- **Affected packages**: `adt-mcp`, `adt-services`, focused MCP/CLI parity
  tests, benchmark artifacts, and generated MCP documentation.
- **Out of scope**: `sap_write`, `sap_activate`, `sap_quality`,
  `sap_transport`, `sap_admin`/`sap_manage`, REST writes, lifecycle tools in
  facade-only mode, live SAP/BTP validation, proprietary nested-symbol
  navigation, facade-by-default behavior, and removal or deprecation of
  fine-grained tools.
- **Compatibility**: default `full` mode remains unchanged. `sap_navigate` is
  advertised only when explicitly configured through `facade` or `both` mode.
