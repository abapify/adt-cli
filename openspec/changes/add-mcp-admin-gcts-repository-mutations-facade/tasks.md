# Tasks

## Implementation

- [x] Extract exact create/clone/pull repository mutation implementations into shared operations, preserving endpoint/output/error-prefix behavior while fine-grained tools and facade executors become thin adapters.
- [x] Add typed `gcts_create_repo`, `gcts_clone_repo`, and `gcts_pull` facade actions with explicit static dispatch.
- [x] Add facade-only strict validation for required non-empty fields, optional non-empty strings, role/type enums, cross-action fields, unknown fields, raw URI fields, unrelated mutation fields, and generic control fields before client resolution.
- [x] Bind the actions exactly to `sap.gcts.repository.create`, `sap.gcts.repository.clone`, and `sap.gcts.repository.pull` and preserve existing fine-grained/CLI bindings.
- [x] Classify all three actions as write in scope and destination/write-authority projections.
- [x] Suppress repository identifiers, URLs, type metadata, and tokens from object/package/transport/write-safety policy evidence structurally; keep `vcsToken` out of audit evidence.
- [x] Keep coarse `gcts`, repository delete/push, branch delete, commit, other mutating gCTS actions, and generic operation dispatch unimplemented and fail-closed.

## Verification

- [x] Extend facade tests for exact output equality, endpoint/body behavior, defaults and explicit config/token behavior, validation ordering, cross-action leakage, unknown/mutation/raw-URI rejection, and exact error prefixes.
- [x] Extend write-safety inventory/enforcement tests for exact bindings/evidence, read-only denial, write-only transport-mutation denial, write+transport admission, ancillary evidence suppression, and `vcsToken` secrecy.
- [x] Extend scope/destination projection tests for exact enum behavior, read-only exclusion, write admission/projection, wrong destination denial before write-safety, and fail-closed unknown/coarse mutations.
- [x] Extend HTTP session-reuse equality and CLI parity harness evidence using the mock server only; add clone parity and document the create public-envelope boundary truthfully.
- [x] Update benchmark/projection inputs and regenerate generated artifacts through owning generators.
- [x] Regenerate MCP docs through the owning generator and build the website.
- [x] Run focused tests, Nx quality gates, docs checks, website build, formatting, and `git diff --check`.
