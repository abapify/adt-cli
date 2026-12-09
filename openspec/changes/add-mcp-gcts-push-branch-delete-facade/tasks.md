# Tasks

## Implementation

- [x] Add exact push/branch-delete shared operations preserving contract invocation, full-result output, endpoint behavior, and exact error prefixes while fine-grained tools and facade executors become thin adapters.
- [x] Add fine-grained MCP `gcts_push` and `gcts_delete_branch` plus typed `sap_admin` actions with explicit static dispatch.
- [x] Add facade-only strict validation for required non-empty fields, cross-action fields, unknown fields, raw URI fields, unrelated mutation fields, and generic control fields before client resolution.
- [x] Add shared gCTS path-segment validation/encoding in typed contracts and pre-client-resolution MCP validation for push/branch-delete traversal-like input.
- [x] Bind fine/facade actions exactly to `sap.gcts.repository.push` and `sap.gcts.branch.delete` alongside existing CLI bindings; update truthful non-CLI-only evidence and preserve risk classes.
- [x] Classify both as write in scope and destination/write-authority projections; keep read-only authority closed.
- [x] Suppress repository and branch invocation inputs from object/package/transport/write-safety policy evidence structurally.
- [x] Keep coarse `gcts`, unlisted mutating gCTS actions, and generic operation dispatch unimplemented and fail-closed.

## Verification

- [x] Extend facade tests for exact output equality, exact endpoint/method evidence, strict validation ordering, cross-action leakage, unknown/raw-URI/generic-control rejection, exact error prefixes, and traversal-like input rejection without client resolution or SAP I/O.
- [x] Extend write-safety inventory/enforcement tests for exact bindings/evidence, read-only denial, write-only granular denial, correct opt-in admission, wrong-opt-in denial, and ancillary evidence suppression/audit proof.
- [x] Extend scope/destination projection tests for exact enum behavior, read-only exclusion, write admission/projection, wrong destination denial before write-safety, and fail-closed unknown/coarse mutations.
- [x] Extend HTTP session-reuse equality and CLI parity harness evidence using the mock server only and document the static/idempotent mock boundary.
- [x] Update benchmark/projection inputs and regenerate generated artifacts through owning generators.
- [x] Regenerate MCP docs through the owning generator and build the website.
- [x] Run focused tests, Nx quality gates, docs checks, website build, formatting, and `git diff --check`.
