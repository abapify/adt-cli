## Context

Facade write actions fall into two validation families:

1. Actions backed by `z.strictObject` schemas (`create_object_with_source`,
   `delete_object`, `clone_object`, `checkin_dry_run`, `checkin_apply`) reject
   unknown keys during schema parsing, plus inventoried cross-action fields
   through the shared irrelevant-fields check.
2. `update_source` and `edit_method` intentionally kept `z.looseObject`
   schemas to preserve fine-grained compatibility input semantics. Loose
   objects pass unknown keys through, so only the explicitly inventoried
   conflicting fields (`methodName`, `objectUri`, `objectUris`) were rejected;
   every other extra key was accepted and ignored.

The shared `validateFacadeActionInput` seam already supports an exact-key
`allowedFields` allowlist (used by `sap_admin` through
`ADMIN_ACTION_ALLOWED_FIELDS`) that runs before schema parsing and before any
client resolution, producing the canonical
`action does not accept <keys>` error text.

## Decisions

### Reuse the exact-key allowlist seam, do not fork validation

`update_source` and `edit_method` gain per-action allowlists in
`WRITE_ACTION_ALLOWED_FIELDS`, passed into the existing
`validateFacadeActionInput` `allowedFields` option. The seam owns both the
unknown-key detection and the error formatting; no parallel validation logic
is added. The allowlist check runs before the irrelevant-fields check and
before schema parsing, so every non-action-specific key — cross-action or
truly unknown — fails closed deterministically before client resolution.

The routing keys (`action`, `destination`, `baseUrl`, `client`, `username`,
`password`, `systemId`) are shared across all actions and factored into one
`WRITE_ACTION_ROUTING_FIELDS` constant, mirroring the admin facade pattern.

### Keep the loose object schemas, tighten only key admission

The `z.looseObject` schemas are unchanged: they still own required-key,
non-empty-string, and enum validation for the action-specific fields, and
valid-input behavior (including whitespace/padding semantics) is preserved
exactly. Because the allowlist rejects every non-allowlisted key first, loose
pass-through is unreachable for unknown keys; switching the schemas to strict
objects would be behaviorally redundant and is deliberately out of scope.

### Layering with MCP-level union validation

The tool's union input schema types some cross-action keys (e.g.
`objectTypes` as an array, `objectUri`/`objectUris` as `z.never()`).
SDK-level input validation may therefore reject type-incompatible values for
those keys before the facade handler runs. Both layers are deterministic
pre-client-resolution fail-closed boundaries; the facade allowlist is the
authoritative action-specific boundary, and tests use union-schema-conforming
values so the facade layer is what rejects the key.

### Irrelevant-fields inventories become empty for source-write actions

Because the exact-key allowlist subsumes every irrelevant field, the
`WRITE_ACTION_IRRELEVANT_FIELDS` entries for `update_source` and
`edit_method` are emptied with an explanatory comment rather than keeping
dead unreachable configuration.

## Non-goals

- No change to fine-grained `update_source`/`editMethod` behavior or output.
- No change to endpoint behavior, write-safety policy, auth,
  destination/scoped execution, or session lifecycle.
- No tightening of whitespace/padding semantics for the source-write actions.
- No live SAP validation claims; evidence is unit/in-memory mock only.
