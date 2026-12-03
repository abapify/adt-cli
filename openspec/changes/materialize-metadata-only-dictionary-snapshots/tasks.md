## 1. Spec and manifest semantics

- [x] 1.1 Create an OpenSpec change documenting inexact head-only metadata snapshot semantics, DEVC exclusion, base-mode safety, and the `.adt` payload boundary.
- [x] 1.2 Add ADK manifest tests for DOMA, DTEL, TTYP metadata snapshots and DEVC package-boundary exclusion.
- [x] 1.3 Implement additive manifest diagnostics/change kind and object-specific behavior.

## 2. Flow materialization and provenance

- [x] 2.1 Add head-mode flow tests for DOMA, DTEL, and TTYP format-native materialization.
- [x] 2.2 Add base-mode fail-closed/partial omission tests.
- [x] 2.3 Implement metadata-snapshot materialization through the existing format plugin path.
- [x] 2.4 Record descriptor caveat provenance without duplicating object payloads and exclude snapshots from exact-head reuse.

## 3. Reporting and assessment

- [x] 3.1 Add structured caveat evidence to checkout results and reports.
- [x] 3.2 Validate/expose caveats in coverage assessment.
- [x] 3.3 Add regression coverage for caveat visibility and v1 REST compatibility.

## 4. Verification

- [x] 4.1 Run focused tests, `bunx nx test adk`, `bunx nx test adt-flow`, lint/typecheck for affected consumers, and `bunx nx format:write`.
- [x] 4.2 Make one scoped commit on `fix/metadata-only-dictionary-snapshots` without pushing.
