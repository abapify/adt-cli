## Why

The opt-in partial `sap_quality` facade currently exposes syntax checking,
local lint, and the shared AUnit operation, but ATC remains projection-only
even though the fine-grained `atc_run` tool already implements canonical ATC
scope validation, execution, finding normalization, enrichment, and signed
safe-execute controls. This slice exposes that exact ATC operation through the
facade without weakening operation identity, resource admission, write-safety
inventory, or the default tool surface.

## What Changes

- Extend `sap_quality` so its exact zod action enum is `syntax_check`, `lint`,
  `unit_tests`, and `atc_run` only. `lint_and_fix` and `list_rules` remain
  unimplemented/projection-only.
- Refactor fine-grained `atc_run` behavior into shared operation code and make
  facade `atc_run` a thin adapter over the same implementation.
- Use the fine-grained canonical nested `scope` discriminated union
  (`package`, `transport_request`, or `objects`) plus optional `variant` for
  facade ATC. Raw `objectUri`/`objectUris` remain rejected everywhere.
- Validate action-specific input before client resolution or SAP I/O, with an
  explicit irrelevant-field matrix for syntax, lint, AUnit, and ATC.
- Classify facade `atc_run` as `safe_execute`; preserve `syntax_check`/`lint`
  as read and `unit_tests` as safe-execute.
- Permit scoped facade ATC dispatch only when the signed safe-execute envelope
  operation identity is exactly `atc_run` and the signed surface is exactly
  `sap_quality`; reuse exact fine-grained ATC canonical object-key/count/
  variant admission semantics and keep package/transport scopes fail-closed
  when signed object expansion is unknowable.
- Bind facade `sap_quality#atc_run` exactly to the existing external execution
  inventory operation `sap.execution.atc_run` without weakening fine-grained
  or CLI bindings; expose nested scope evidence where exact and omit it where
  unknowable.
- Update benchmark and documentation truthfully through owning generators.
  No live SAP/BTP validation is claimed.

## Deliberately Deferred

`lint_and_fix` and `list_rules` remain unimplemented through the facade. No
new SAP endpoint, live SAP/BTP validation, facade-by-default behavior, or
other quality action is in scope.

## Capabilities

### Modified Capabilities

- `adt-mcp`: expands the opt-in partial quality facade with one safe-execute
  ATC action backed by the same operation implementation as fine-grained ATC.
- `write-safety`: adds exact facade ATC inventory evidence and nested scope
  invocation evidence without weakening existing bindings.

## Impact

- **Affected packages**: `adt-mcp`, `adt-services`, generated benchmark
  artifacts, MCP README/website documentation, and focused tests.
- **Out of scope**: live SAP validation, raw URI escape hatches, lint fixing,
  rule listing, facade registration in the default full surface, and changes
  to the signed credential format beyond exact surface/operation matching
  already supported by the safe-execute machinery.
