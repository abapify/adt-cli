# Tasks

## Implementation

- [x] Add typed `gcts_config_set` and `gcts_config_unset` facade actions with explicit static dispatch.
- [x] Reuse `executeGctsConfig` exactly for set/unset without changing fine-grained public behavior.
- [x] Add facade-only strict validation for required non-empty fields, cross-action fields, unknown fields, raw URI fields, unrelated mutation fields, and rejection of `value` on unset before client resolution.
- [x] Bind both actions exactly to `sap.gcts.config.write` and preserve existing fine-grained/CLI bindings.
- [x] Classify both actions as write in scope and destination/write-authority projections.
- [x] Suppress `rid`, `key`, and secret-sensitive `value` from object/package/transport/write-safety/audit evidence.

## Verification

- [x] Extend facade tests for exact output equality, endpoint behavior, validation ordering, cross-action leakage, unset `value` rejection, unknown/mutation fields, and exact error prefixes.
- [x] Extend write-safety inventory/enforcement tests for exact bindings, read-only denial, write-enabled admission, and evidence suppression.
- [x] Extend scope/destination projection tests for exact enum behavior and fail-closed unknown mutations.
- [x] Extend HTTP session-reuse equality and CLI parity harness evidence using the mock server only.
- [x] Update benchmark/projection inputs and regenerate generated artifacts through owning generators.
- [x] Regenerate MCP docs through the owning generator and build the website.
- [x] Run focused tests, Nx quality gates, docs checks, website build, formatting, and `git diff --check`.
