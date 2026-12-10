## Implementation

- [x] Inspect the existing write-safety parser, scope catalogue, destination action projection, server composition, and direct registration seams.
- [x] Implement a pure deterministic deny-action discovery projection helper using the shared parser and generic dynamic-action catalogue metadata.
- [x] Compose the projection for non-destination canonical and direct registration without changing enforcement or registration behavior.
- [x] Compose the projection with destination-mode discovery without weakening admission, counters, one-shot grants, safe-execute filtering, frozen-source behavior, or direct-call enforcement.
- [x] Add pure/unit tests for fine-grained operation hiding, exact and prefix action pruning, whole-tool omission, empty-policy identity, low-level unserved-operation projection tolerance, gcts_config generic behavior, and enum order preservation.
- [x] Add real MCP tools/list integration coverage for facade and explicit full/both surfaces plus direct-call `WRITE_SAFETY_ACTION_DENIED` regressions.
- [x] Add destination-mode tools/list and direct-call regression coverage proving composition with existing access/safe-execute filtering.
- [x] Update operator/security/deployment documentation and any now-inaccurate comparison copy; do not hand-edit generated tool artifacts.
- [x] Run strict OpenSpec validation, package tests/typecheck/lint/build, docs validation when docs are edited, formatting, and diff checks.
