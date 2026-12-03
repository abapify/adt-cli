## 1. Spec and manifest semantics

- [x] 1.1 Create an OpenSpec change documenting direct `R3TR/MSAG` inexact head-only metadata snapshot semantics, explicit `LIMU/MESS`/DOCU/PARA exclusions, base-mode safety, and the `.adt` payload boundary.
- [x] 1.2 Add ADK manifest tests for direct MSAG metadata snapshots, deleted MSAG behavior, `LIMU/MESS` typed unsupported behavior, and unchanged ordinary unsupported behavior.
- [x] 1.3 Add MSAG to the snapshot object-type policy with the narrowest code change.

## 1a. Corrective: evidence-based LIMU/MESS ownership

- [x] 1a.1 Replace the unconditional `LIMU/MESS` block with evidence-based resolution: MSAG-main-type wbtype (incl. subtype forms such as MSAG/MS) plus messageclass URI resolve to the `R3TR/MSAG` owner; composite names are never parsed.
- [x] 1a.2 Fail unevidenced rows closed as typed unsupported with `MESS_SOURCE_OWNER_UNRESOLVED` through the existing resolution-diagnostic mechanism.
- [x] 1a.3 Fix the flow guard mismatch: `isMetadataSnapshotEntry` evaluates the materialized repository object (`repositoryObject ?? object`), and caveat evidence names the materialized MSAG owner.
- [x] 1a.4 Extend ADK and adt-flow tests for explicit-evidence resolution, deduplication, fail-closed rows, and owner-resolved MSAG materialization.

## 2. Flow materialization and provenance

- [x] 2.1 Add head-mode flow regression coverage for MSAG format-native materialization through the abapGit plugin.
- [x] 2.2 Prove descriptor caveat provenance, empty immutable selections, and no payload duplication in `.adt`.

## 3. Verification

- [x] 3.1 Run strict OpenSpec validation, focused tests, `bunx nx test adk`, `bunx nx test adt-flow`, lint/typecheck for affected packages, and formatting checks.
- [x] 3.2 Make one scoped commit on the MSAG snapshot branch, push it, and open a scoped draft PR linked to issue #385.
