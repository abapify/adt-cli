## Why

The opt-in partial `sap_quality` facade already exposes syntax checking, local
lint, AUnit, and ATC. The fine-grained `lint_abap` tool also implements the
local pure `lint_and_fix` and `list_rules` operations through shared lint
operation code, but those two helper actions remain absent from the facade.
This slice completes the quality facade's projected lint-helper set without
copying lint logic, resolving SAP clients, or changing the default MCP surface.

## What Changes

- Extend `sap_quality` so its exact public action enum is `syntax_check`,
  `lint`, `unit_tests`, `atc_run`, `lint_and_fix`, and `list_rules`.
- Reuse the exact shared `executeLintOperation` implementation for facade
  `lint_and_fix` and `list_rules`; fine-grained `lint_abap` behavior is
  unchanged.
- Accept required `source` plus optional `objectName`, `lintPreset`, and
  `ruleOverrides` for `lint_and_fix`.
- Accept optional `objectName`, `lintPreset`, and `ruleOverrides` for
  `list_rules`; no source is semantically required and supplied `source` is
  rejected as action-irrelevant.
- Validate both actions before any client resolution or SAP I/O and keep them
  local pure operations.
- Extend action-irrelevant validation so syntax, ATC, AUnit, lint-fixing, and
  rule-listing union fields are rejected consistently; raw
  `objectUri`/`objectUris` remain rejected for every quality action.
- Classify both actions as `read` in the operation-class/scope catalogue and
  include them in the existing read-only facade inventory binding only. They
  receive no external mutation binding because they do not mutate SAP state.
- Update benchmark and documentation truthfully through owning generators. The
  local lint helper actions are implemented; the complete multi-tool facade as
  a whole remains projection-only because other end-state tools/actions remain
  incomplete. No live SAP/BTP validation is claimed.

## Deliberately Deferred

No unrelated facade actions, create/write/transport mutations, `sap_admin`,
default MCP surface changes, or live SAP validation are in scope.

## Capabilities

### Modified Capabilities

- `adt-mcp`: expands the opt-in quality facade with two local read lint-helper
  actions backed by the exact shared lint operation implementation.
- `write-safety`: keeps facade lint helpers in the exact read inventory and
  read operation classification without adding external mutation evidence.

## Impact

- **Affected packages**: `adt-mcp`, `adt-services`, generated benchmark/docs
  artifacts, and focused tests.
- **Out of scope**: live SAP/BTP validation, raw URI escape hatches, facade
  registration in the default full surface, `sap_admin`, and unrelated facade
  actions.
