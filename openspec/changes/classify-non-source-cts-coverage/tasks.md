# Tasks

## 1. Specification

- [x] 1.1 Document the evidence, exclusion semantics, and no-live-SAP boundary
      in this OpenSpec change.
- [x] 1.2 Validate the change with strict OpenSpec validation.

## 2. ADK manifest classification

- [x] 2.1 Add regression coverage proving `R3TR/TABU`, `R3TR/CDAT`, and
      `LIMU/ADIR` are non-source audit rows with no materialization.
- [x] 2.2 Add regression coverage proving `SVIM` is not classified as
      non-source.
- [x] 2.3 Implement the narrow object-key classification.

## 3. Coverage assessment

- [x] 3.1 Add regression coverage proving non-source rows do not emit
      `COVERAGE_OWNERSHIP_UNMAPPED` and are excluded from source-relevant
      inventory counts.
- [x] 3.2 Add regression coverage proving unresolved and ordinary unmapped
      rows keep their existing omissions.
- [x] 3.3 Implement non-source-aware inventory assessment.

## 4. Gates

- [x] 4.1 Run focused `adk` and `adt-flow` tests through Nx.
- [x] 4.2 Run typecheck and lint for affected packages through Nx.
- [x] 4.3 Run `bunx nx format:write` before commit and `bunx nx format:check`
      before push.
