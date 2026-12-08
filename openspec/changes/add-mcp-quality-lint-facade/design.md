# Design

## Context

`lint_abap` and `sap_quality` already share `executeLintOperation`, whose
implementation supports `lint`, `lint_and_fix`, and `list_rules`. The facade
slice is therefore an adapter and contract expansion, not new lint logic.
Because these operations run entirely in-process, correctness depends on input
validation happening before any connection/session/client resolution.

## Decisions

### Exact action order

The public `sap_quality` action enum is the authoritative implemented surface
contract and is exactly:

1. `syntax_check`
2. `lint`
3. `unit_tests`
4. `atc_run`
5. `lint_and_fix`
6. `list_rules`

The benchmark's end-state projection uses its own historical display ordering
and is not the production enum contract. Tests assert both boundaries
separately so projection order does not silently become production order.

### Shared operation reuse

The facade constructs the same canonical lint operation input shape as the
fine-grained `lint_abap` tool and passes it to `executeLintOperation`. No lint
fixing or rule-listing logic is copied into `sap-quality.ts`, and no behavioral
change is made to `lint_abap`.

### Local validation ordering

`lint_and_fix` uses an action schema requiring `source` and optional
`objectName`, `lintPreset`, and `ruleOverrides`. `list_rules` uses an action
schema with only optional `objectName`, `lintPreset`, and `ruleOverrides`.
Both handlers validate before dispatch and never accept `ToolContext`, so they
cannot resolve credentials or perform SAP I/O.

### Irrelevant-field matrix

`lint_and_fix` rejects syntax, ATC, AUnit, and raw URI union fields.
`list_rules` rejects the same fields and additionally rejects `source` because
source has no semantic role in rule listing. `objectUri` and `objectUris`
remain invalid for every quality action.

### Dispatch shape

Dispatch remains explicit and static. Small action-specific handlers keep the
adapter readable without lookup-table dynamic dispatch or weakened typing.

### Authorization and inventory

`lint_and_fix` and `list_rules` are local pure read-class operations. They are
added to the server operation-class catalogue as `read` and to the existing
`control.read.mcp_quality_facade` read inventory binding. They are not added
to any SAP external mutation/execution inventory entry because they neither
mutate SAP repository state nor execute code in SAP.

## Evidence boundaries

Generated benchmark and documentation text must distinguish three states:

- implemented facade behavior for the six quality actions;
- remaining projection-only end-state facade behavior outside this quality
  slice; and
- absence of live SAP/BTP validation.

The complete multi-tool facade remains projection-only even though these local
quality lint helpers are implemented.
