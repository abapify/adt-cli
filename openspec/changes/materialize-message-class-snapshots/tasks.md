## 1. Spec and manifest semantics

- [x] 1.1 Create an OpenSpec change documenting direct `R3TR/MSAG` inexact head-only metadata snapshot semantics, explicit `LIMU/MESS`/DOCU/PARA exclusions, base-mode safety, and the `.adt` payload boundary.
- [x] 1.2 Add ADK manifest tests for direct MSAG metadata snapshots, deleted MSAG behavior, `LIMU/MESS` typed unsupported behavior, and unchanged ordinary unsupported behavior.
- [x] 1.3 Add MSAG to the snapshot object-type policy with the narrowest code change.

## 2. Flow materialization and provenance

- [x] 2.1 Add head-mode flow regression coverage for MSAG format-native materialization through the abapGit plugin.
- [x] 2.2 Prove descriptor caveat provenance, empty immutable selections, and no payload duplication in `.adt`.

## 3. Verification

- [x] 3.1 Run strict OpenSpec validation, focused tests, `bunx nx test adk`, `bunx nx test adt-flow`, lint/typecheck for affected packages, and formatting checks.
- [x] 3.2 Make one scoped commit on the MSAG snapshot branch, push it, and open a scoped draft PR linked to issue #385.
