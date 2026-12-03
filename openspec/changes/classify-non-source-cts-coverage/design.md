# Design: non-source CTS rows in coverage

## Context

`buildTransportSourceManifest` keeps complete CTS inventory for audit, but
filters known non-source rows before repository-owner resolution and
materialization. It then emits `outcome='non-source'` inventory resolutions.
`assessFlowCheckoutCoverage` validates that schema but currently only uses
`resolved` and `unresolved` resolutions when mapping inventory.

## Decision: narrow object-key classification

Classify only the evidence-backed object keys `R3TR/TABU`, `R3TR/CDAT`, and
`LIMU/ADIR` in addition to existing `R3TR/SUSK`.

- `TABU`/`CDAT` transport entries carry table/view-cluster data content. Even
  though abapGit has an opt-in table-data feature for `TABU`, that feature is
  outside this package's source-boundary manifest; the rows are not repository
  source objects and no source version or object metadata ownership can be
  materialized for them here.
- `ADIR` rows are object-directory bookkeeping. The directory entry can point
  to repository ownership, but it is not itself a standalone serializable
  source payload.
- `SVIM` is not classified as non-source because SAP's ABAP file formats
  repository contains an `SVIM` format. Unsupported repository object types
  must remain visible as typed unsupported or unresolved source-relevant
  omissions, not be silently excluded.

## Decision: counts exclude intentional non-source rows

Coverage inventory counts are source-relevant accounting. A row with a
matching `outcome='non-source'` resolution is therefore excluded from both
`inventory.entries` and `inventory.mapped` in the schema-version-1 assessment.
This is the smallest contract-preserving semantics: no result field is added,
the raw report inventory remains intact, and `inventoryResolutions` remains
the auditable explanation for the exclusion. A report containing only
non-source rows can be source-complete when no other omissions or unverified
files exist.

The alternative of counting these rows as `mapped` was rejected because they
are not mapped to source ownership and would make intentional data rows
indistinguishable from materializable source coverage. An additive
`nonSource` count was also rejected for this slice: it would expand the
public contract without adding evidence beyond the existing audit channel.

## Decision: unresolved/source behavior unchanged

Rows with `outcome='unresolved'` remain source-relevant and continue to emit
their typed diagnostic omission. Inventory rows with no resolution or owner
mapping continue to emit `COVERAGE_OWNERSHIP_UNMAPPED`. This keeps the fix
narrow and prevents non-source classification from hiding real source gaps.

## Risks

- Consumers that treated `inventory.entries` as total raw CTS rows must use
  report inventory length instead. The assessment contract is source-relevant
  coverage, and this change documents that interpretation.
- Static evidence cannot prove behavior on every SAP release. The classification
  is deliberately key-scoped and auditable so a future supported serialization
  contract can reverse or narrow it with an explicit spec change.

## Validation Plan

No live SAP validation is claimed. Regression tests use synthetic CTS rows and
persisted report payloads:

- manifest rows for TABU, CDAT, ADIR, and existing SUSK are non-source,
  visible in `inventoryResolutions`, and create no materialization entries or
  factory/source-history lookups;
- SVIM remains on the ordinary unsupported repository-object path;
- coverage emits no `COVERAGE_OWNERSHIP_UNMAPPED` for non-source rows and
  excludes them from assessment inventory counts;
- unresolved rows and ordinary unmapped rows keep their existing omissions.
