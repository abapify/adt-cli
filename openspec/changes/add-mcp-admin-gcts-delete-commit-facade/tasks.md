# Tasks

## Implementation

- [x] Extract exact delete/commit implementations into shared operations, preserving endpoint/output/error-prefix behavior while fine-grained tools and facade executors become thin adapters.
- [x] Add typed `gcts_delete_repo` and `gcts_commit` facade actions with explicit static dispatch.
- [x] Add facade-only strict validation for required non-empty fields, optional non-empty strings, corrnr/devc exclusivity, cross-action fields, unknown fields, raw URI fields, unrelated mutation fields, and generic control fields before client resolution.
- [x] Bind the actions exactly to `sap.gcts.repository.delete` and `sap.gcts.commit` and preserve existing fine-grained/CLI bindings.
- [x] Keep delete destructive-delete-gated and commit external-side-effects-gated; prove cross-granular opt-ins do not admit the other action.
- [x] Classify both actions as write in scope and destination/write-authority projections while read-only authority excludes them.
- [x] Suppress delete rid and invalid generic fields from object/package/transport/write-safety policy evidence structurally.
- [x] Project exact commit policy evidence: corrnr as transport evidence, no-corrnr package evidence as `devc ?? rid`, no package evidence with corrnr, and no message/description evidence.
- [x] Keep coarse `gcts`, repository push, branch delete, other mutating gCTS actions, and generic operation dispatch unimplemented and fail-closed.

## Verification

- [x] Extend facade tests for exact output equality, exact endpoints/bodies, package fallback, explicit devc, corrnr, explicit/default messages, uppercase behavior, optional description, validation ordering, cross-action leakage, unknown/mutation/raw-URI rejection, corrnr+devc rejection, and exact error prefixes.
- [x] Extend write-safety inventory/enforcement tests for exact bindings/evidence, read-only denial, write-only granular denial, distinct granular admissions, ancillary delete evidence suppression, exact commit evidence, metadata secrecy, and invalid generic-field exclusion.
- [x] Extend scope/destination projection tests for exact enum behavior, read-only exclusion, write admission/projection, wrong destination denial before write-safety, and fail-closed unknown/coarse mutations.
- [x] Extend HTTP session-reuse equality and CLI parity harness evidence using the mock server only; add delete parity, strengthen exact commit comparison, and document the static/idempotent mock boundary truthfully.
- [x] Update benchmark/projection inputs and regenerate generated artifacts through owning generators.
- [x] Regenerate MCP docs through the owning generator and build the website.
- [x] Run focused tests, Nx quality gates, docs checks, website build, formatting, and `git diff --check`.
