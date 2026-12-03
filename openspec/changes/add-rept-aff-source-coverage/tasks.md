# Tasks

## 1. Specification and schema chain

- [x] 1.1 Create the strict OpenSpec change before implementation.
- [x] 1.2 Add official `sap/textelements.xsd` to generation targets, regenerate through the existing workflow, and add schema tests with sanitized faithful fixtures.
- [x] 1.3 Add read-only typed program textelements metadata and source-part contracts; wire them into the client surface without write/lock/activation operations.

## 2. ADK ownership and manifest discovery

- [x] 2.1 Add and register the loadable `PROG/PX` text-pool model implementing the loaded-metadata contract.
- [x] 2.2 Resolve only explicit same-name non-deleted `LIMU/REPT` rows; fail bare, composite, deletion, class, and function-group rows closed with typed ownership diagnostics.
- [x] 2.3 Discover only symbols/selections/headings `rept:subobject` entries, safely resolve/dedupe links, and disable unproven derivation/active-head fallback.

## 3. AFF materialization and flow coverage

- [x] 3.1 Serialize exact selected raw parts byte-faithfully to AFF `.properties` filenames in abapGit AFF mode; reject them with typed unsupported diagnostics in legacy mode.
- [x] 3.2 Preserve source roles/provenance in `.adt` descriptors without copying payload text and report unproven rows as typed gaps.

## 4. Verification

- [x] 4.1 Add focused schema/contract/ADK/plugin/flow regression tests using sanitized faithful evidence.
- [x] 4.2 Run strict OpenSpec validation, focused tests, affected package tests, typecheck/lint, `bunx nx format:write` before commit, and `bunx nx format:check` before push.
- [ ] 4.3 Commit atomically, push the scoped branch, and open a non-merged PR.
