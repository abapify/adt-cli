## 1. Spec and schema/contract layering

- [x] 1.1 Create an OpenSpec change documenting direct `R3TR/SICF` inexact head-only metadata snapshot semantics, base/deleted safety, and the `.adt` payload boundary.
- [x] 1.2 Add the official SAP HTTP-service content schema under a non-colliding generator input name, regenerate generated schemas/types, and add schema parse/build coverage using minimal official-schema-valid evidence.
- [x] 1.3 Add response-typed read-only contract coverage for a discovery-validated dynamic HTTP-service collection path and regenerate the contract schema bridge; do not hardcode a collection or `wbobj2` route.
- [x] 1.4 Reuse discovery-resolution validation, add the client HTTP-service read service, fail-closed href validation, and type export/inference coverage.

## 2. ADK model and manifest policy

- [x] 2.1 Add a read-only ADK SICF model/registration and tests proving discovery-mediated loading, post-load resolved URI honesty, stable metadata mapping, optional-field absence, essential-field fail-closed validation, and read-only operation rejection.
- [x] 2.2 Add SICF to metadata snapshot eligibility only for direct `R3TR/SICF` rows, preserving typed unsupported behavior for indirect/evidence-missing rows.
- [x] 2.3 Add manifest tests for direct snapshots, discovery-resolution fail-closed typed unsupported behavior, deleted fail-closed behavior, and non-direct fail-closed behavior.

## 3. Flow materialization and provenance

- [x] 3.1 Add head-mode flow regression coverage proving `.sicf.xml` materialization through the abapGit plugin and no source reads.
- [x] 3.2 Prove exact:false/caveat propagation, empty immutable selections, no `.adt` payload duplication, disabled exact-head reuse, and base-mode fail-closed behavior for SICF.

## 4. Verification and delivery

- [x] 4.1 Run strict OpenSpec validation, focused Nx tests/typecheck/lint/build for affected packages, and required formatting checks.
- [x] 4.2 Commit small atomic conventional commits and push only the feature branch; the orchestrator opens the PR.
