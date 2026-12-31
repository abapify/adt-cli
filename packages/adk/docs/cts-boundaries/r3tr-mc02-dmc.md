# R3TR MC02 — reverse-engineered semantics and boundary verdict

Status of the research behind the `DMC_MIGRATION_OBJECT_UNSUPPORTED` classification for
`R3TR MC02` rows in `packages/adk/src/transport-source-manifest.ts`. Evidence levels are
labeled explicitly: **VERIFIED** (multiple independent public sources or in-repo captures)
vs **HYPOTHESIS** (unproven). Upstream driver:
https://github.com/abapify/adt-cli/issues/516 (bead `adt-3kov`). The companion documents
for the other DMC-family boundaries in this directory are
[r3tr-rule-dmc.md](r3tr-rule-dmc.md), [r3tr-trob-dmc.md](r3tr-trob-dmc.md),
[r3tr-vrbl-dmc.md](r3tr-vrbl-dmc.md), and [r3tr-cntn-dmc.md](r3tr-cntn-dmc.md).

## Verdict

**No serializer can be implemented for `R3TR MC02` from available evidence, and none
should be guessed.** The object type has no ADT resource, no upstream abapGit serializer,
and no ABAP File Format definition. The correct handling is the already-shipped
fail-closed classification (`DMC_MIGRATION_OBJECT_UNSUPPORTED`, added in
https://github.com/abapify/adt-cli/pull/530) — MC02 is already a member of
`DMC_MIGRATION_OBJECT_TYPES` in `transport-source-manifest.ts` — not an alias and not a
serializer. The upstream issue's "message-class related subtype" hypothesis is disproven
(see below); its proposed MSAG fold is rejected and pinned by tests.

## What R3TR MC02 actually is — VERIFIED

`R3TR MC02` is a transport object of the SAP S/4HANA migration cockpit (DMC framework,
modeled in transaction LTMOM) for the **staging-tables** approach. SAP's own object-type
short text is **"Migration Cockpit: Staging"**. Independent public sources:

- SAP's own object-type catalog shipped in the open-source
  [SAP/project-kernseife](https://github.com/SAP/project-kernseife) repository
  (`btp/db/data/kernseife.db-ObjectTypes.csv`, 1755 object types): row
  `MC02,Migration Cockpit: Staging,exotic`. The migration-cockpit family in the same
  catalog is `MC01` ("Migration Cockpit Project"), `MC02` ("Migration Cockpit: Staging"),
  and `MCDT` ("Migration Cockpit Project - Direct Transfer").
- The development package `CNV_MC_TPM` ("Transport Migration Cockpit", software
  component CA-LT, parent package `/LTB/MC`) contains exactly the two tables
  `CNV_MC_TPM_CLU` ("Cluster table for logical transport object") and `CNV_MC_TPM_MC02`
  ("Master table for MC02") —
  https://docsfortec.com/sap/S4/development-packages/CNV_MC_TPM/. This independently
  verifies the "CNV_MC_TPM master entry" phrasing the manifest diagnostic and the ADK
  test already use for MC02 rows.
- SAP's migration cockpit transport concept: the staging-tables transport functionality
  (as of S/4HANA 2021) adds projects, migration objects, and rules to a transport
  request in LTMOM; only definitions are transported — no values (no mapping values).
  https://community.sap.com/t5/enterprise-resource-planning-blog-posts-by-members/sap-s-4hana-migration-cockpit-transport-concept-between-directly-from-sap/ba-p/13560064

**HYPOTHESIS (labeled):** the precise split between the three catalogued
migration-cockpit transport types — `MC01` (project), `MC02` (staging), `MCDT` (direct
transfer) — beyond the short texts. The naming aligns with SAP's two documented transfer
approaches (staging tables vs direct connection), suggesting `MC02` carries the
staging-approach project content while `MCDT` carries the direct-transfer one, but a
real LTMOM transport-container export is needed to prove what an individual `MC02` row
packs (the cluster table `CNV_MC_TPM_CLU` packs the logical transport object). The same
applies to `MC01`'s relation to the package: the in-repo ADK fixture labels MC01 a
"CNV_MC_TPM header entry", but the public `CNV_MC_TPM` listing documents no MC01
backing table, so that label is unverified from public sources.

## The upstream issue's "message-class" framing is a dashboard mislabel

The upstream issue describes MC02 as a "message-class related subtype ... likely folds
into MSAG". **VERIFIED (disproven as a type-semantics claim):**

- The message-class object type is `MSAG` ("Message Class" per the same kernseife
  catalog) with its own ADT surface (`/sap/bc/adt/messageclass`) and its own abapGit
  serializer (`LCL_OBJECT_MSAG`, `zcl_abapgit_object_msag`). No message-class surface
  named `MC02` exists in the catalog or ADT discovery, and the two public TADIR
  compilations consulted for the DMC family
  (https://sap-tips.fjourneau.net/2025/01/11/sap-technical-object-types/ and
  https://juejin.cn/post/6955052246090383396) list no `MC02` row at all.
- The kernseife catalog contains exactly ONE `MC02` row and it is migration cockpit.
- The in-repo cached ADT discovery capture
  (`packages/adt-client/fixtures/sap/bc/adt/core/discovery.xml`) has zero `MC02`
  occurrences, and the family-wide fresh live capture (December 2026, documented in
  r3tr-rule-dmc.md) found zero `DMC`/`LTMOM`/`migration`/`CNV_` terms in the full
  service document.

**HYPOTHESIS (labeled, plausible origin of the mislabel):** the `MC` prefix is crowded
with unrelated types in the same catalog (`MCID`/`MCOB` matchcode objects, LIS
info-structure types `MCIN`/`MCUA`/`MCUN`), and "MC" plausibly read as "message class"
to a dashboard labeler — the same dashboard-mislabel pattern as `RULE` ("validation /
check rules"), `TROB` ("transport object entries"), `VRBL` ("report variant"), and
`CNTN` ("SWF/BOR container"). The mislabel matters only for framing: the three-surface
verdict is identical either way, because no surface exists for either reading.

## Why serialization is impossible without live evidence — VERIFIED

The three-surface test, same as RULE/TROB/VRBL/CNTN. All three are absent:

1. **ADT resource**: no DMC/LTMOM area exists in discovery (family-wide fresh live
   capture documented in r3tr-rule-dmc.md; in-repo cached capture has zero `MC02`
   entries).
2. **abapGit serializer**: no `LCL_OBJECT_MC02` / `zcl_abapgit_object_mc02` exists
   upstream (abapGit `src/objects/` contains no MC-prefixed handler at all; the
   upstream issue's GitHub research found zero references across abapGit,
   abap-adt-api, sapcli, and jenkins-library), so there is no `.mc02.xml` file format
   to be compatible with. This repo would define the first such serializer — with
   nothing to be compatible with and no import target.
3. **ABAP File Format**: no DMC object type is defined in SAP's `abap-file-formats`
   repository (verified for the family in r3tr-rule-dmc.md; the format list contains
   `msag` but no `mc0*`).

Guessing the endpoint contract or the XML shape would ship a serializer that corrupts
user objects — forbidden. DMC staging semantics require DMC framework artifacts this
ADT-only client cannot reach: an LTMOM transport-container export of a real
staging-approach project, or the `CNV_MC_TPM_MC02`/`CNV_MC_TPM_CLU` table layout, plus
an agreed Git file format. The only acceptable partial for this type is the
documentation and test markers produced here.

## What the transport pipeline already does with MC02 rows — VERIFIED (in-repo)

- **Fail-closed classification**: MC02 is a member of `DMC_MIGRATION_OBJECT_TYPES` in
  `packages/adk/src/transport-source-manifest.ts`; `resolveDmcMigrationReference`
  resolves MC02 rows to the dedicated `DMC_MIGRATION_OBJECT_UNSUPPORTED` diagnostic
  **before** the generic `OBJECT_TYPE_UNSUPPORTED` fallback, with a message that names
  the CNV_MC_TPM master entry among the DMC kinds. MC02 rows are therefore typed as
  unsupported with a recorded cause, never silently dropped by the generic path.
- **Bookkeeping persistence**: every CTS row — MC02 included — stays in `inventory`
  and `inventoryResolutions` (audit channel) and is persisted in the flow transport
  descriptor as a **normalized projection** of the CTS rows; the shared mechanics are
  documented in [r3tr-trob-dmc.md](r3tr-trob-dmc.md).
- **Test coverage**: `packages/adk/tests/transport-source-manifest.test.ts` already
  pins the MC02 case (`Z_MIG_MC_OBJECT`, "CNV_MC_TPM master entry"), and
  `packages/adt-flow/tests/coverage-assessment.test.ts` carries an MC02 fixture row
  with the same diagnostic.

## Dispositions considered and rejected

- **Alias into the `MSAG` message-class handler** (the issue's own proposal, made
  concrete): wrong object family. The `MSAG` handler serializes message classes
  (T100A/T100); routing MC02 rows into it would materialize DMC staging transport
  entries as message classes. Pinned by `mc02-dmc-boundary.test.ts`.
- **Alias into `MC01`** (the catalog's "Migration Cockpit Project"): no handler exists
  for `MC01` either (in-repo registry), and the MC01/MC02 short texts name different
  transport types; an alias in either direction would still cross the unverified
  MC01/MC02 split.
- **abapGit object handler** (`LCL_OBJECT_MC02`-style): dead code. The ADK model layer
  requires an ADT contract to load from and save to (`add-object-type` recipe steps
  1-2); no such endpoint exists, so a handler would fabricate a file format no client
  consumes and no system can materialize.
- **Reclassification to `non-source`** (the TABU/CDAT/ADIR/SUSK pattern from
  `classify-non-source-cts-coverage`): rejected. MC02 is a DMC framework definition
  with content, not table data or object-directory bookkeeping; the established design
  keeps unsupported repository object types visible as typed source-relevant omissions,
  and the upstream issue's counting caveat requires per-row diagnostic confirmation
  from adoption artifacts before any behavioral change.

## What evidence would change the verdict

- An ADT discovery capture (or public ADT documentation) showing a DMC staging
  workbench resource able to serve migration cockpit staging projects.
- Upstream abapGit gaining an MC02 serializer (a concrete `.mc02.xml` format to match).
- SAP-side artifacts this ADT-only client cannot reach today: an LTMOM
  transport-container export of a real staging-approach project, or the
  `CNV_MC_TPM_MC02`/`CNV_MC_TPM_CLU` table layout, plus an agreed Git file format.
- Until then: keep the fail-closed diagnostic; the boundary tests below pin it.

## DMC transport family map — VERIFIED (public TADIR lists + CNV_MC_TPM package doc)

`MC02` is covered by `DMC_MIGRATION_OBJECT_TYPES` in `transport-source-manifest.ts`
together with `RULE`, `TROB`, `VRBL`, `CNTN`, `MC01`, `RCAL`, `COBJ`, `SREL`, `CNPA`,
`PROJ`, `SPRJ`, and — since bead `adt-c6k9` — the transport-settings siblings `RULC`,
`TROC`, `FVAC`, `FVAL`, `CNPC` — see the family map in
[r3tr-rule-dmc.md](r3tr-rule-dmc.md). The
`RULE`, `TROB`, `VRBL`, and `CNTN` members have their own evidence tables and verdicts
([r3tr-rule-dmc.md](r3tr-rule-dmc.md), [r3tr-trob-dmc.md](r3tr-trob-dmc.md),
[r3tr-vrbl-dmc.md](r3tr-vrbl-dmc.md), [r3tr-cntn-dmc.md](r3tr-cntn-dmc.md)).
`MC02` rows are the CNV_MC_TPM master entries (table `CNV_MC_TPM_MC02` "Master table
for MC02", package `CNV_MC_TPM` "Transport Migration Cockpit", CA-LT).
**HYPOTHESIS (labeled):** `MC01`'s relation to the same package — the in-repo ADK
fixture labels MC01 a "CNV_MC_TPM header entry", but the public package listing
documents no MC01 backing table.

## Test markers

- `packages/adt-plugin-abapgit/tests/handlers/mc02-dmc-boundary.test.ts` — pins that
  no abapGit handler exists for `MC02` (or the sibling `MC01`), that the `MSAG`
  message-class handler must not alias it, and that the registry exposes no main-type
  fallback; includes todo blocks marking the unknowns above.
- `packages/adk/tests/transport-source-manifest.test.ts` — pins the fail-closed
  `DMC_MIGRATION_OBJECT_UNSUPPORTED` diagnostic for the covered set (existing, the
  `Z_MIG_MC_OBJECT` case).
