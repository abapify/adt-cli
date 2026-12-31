# R3TR VRBL — reverse-engineered semantics and boundary verdict

Status of the research behind the `DMC_MIGRATION_OBJECT_UNSUPPORTED` classification for
`R3TR VRBL` rows in `packages/adk/src/transport-source-manifest.ts`. Evidence levels are
labeled explicitly: **VERIFIED** (multiple independent public sources or in-repo
live-system captures) vs **HYPOTHESIS** (unproven). Upstream driver:
https://github.com/abapify/adt-cli/issues/506 (bead `adt-7o98`).

## Verdict

**No serializer can be implemented for `R3TR VRBL` from available evidence, and the
upstream issue's premise is disproven on both of its claims.** The issue identifies
VRBL as "report variant (VARID/VART rows owned by a report)" and proposes "an AVAR-style
handler: serialize VARID (+ VART texts) keyed by report+variant name", citing abapGit's
`zcl_abapgit_object_avar` as the reference. Both halves are wrong:

1. `R3TR VRBL` is a SAP S/4HANA migration cockpit (DMC) **variable definition** — the
   same LTMOM object family as `RULE` and `TROB`, not a report variant.
2. abapGit's `zcl_abapgit_object_avar` serializes **AAB activation variants**
   (assertion/breakpoint activation), not report variants; abapGit serializes report
   variants only as **PROG sub-objects** and has no standalone report-variant handler.

