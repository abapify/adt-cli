# Classify non-source CTS rows in coverage

## Why

Import-completeness evidence in issue #385 includes one row each for
`R3TR/TABU`, `R3TR/CDAT`, and `LIMU/ADIR`. These rows are not repository
source objects owned by the transport source manifest:

- SAP's object-type reference in `SAP/project-kernseife`
  (`btp/db/data/kernseife.db-ObjectTypes.csv`) titles `TABU` as "Table
  Contents" and `CDAT` as "View Cluster Maintenance: Data". SAP ABAP file
  format transport-recording comments likewise state that table changes are
  recorded as `R3TR TABU` entries
  (`SAP/abap-file-formats`, `file-formats/svim/type/zif_aff_svim_v1.intf.abap`).
- abapGit documents `TABU` as table data handled by its explicit data-config
  feature rather than as ordinary repository object source
  (<https://docs.abapgit.org/user-guide/reference/data-config.html>). That
  opt-in data feature does not make the row a repository source object in this
  source-boundary manifest.
- SAP ABAP file format documentation derives `R3TR` object identity from the
  ABAP object directory (`TADIR`), treating the directory as object
  bookkeeping. abapGit transport reconciliation explicitly ignores `LIMU ADIR`
  bookkeeping rows rather than serializing them as object payload
  (`abapGit/CI`, `src/zcl_abapgit_ci_repo.clas.abap`).

The manifest already excludes `R3TR/SUSK` with `outcome='non-source'`, but
coverage assessment parses those resolutions without applying them to
inventory ownership. Consequently an intentionally excluded row can still
produce `COVERAGE_OWNERSHIP_UNMAPPED`, which is a false source-coverage gap.

## What Changes

1. Narrowly extend the existing non-source CTS classification to exactly
   `R3TR/TABU`, `R3TR/CDAT`, and `LIMU/ADIR`, alongside the existing
   `R3TR/SUSK` classification. `SVIM` is deliberately not included: SAP ships
   an ABAP file format for it, so it is a repository object type even when
   currently unsupported by this SDK.
2. Keep non-source rows visible in transport inventory and
   `inventoryResolutions` for audit, while producing no materialization
   entries and no source-history retrieval.
3. Teach coverage assessment that a `non-source` inventory resolution is an
   intentional exclusion. These rows are removed from the source-relevant
   inventory denominator and numerator rather than being reported as ownership
   gaps. Schema version 1 is unchanged and no additive count is introduced;
   `inventoryResolutions` remains the audit channel.
4. Preserve unresolved and ordinary unsupported rows as typed omissions and
   unmapped source-relevant rows as `COVERAGE_OWNERSHIP_UNMAPPED`.

## Evidence Boundary

This change is based on static SAP/abapGit object-type evidence and the
observed rows in issue #385. No live SAP validation is claimed; no SAP
credentials are available in this workspace.

## Impact

Scoped to `packages/adk`, `packages/adt-flow`, their regression tests, and
this OpenSpec change. There is no CLI, storage, provider, or dependency
change. Consumers that need the full CTS inventory continue to use the
report's raw inventory plus `inventoryResolutions`.
