# Why

The canonical `sap_write` facade actions `update_source` and `edit_method`
validate their required inputs strictly, but their schemas intentionally kept
the loose fine-grained compatibility object shape: cross-action fields other
than the explicitly inventoried conflicting keys, and truly unknown keys, were
accepted and silently ignored. Silent acceptance of non-action-specific input
is ambiguous evidence — a caller cannot tell whether `activate`, `sourceDir`,
`dryRun`, or a typo had any effect. Every other facade write action already
fails closed on unknown and irrelevant fields before client resolution; the
two source-write actions must meet the same strict action-specific boundary.

This slice is validation-only. It does not change fine-grained
`update_source`/`editMethod` behavior, endpoint behavior, write-safety
policy, auth, destination/scoped execution, session lifecycle, or
whitespace/padding semantics, and it is not evidence of live SAP behavior.

## What Changes

- `sap_write` actions `update_source` and `edit_method` reject every
  non-action-specific input key before client resolution through the shared
  facade-validation exact-key allowlist seam (the same pattern as
  `ADMIN_ACTION_ALLOWED_FIELDS`), rather than silently ignoring extra keys.
- The exact accepted key sets are: routing keys (`action`, `destination`,
  `baseUrl`, `client`, `username`, `password`, `systemId`), `objectName`,
  optional `objectType`, `sourceCode`, `lintBeforeWrite`, `lintPreset`,
  `transport`, and — for `edit_method` only — `methodName`.
- Cross-action fields (`methodName` on `update_source`, creation-only fields,
  clone source/target fields, checkin-only fields including `sourceDir` and
  raw `dryRun`, activation fields) and truly unknown keys fail closed before
  client resolution. Raw `objectUri`/`objectUris` remain rejected.
- Valid-input behavior is preserved exactly: no tightening of
  whitespace/padding semantics, no change to dispatch, delegation, or result
  projections.
- Regression tests prove deterministic pre-client rejection with zero
  client-factory calls for representative cross-action and unknown keys on
  both actions.
- Hand-written MCP reference documentation is updated to describe the strict
  boundary truthfully.

## Capabilities

### Modified Capabilities

- `adt-mcp-write-facade`: source-write action input validation becomes an
  exact action-specific key boundary instead of loose compatibility.

## Impact

- `packages/adt-mcp/src/lib/tools/sap-write.ts` — exact key allowlists wired
  into the shared `validateFacadeActionInput` seam.
- `packages/adt-mcp/tests/write-facade.test.ts` — regression coverage.
- `website/docs/mcp/tools/sap_write.md` — hand-written boundary section.
- No spec-level breaking change: previously accepted extra keys were never
  evidence inputs or behavior switches; they were documented as unreliable.
