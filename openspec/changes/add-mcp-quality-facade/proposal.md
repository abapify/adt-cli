## Why

The MCP ergonomics benchmark projects a `sap_quality` intent, but only
fine-grained quality tools exist today. This change implements a deliberately
narrow, opt-in partial production facade slice for behavior that already exists
and is covered by local/unit and mock/fixture tests. It reduces tool-call
round trips without claiming proof of live SAP behavior.

This slice is explicitly partial. It is not the complete projected quality
facade, not a replacement for fine-grained quality tools, and not evidence of
live SAP/BTP behavior.

## What Changes

- Add production `sap_quality` with exactly `syntax_check` and `lint` actions.
- Extract reusable quality operation implementations so `check_syntax`,
  `lint_abap`, and facade dispatch share behavior rather than divergent copies.
- Preserve `check_syntax` semantics: required `objectName`, optional
  `objectType` acceleration, typed checkrun request/response handling, and
  version values `active`, `inactive`, or `new` with `active` as the default.
- Preserve local `lint` behavior: required source, optional object-name
  filename context, optional preset, optional rule overrides, and local-only
  execution with no client resolution or SAP I/O. Fixing behavior is not
  exposed through the facade.
- Validate exact zod action enums and action-specific input requirements before
  client resolution or SAP I/O. Reject raw `objectUri`/`objectUris` escape
  hatches.
- Classify both implemented actions as read in the scope catalogue and exact
  write-safety inventory; pass actions through destination admission, scoped
  execution, write-safety evaluation, audit, and effective-transport machinery.
- Register `sap_quality` only in the opt-in `facade` and `both` surfaces;
  default `full` remains unchanged and lifecycle tools remain outside facade
  mode.
- Update benchmark ownership boundaries so the artifact truthfully reports the
  expanded implemented partial facade while the complete quality facade,
  especially ATC/AUnit, remains projection-only.
- Regenerate generated benchmark and MCP reference documentation through their
  owning generators.

## Deliberately Deferred

`atc_run` and `unit_tests` are not facade actions in this slice. They are
safe-execute operations with destination/scoped execution grant semantics and
require a dedicated design that preserves signed scope, resource keys,
operation-specific policy, cancellation, authorization consumption, and outcome
reporting. `lint_and_fix` and `list_rules` are also not facade actions in this
slice.

## Capabilities

### Modified Capabilities

- `adt-mcp`: expands the opt-in partial facade with read-only/local quality
  operations while preserving the default production surface exactly.
- `write-safety`: adds exact source-backed read control bindings for the new
  mixed-action quality facade operations.

## Impact

- **Affected packages**: `adt-mcp`, `adt-services`, focused MCP/CLI parity
  tests, benchmark artifacts, and generated MCP documentation.
- **Out of scope**: `sap_write`, `sap_activate`, `sap_transport`,
  `sap_admin`/`sap_manage`, ATC/AUnit facade actions, fixing lint behavior,
  REST writes, lifecycle tools in facade-only mode, live SAP/BTP validation,
  facade-by-default behavior, and removal or deprecation of fine-grained tools.
- **Compatibility**: default `full` mode remains unchanged. `sap_quality` is
  advertised only when explicitly configured through `facade` or `both` mode.