The correct handling stays the already-shipped fail-closed classification
(`DMC_MIGRATION_OBJECT_UNSUPPORTED`, added in
https://github.com/abapify/adt-cli/pull/530), not an alias and not a serializer.

## What R3TR VRBL actually is — VERIFIED

`R3TR VRBL` is a variable definition of the DMC migration-cockpit framework (modeled in
transaction LTMOM alongside rules and translation objects). SAP's own object-type short
text is "DMC: Definition of a Variable". Two independent public sources:

- SAP's own object-type catalog shipped in the open-source
  [SAP/project-kernseife](https://github.com/SAP/project-kernseife) repository
  (`btp/db/data/kernseife.db-ObjectTypes.csv`, 1756 object types): row
  `VRBL,DMC: Definition of a Variable,exotic`.
- A public TADIR object-type compilation:
  https://sap-tips.fjourneau.net/2025/01/11/sap-technical-object-types/ — same short
  text for `VRBL`.

The DMC-family framing was established for `RULE`/`TROB` in
[r3tr-rule-dmc.md](r3tr-rule-dmc.md) and [r3tr-trob-dmc.md](r3tr-trob-dmc.md); `VRBL`
is a member of the same `DMC_MIGRATION_OBJECT_TYPES` set in
`transport-source-manifest.ts`. The family-wide live-capture evidence applies
unmodified (r3tr-rule-dmc.md, December 2026): a fresh read-only ADT discovery GET on a
configured development system found zero occurrences of `DMC`, `LTMOM`, `migration`, or
`CNV_` in the full service document, while DDIC areas appear as expected. LTMOM is a
SAPGUI transaction, not an ADT editor.

## The issue's report-variant premise — VERIFIED (disproven)

### abapGit's AVAR is an AAB activation variant, not a report variant

Upstream
[zcl_abapgit_object_avar](https://github.com/abapGit/abapGit/blob/main/src/objects/zcl_abapgit_object_avar.clas.abap)
serializes `cl_aab_variant` — the AAB framework for activation variants of assertions
and breakpoints (`aab_var_name`, `aab_var_descript`, `aab_var_obj_act` with
NAME/OBJECT/ACTMODE; the XML carries a `DESCRIPTION` field plus an `IDS` table). SAP's
kernseife catalog labels `AVAR` "Activation Variants for Assertions and Breakpoints",
and the public TADIR compilation agrees ("Variantes d'activation assertions et points
d'arrêt"). Nothing in the class touches VARID or VART. **VERIFIED** from the public
source plus the two catalogs.

The in-repo AVAR handler (`packages/adt-plugin-abapgit/src/lib/handlers/objects/avar.ts`,
"Activation Variant") targets the same AAB family and stays registered for it. It is
exactly the alias risk the issue creates: routing VRBL rows through the AVAR handler
would materialize DMC variables as AAB activation variants. Pinned by
`vrbl-dmc-boundary.test.ts`.

Pre-existing drift, fixed since this audit (bead `adt-eczu` + review round 3,
2026-12-31): the in-repo AVAR schema used to map `IDS.item` fields as `OBJ_NAME`/
`OBJ_TYPE`/`ACTIVE`, while upstream serializes the `IDS` table of `aab_var_obj_act`
rows as `<AAB_VAR_OBJ_ACT>` elements — the upstream renderer
(`zcl_abapgit_xml_output`) serializes with plain `CALL TRANSFORMATION id`, which names
internal-table rows after the DDIC line type — carrying `NAME` (PROGNAME),
`OBJECT` (TROBJTYPE), and `ACTMODE` (AAB_ID_MODE, INT1). The in-repo AVAR XML was
neither field- nor shape-compatible with upstream abapGit AVAR files (**VERIFIED** from
the upstream renderer and serializer sources plus the public DDIC structure). The
handler had no external consumers, so the mapping was aligned with upstream (handler
`avar.ts`, schema `xsd/types/avar.xsd`; ACTMODE passed through verbatim as its INT1
text form). This is an **intentional FILE-FORMAT BREAK**: the former `<item>` rows
(OBJ_NAME/OBJ_TYPE/ACTIVE) shipped in upstream #205 and were released through 0.4.225,
and files written by those released versions are intentionally NOT read after this
change (upstream-incompatible field names; their activation IDs are not imported) —
the import reads only the upstream `<AAB_VAR_OBJ_ACT>` rows. The cross-compatible
format is pinned by
`packages/adt-plugin-abapgit/tests/handlers/avar-cross-compat.test.ts`.

### Report variants ride inside PROG in abapGit — VERIFIED

Report variants (VARID variant directory keyed by REPORT + VARIANT, VART texts, value
sets) are not a standalone abapGit object type. Upstream serializes them as part of the
owning program:

- `zcl_abapgit_objects_program`
  ([source](https://github.com/abapGit/abapGit/blob/main/src/objects/zcl_abapgit_objects_program.clas.abap))
  defines a `ty_vari` record from VARID fields (variant, flag1, flag2, transport,
  environmnt, protected, secu, xflag1, xflag2) plus `variscreens`, `objects` (VANZ),
  `values` (`rsparamsl_255`), `long_values` (values longer than 255 characters, only
  available via the `RS_*VARIANT*_255` function modules) and `texts` (`varit`:
  langu, vtext).
- `serialize_program` writes them as the `VARIS` element of the `.prog.xml`
  (`li_xml->add( iv_name = 'VARIS' ... )`); deserialization reads `VARIS` back and
  replays through in-SAP function modules (`RS_CREATE_VARIANT_255`,
  `RS_CHANGE_CREATED_VARIANT_255`).
- The fetch surface is in-SAP only (RS__VARIANT_ function modules over VARID/VART) —
  the same class of boundary as WAPA's `cl_o2_api_*` (r3tr-wapa-limu-wapp.md), not ADT.
- No `zcl_abapgit_object_vrbl` / `zcl_abapgit_object_varx` / `zcl_abapgit_object_vard`
  exists in abapGit's `src/objects/` (probed: all HTTP 404); a GitHub code search for
  `VARID` in abapGit/abapGit hits only the PROG helper above and an eCATT download
  script; SAP's kernseife catalog contains no report-variant transport type at all
  (the sap-tips compilation lists `VARX` "program application variant", also without
  any abapGit handler). **VERIFIED** for "no standalone handler exists"; the exact
  TADIR identity of classic transport-time variant rows is **HYPOTHESIS** (not needed
  for this verdict — no surface exists either way).

Consequence for this repo: a future report-variant capability belongs in the PROG
handler (as upstream folds it), never in a new VRBL/AVAR type — and it would need an
SAP-side data feed that does not exist today. The repo's PROG handler has no variant
support, and the cached ADT discovery capture
(`packages/adt-client/fixtures/sap/bc/adt/core/discovery.xml`) exposes no
report-variant resource: the only "variant" collections are ATC check variants
(`/sap/bc/adt/atc/checkvariants`), ATC variants (`/sap/bc/adt/atc/variants`),
`/sap/bc/adt/feeds/variants`, and a DDLX annotation-chain parameter.

## Why VRBL serialization is impossible without live evidence — VERIFIED

The three-surface test, same as RULE/TROB/WAPA. All three are absent:

1. **ADT resource**: no DMC/LTMOM area exists in discovery (family-wide fresh live
   capture documented in r3tr-rule-dmc.md).
2. **abapGit serializer**: no `VRBL` handler exists upstream, so there is no
   `.vrbl.xml` file format to be compatible with (404 probes above).
3. **ABAP File Format**: no DMC object type is defined in SAP's
   `abap-file-formats` repository (verified for the family in r3tr-rule-dmc.md).

Guessing the endpoint contract or the XML shape would ship a serializer that corrupts
user objects — forbidden. DMC variable semantics require DMC framework artifacts
(`DMC*` tables / an LTMOM transport-container export) this ADT-only client cannot
reach. The only acceptable partial for this type is the documentation and test markers
produced here.

## What evidence would change the verdict

- An ADT discovery capture (or public ADT documentation) showing a DMC variable
  workbench resource able to serve `VRBL` definitions.
- Upstream abapGit gaining a VRBL serializer (a concrete `.vrbl.xml` format to match).
- For the report-variant mislabel specifically: nothing about VRBL changes. Report
  variants would be a PROG-handler feature (folding `VARIS` into the program document
  like upstream), gated on an SAP-side variant data feed that ADT does not offer.
- Until then: keep the fail-closed diagnostic; the boundary tests below pin it.

## DMC transport family map — VERIFIED (public TADIR lists)

`VRBL` is covered by `DMC_MIGRATION_OBJECT_TYPES` in `transport-source-manifest.ts`
together with `RULE`, `TROB`, `CNTN`, `MC01`/`MC02`, `RCAL`, `COBJ`, `SREL`, `CNPA`,
`PROJ`, `SPRJ` — see the family map in [r3tr-rule-dmc.md](r3tr-rule-dmc.md). The
`RULE` and `TROB` members have their own evidence tables and verdicts
([r3tr-rule-dmc.md](r3tr-rule-dmc.md), [r3tr-trob-dmc.md](r3tr-trob-dmc.md)).

## Test markers

- `packages/adt-plugin-abapgit/tests/handlers/vrbl-dmc-boundary.test.ts` — pins that
  no abapGit handler exists for `VRBL` and that the AVAR (AAB activation variant)
  handler must not alias it; includes todo blocks marking the unknowns above.
- `packages/adk/tests/transport-source-manifest.test.ts` — pins the fail-closed
  `DMC_MIGRATION_OBJECT_UNSUPPORTED` diagnostic for the covered set (existing, the
  `Z_MIG_VAR` case).
