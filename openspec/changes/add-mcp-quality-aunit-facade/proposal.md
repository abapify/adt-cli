## Why

The opt-in partial `sap_quality` facade currently implements only
`syntax_check` and local `lint`. AUnit already exists as the fine-grained
`run_unit_tests` MCP operation with typed contracts, coverage normalization,
write-safety classification, and signed safe-execute grant semantics. This
slice exposes that exact operation through the facade without weakening any
safety boundary or claiming live SAP validation.

## What Changes

- Extend `sap_quality` so its exact zod action enum is `syntax_check`,
  `lint`, and `unit_tests` only.
- Reuse one shared AUnit implementation for fine-grained `run_unit_tests`
  and facade `unit_tests`; do not copy divergent logic.
- Validate facade `unit_tests` inputs before client resolution or SAP I/O:
  required non-empty `objectName`; optional `objectType`, `withCoverage`,
  `coverage`, and `coverageFormat`; no raw `objectUri`/`objectUris`; irrelevant
  union fields rejected.
- Preserve coverage alias disagreement errors, typed AUnit contract use,
  object URI resolution, result normalization/counts/output shape, JaCoCo and
  sonar-generic coverage behavior, coverage-fetch warnings, safe-execute
  limits, and outcome-unknown propagation.
- Classify facade `unit_tests` as `safe_execute`; `syntax_check` and `lint`
  remain `read`.
- Permit scoped facade AUnit dispatch only when the signed safe-execute
  envelope exactly matches the canonical object key and normalized coverage
  options. The signed policy operation identity remains `run_unit_tests`,
  making AUnit grants distinct from ATC grants.
- Bind `sap_quality` action `unit_tests` exactly to the existing external
  execution inventory operation `sap.execution.unit_tests` without weakening
  fine-grained bindings.
- Update benchmark and generated documentation through owning generators;
  documentation must distinguish implemented `unit_tests` from projection-only
  complete quality behavior and must not claim live SAP/BTP validation.

## Deliberately Deferred

`atc_run`, `lint_and_fix`, and `list_rules` remain unimplemented through the
facade. ATC remains projection-only for a later slice. No create/write/
activation behavior, live SAP validation, or additional quality behavior is in
scope.

## Capabilities

### Modified Capabilities

- `adt-mcp`: expands the opt-in partial quality facade with one safe-execute
  AUnit action backed by shared fine-grained behavior.
- `write-safety`: adds exact facade action evidence for the existing external
  AUnit execution inventory entry.

## Impact

- **Affected packages**: `adt-mcp`, `adt-services`, generated benchmark
  artifacts, and generated MCP documentation.
- **Out of scope**: ATC facade execution, lint fixing/rule listing, new SAP
  endpoints, live SAP/BTP validation, facade-by-default behavior, and changes
  to default full-surface registration.
