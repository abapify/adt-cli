# Tasks

- [x] Add red-before regression tests for colliding QName type references across all shared codegen reference positions.
- [x] Implement the central namespace-aware QName/type-reference resolution seam.
- [x] Preserve include declaration provenance through object identity without cloning declarations.
- [x] Verify focused tests, full ts-xsd tests, typecheck, lint, build, formatting, and downstream schema freshness.
- [x] Tighten documented no-default-namespace unprefixed QName handling and preserve legacy fallback only for binding-less in-memory fixtures.
- [x] Track include-only transitive imports, deduplicate merged views by original schema identity, filter composite candidates by expanded namespace, and preserve clone provenance across repeated resolution.
- [x] Resolve nested intermediate dependency modules through canonical synthetic in-memory module identities.
- [x] Index pre-resolved imported declarations by declaring namespace, deduplicate shared declaration identity across include views, and register dependency provenance before composite graphs.
- [x] Preserve union precedence when flattening array element types.
