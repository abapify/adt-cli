## Why

The MCP ergonomics benchmark projects a `sap_activate` intent, but only
fine-grained activation tools exist today. This change implements a
deliberately narrow, opt-in partial production facade slice for activation
behavior that already exists and is covered by local/unit and mock/fixture
tests. It reduces tool-call round trips without claiming proof of live SAP
behavior.

This slice is explicitly partial. It is not the complete projected activation
facade, not a replacement for fine-grained activation tools, and not evidence
of live SAP/BTP behavior. Activation mutates SAP repository state, so the
default read-only write-safety posture must deny facade activation unless
ordinary writes and the activation risk gate are explicitly enabled.

## What Changes

- Add production `sap_activate` with exactly `object`, `objects`, and
  `package` actions.
- Extract reusable activation operation implementations so `activate_object`,
  `activate_package`, and facade dispatch share behavior rather than divergent
  copies.
- Preserve `activate_object` semantics: `object` activates exactly one
  objectName/objectType pair; `objects` requires a non-empty object array and
  uses the same batch payload and result behavior as the fine-grained batch
  mode.
- Preserve `activate_package` semantics: `package` requires `packageName`,
  activates all currently inactive objects in that package, and preserves the
  explicit no-inactive-objects result.
- Validate exact zod action enums and action-specific input requirements before
  client resolution or SAP I/O. Reject raw `objectUri`/`objectUris` escape
  hatches.
- Classify all implemented facade actions as write/activation operations in
  the scope catalogue and exact write-safety inventory; pass actions through
  destination admission, scoped execution, write-safety evaluation, audit, and
  effective-transport machinery without bypasses.
- Register `sap_activate` only in the opt-in `facade` and `both` surfaces;
  default `full` remains unchanged and lifecycle tools remain outside facade
  mode.
- Update benchmark ownership boundaries so the artifact truthfully reports the
  expanded implemented partial facade while making clear that activation is
  mutating and write-gated.
- Regenerate generated benchmark and MCP reference documentation through their
  owning generators.

## Capabilities

### Modified Capabilities

- `adt-mcp`: expands the opt-in partial facade with activation operations while
  preserving the default production surface exactly.
- `write-safety`: adds exact source-backed activation bindings for the new
  mixed-action facade operations.

## Impact

- **Affected packages**: `adt-mcp`, `adt-services`, focused MCP/CLI parity
  tests, benchmark artifacts, and generated MCP documentation.
- **Out of scope**: `sap_write`, `sap_transport`, `sap_admin`/`sap_manage`,
  lifecycle tools in facade-only mode, REST writes, live SAP/BTP validation,
  facade-by-default behavior, removal or deprecation of fine-grained tools,
  raw URI activation selectors, and any activation action other than `object`,
  `objects`, or `package`.
- **Compatibility**: default `full` mode remains unchanged. `sap_activate` is
  advertised only when explicitly configured through `facade` or `both` mode.
