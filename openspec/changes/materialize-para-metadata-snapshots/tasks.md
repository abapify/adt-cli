## 1. Spec and schema/contract layering

- [x] 1.1 Create an OpenSpec change documenting direct `R3TR/PARA` inexact head-only metadata snapshot semantics, session-state exclusion, base/deleted safety, and the `.adt` payload boundary.
- [x] 1.2 Add SAP `setgetparameters` to the schema generator inputs, regenerate generated schemas/types, and add schema parse/build coverage using minimal official-schema-valid evidence.
- [x] 1.3 Add response-typed read-only contract coverage for a discovery-validated dynamic PARA collection path and regenerate the contract schema bridge; do not hardcode `/sap/bc/adt/setgetparameters/parar` or any `/wbobj` route.
- [x] 1.4 Add client discovery-resolution service, fail-closed href validation, and type export/inference coverage required by package conventions.

## 2. ADK model and manifest policy

- [x] 2.1 Add a read-only ADK PARA model/registration and tests proving discovery-mediated loading, post-load resolved URI honesty, stable metadata mapping, and omission of `userValue`/`currentValue` from repository state.
- [x] 2.2 Add PARA to metadata snapshot eligibility only for direct `R3TR/PARA` rows, preserving typed unsupported behavior for indirect/evidence-missing rows.
- [x] 2.3 Add manifest tests for direct snapshots, discovery-resolution fail-closed typed unsupported behavior, deleted fail-closed behavior, and non-direct fail-closed behavior.

## 3. Flow materialization and provenance

- [x] 3.1 Add head-mode flow regression coverage proving `.para.xml` materialization through the abapGit plugin and no source reads.
- [x] 3.2 Prove exact:false/caveat propagation, empty immutable selections, no `.adt` payload duplication, disabled exact-head reuse, and base-mode fail-closed behavior for PARA.

## 4. Verification and delivery

- [x] 4.1 Run strict OpenSpec validation, focused Nx tests/typecheck/lint/build for affected packages, and required formatting checks.
- [x] 4.2 Commit small atomic conventional commits, push only the feature branch, and open a scoped draft PR linked to issue #385.
