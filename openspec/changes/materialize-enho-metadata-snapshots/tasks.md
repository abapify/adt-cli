## 1. Contract and client layering

- [x] 1.1 Create OpenSpec artifacts for direct subtype-proven `R3TR/ENHO` inexact head-only metadata snapshot semantics.
- [x] 1.2 Add a discovery-mediated response-typed enhoxhh read contract without changing the existing write contract shape.
- [x] 1.3 Add the ENHO discovery-resolution client service, fail-closed href/name validation, service exports, and focused contract/client tests.

## 2. ADK model and manifest policy

- [x] 2.1 Extend `AdkBadi` with typed read-only metadata loading and loaded-metadata access while preserving write methods.
- [x] 2.2 Register ENHO and add subtype-evidence-gated direct-row metadata snapshot eligibility.
- [x] 2.3 Add ADK and manifest regression tests for proven XHH rows, missing/contradictory subtype evidence, discovery failure, non-direct rows, and deleted rows.

## 3. Format and flow materialization

- [x] 3.1 Make the abapGit ENHO serializer fail closed without subtype evidence and omit unsupported BAdI implementation/filter payload tables.
- [x] 3.2 Add head-mode flow coverage proving `.enho.xml` materialization, no source reads, exact:false/caveat propagation, no `.adt` payload duplication, no exact-head reuse, and base-mode fail-closed behavior.

## 4. Verification and delivery

- [x] 4.1 Run strict OpenSpec validation, focused Nx tests/typecheck/lint/build for affected packages, and required formatting checks.
- [x] 4.2 Commit verified atomic changes and push only the feature branch; do not open a PR.
