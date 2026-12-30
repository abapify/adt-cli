# R3TR RULE — reverse-engineered semantics and boundary verdict

Status of the research behind the `DMC_MIGRATION_OBJECT_UNSUPPORTED` classification for
`R3TR RULE` rows in `packages/adk/src/transport-source-manifest.ts`. Evidence levels are
labeled explicitly: **VERIFIED** (multiple independent public sources or in-repo live-system
captures) vs **HYPOTHESIS** (unproven). Upstream driver:
https://github.com/abapify/adt-cli/issues/502 (bead `adt-7gpu`).

## Verdict

**No serializer can be implemented for `R3TR RULE` from available evidence, and none should
be guessed.** The object type has no ADT resource, no upstream abapGit serializer, and no
ABAP File Format definition. The correct handling is the already-shipped fail-closed
classification (`DMC_MIGRATION_OBJECT_UNSUPPORTED`, added in
https://github.com/abapify/adt-cli/pull/530), not an alias and not a serializer.

## What R3TR RULE actually is — VERIFIED

`R3TR RULE` is a rule definition of the SAP S/4HANA migration cockpit (DMC framework,
modeled in transaction LTMOM). The standard TADIR text is
**"DMC: Definition and Implementation of a Rule"**.

- Public TADIR object-type lists (two independent compilations):
  https://sap-tips.fjourneau.net/2025/01/11/sap-technical-object-types/ and
  https://juejin.cn/post/6955052246090383396
- SAP Support guidance on LTMOM transports: you add **projects, migration objects, and
  rules** to a transport request; **only the definition of a rule is transported — no
  values (mapping values are not included)**.
  https://community.sap.com/t5/enterprise-resource-planning-q-a/regarding-fiori-app-f3473-transport-request-management/qaq-p/13990361
- SAP's public "SAP S/4HANA Migration Cockpit – Transport concept" document (staging-table
  scenario, transport functionality as of S/4HANA 2021):
  https://www.sap.com/documents/2021/10/6af5929d-007e-0010-bca6-c68f7e60039b.html

The upstream issue's framing "validation/check rules" is a mislabel from the adoption
dashboard: DMC rules do validate/transform data during a migration, which plausibly
produced the label, but `RULE` is not a generic validation framework object.
**HYPOTHESIS (disproven as a code hypothesis):** there is no `VALID_CHECK_RULE`-backed
`RULE` object type; no such backing table appears in any public TADIR list or SAP
documentation consulted. DMC rule definitions are stored and transported inside the DMC
framework, not as a DDIC validation table family.

## Why RULE is not a DRUL alias — VERIFIED

`R3TR DRUL` is an ABAP Dictionary object ("Dependency Rule") with its own ADT surface:

- Discovery (in-repo cached live capture,
  `packages/adt-client/fixtures/sap/bc/adt/core/discovery.xml`): collection
  `/sap/bc/adt/ddic/drul/sources`, title "Dependency Rule", content type
  `application/vnd.sap.adt.ddic.drul.v1+xml`, discovery category term `druldrl`, scheme
  `http://www.sap.com/wbobj/dictionary`.
- `RULE` and `DRUL` are distinct TADIR types from distinct frameworks (DMC/LTMOM vs DDIC).
  Searching discovery for "rule" hits only `druldrl` — which is how the alias hypothesis
  in the upstream issue originated. The hypothesis is disproven: aliasing `RULE` to the
  DRUL handler would resolve DMC rows to a DDIC object family they do not belong to.

## Why serialization is impossible without live evidence — VERIFIED

A serializer needs at least one of three surfaces. All three are absent:

1. **ADT resource**: no `RULE` category term exists in the repo's cached ADT discovery
   capture, and no DMC/LTMOM area is exposed. LTMOM is a SAPGUI transaction, not an ADT
   editor. **Fresh live capture (December 2026, read-only discovery GET on a configured
   development system): zero occurrences of `DMC`, `LTMOM`, `migration`, `CNV_`, and no
   `RULE` URI/category term in the full service document (302 KB), while the DDIC `drul`
   Dependency Rule area appears as expected.** The absence of an ADT resource for
   DMC/LTMOM objects is therefore verified by fresh capture, matching the PR #530
   boundary classification.
2. **abapGit serializer**: no `LCL_OBJECT_RULE` / DMC handler exists in abapGit, so there
   is no `.rule.xml` file format to be compatible with (confirmed by the upstream issue's
   GitHub research and by absence in public abapGit sources).
3. **ABAP File Format**: no DMC object type is defined in SAP's `abap-file-formats`.

Guessing the endpoint contract or the XML shape would ship a serializer that corrupts user
objects — forbidden. The only acceptable partial for this type is the documentation and
test markers produced here.

## What evidence would change the verdict

- ~~A live ADT discovery GET on a system with LTMOM content, filtered for a DMC area~~
  **Done (December 2026)**: confirmed absence of a DMC/`RULE` ADT resource on a live
  development system (see above).
- Actual serialization semantics still require SAP-side artifacts this
  ADT-only client cannot reach: an LTMOM transport-container export of a real rule, or the
  DMC framework's own serialization classes/table layout (`DMC*` tables), plus an agreed
  Git file format. Until then, `RULC`-style "migration settings" rows and the family map
  below are the only implementable boundary knowledge.

## DMC transport family map — VERIFIED (public TADIR lists)

Covered by `DMC_MIGRATION_OBJECT_TYPES` in `transport-source-manifest.ts`: `RULE`,
`TROB` (definition of a translation object), `VRBL` (variable), `CNTN` (container),
`MC01`/`MC02` (CNV_MC_TPM master entries), `RCAL` (rule calls), `COBJ` (connector object),
`SREL` (sender/recipient relation), `CNPA`, `PROJ` (project container), `SPRJ`
(subproject container).

Verified DMC-family types **not** yet covered there (follow-up bead `adt-c6k9`): `RULC`
(migration settings of a rule), `TROC` (migration settings of a translation object),
`FVAC` (migration settings of a fixed value), `FVAL` (definition and standard variant of a
fixed value), `CNPC` (migration settings of a control parameter).

The `TROB` member of this family has its own evidence table and verdict — the
"transport object entries" dashboard framing is a mislabel; the type is
"DMC: Definition of a Translation Object" and is fail-closed like `RULE`. See
[r3tr-trob-dmc.md](r3tr-trob-dmc.md) (upstream issue #503).

## Test markers

- `packages/adt-plugin-abapgit/tests/handlers/rule-dmc-boundary.test.ts` — pins that no
  abapGit handler exists for `RULE` and that the DRUL handler must not alias it; includes
  skipped blocks marking the unknowns above.
- `packages/adk/tests/transport-source-manifest.test.ts` — pins the fail-closed
  `DMC_MIGRATION_OBJECT_UNSUPPORTED` diagnostic for the covered set.
