# Tasks

## Implementation

- [x] Extract exact create/checkout/switch branch mutation implementations into shared operations, preserving endpoint/output/error-prefix behavior while hardening repository-read failure handling consistently across fine-grained and facade execution.
- [x] Add typed `gcts_create_branch`, `gcts_checkout_branch`, and `gcts_switch_branch` facade actions with explicit static dispatch.
- [x] Add facade-only strict validation for required non-empty fields, optional non-empty `currentBranch`, cross-action fields, unknown fields, raw URI fields, unrelated mutation fields, and generic control fields before client resolution.
- [x] Bind all three actions exactly to `sap.gcts.branch.write` and preserve existing fine-grained/CLI bindings.
- [x] Classify all three actions as write in scope and destination/write-authority projections.
- [x] Suppress `rid`, branch names, and `currentBranch` from object/package/transport/write-safety policy evidence structurally.

## Verification

- [x] Extend facade tests for exact output equality, endpoint/body/query behavior, explicit and omitted `currentBranch` behavior, validation ordering, cross-action leakage, unknown/mutation/raw-URI rejection, and exact error prefixes.
- [x] Add regression tests that repository auto-detection failures stop before checkout/switch mutation endpoints and empty auto-detected branches fall back to `main` in MCP and CLI paths.
- [x] Extend write-safety inventory/enforcement tests for exact bindings/evidence, read-only denial, write-only transport-mutation denial, write+transport admission, and evidence suppression.
- [x] Extend scope/destination projection tests for exact enum behavior, read-only exclusion, write admission/projection, wrong destination denial before write-safety, and fail-closed unknown/coarse mutations.
- [x] Extend HTTP session-reuse equality and CLI parity harness evidence using the mock server only.
- [x] Update benchmark/projection inputs and regenerate generated artifacts through owning generators.
- [x] Regenerate MCP docs through the owning generator and build the website.
- [x] Run focused tests, Nx quality gates, docs checks, website build, formatting, and `git diff --check`.
