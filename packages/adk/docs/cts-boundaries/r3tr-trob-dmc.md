# R3TR TROB — reverse-engineered semantics and boundary verdict

Status of the research behind the `DMC_MIGRATION_OBJECT_UNSUPPORTED` classification for
`R3TR TROB` rows in `packages/adk/src/transport-source-manifest.ts`. Evidence levels are
labeled explicitly: **VERIFIED** (multiple independent public sources or in-repo captures)
vs **HYPOTHESIS** (unproven). Upstream driver:
https://github.com/abapify/adt-cli/issues/503 (bead `adt-z7ry`). The companion document
for the `RULE` boundary in the same DMC family is
[r3tr-rule-dmc.md](r3tr-rule-dmc.md).

## Verdict

**No serializer can be implemented for `R3TR TROB` from available evidence, and none
should be guessed.** The object type has no ADT resource, no upstream abapGit serializer,
and no ABAP File Format definition; SAP's "Deletable Objects" guide additionally handles
the type as **uninstalled during upgrade as of SPAM/SAINT version 0083**. The correct
handling is the already-shipped
fail-closed classification (`DMC_MIGRATION_OBJECT_UNSUPPORTED`, added in
https://github.com/abapify/adt-cli/pull/530), not an alias, not a reclassification, and
not a serializer.

## What R3TR TROB actually is — VERIFIED

`R3TR TROB` is a translation-object definition of the SAP S/4HANA migration cockpit (DMC
framework, modeled in transaction LTMOM). The standard TADIR text is
**"DMC: Definition of a Translation Object"**.

- Public TADIR object-type list:
  https://sap-tips.fjourneau.net/2025/01/11/sap-technical-object-types/ —
  `R3TR TROB | DMC: Definition of a Translation Object`, with the framework neighbors
  `R3TR TROC | DMC: Migration Settings of a Translation Object` and
  `R3TR TRUL | Transformation Rule`.
- SAP Help "Deletable Objects" user guide (2026-10-05, PUBLIC):
  https://help.sap.com/doc/06701b66ca2c4367a33f40fd762d5294/LATEST/en-US/Deletable_Objects.pdf —
  `R3TR TROB | DMC: Definition of a Translation Object | Deleted | 0083` (the guide's
  `Deleted` handling describes uninstallation: the object type is uninstalled/removed
  during upgrade); translation projects `TRPR` (uninstalled 0087) and `TRPC` (uninstalled 0089) share the same uninstallation handling.

### The upstream issue's "transport object entries" framing is a dashboard mislabel

The upstream issue frames `TROB` as "transport object entries (E071 rows owned by a
task/request) — transport BOOKKEEPING". That describes the **row surface** (true of every
E071 row) but mislabels the **type semantics**. **VERIFIED:** `TROB` is one specific
value of `E071-OBJECT` (data element `TROBJTYPE`, CHAR 4 — E071 is standard public SAP:
TRKORR/AS4POS/PGMID/OBJECT/OBJ_NAME/OBJFUNC/LOCKFLAG), and the type's TADIR text places
it in the DMC/LTMOM family, not in generic CTS bookkeeping. The mislabel pattern matches
`RULE`, where the adoption dashboard framed DMC rules as "validation/check rules"
(see r3tr-rule-dmc.md).

**HYPOTHESIS (disproven as a code hypothesis):** "TROB" visually suggests
"TRansport OBject", which plausibly produced the mislabel. The DDIC data elements
`TROBJTYPE`/`TROBJ_NAME` ("transport object type/name") are generic E071 field types and
are unrelated to the `TROB` object type: all 30 `TROB` string matches in the public
abapGit source tree are `TROBJTYPE`/`TROBJ_NAME` data-element references (verified in
`src/zcx_abapgit_type_not_supported.clas.abap` and
`src/objects/zcl_abapgit_object_saxx_super.clas.abap` on the abapGit main branch), not
`TROB` object-type handlers.

## Why serialization is impossible without live evidence — VERIFIED

A serializer needs at least one of three surfaces. All three are absent:

1. **ADT resource**: no `TROB` category term exists in the repo's cached ADT discovery
   capture (`packages/adt-client/fixtures/sap/bc/adt/core/discovery.xml`); the
   "Translation Hub" workspace contains zero collections. This matches the fresh live
   discovery capture documented for the `RULE` boundary (r3tr-rule-dmc.md): zero
   `DMC`/`LTMOM`/migration/CNV_ areas in the full service document.
2. **abapGit serializer**: `zcl_abapgit_object_trob` does not exist (0 code-search hits
   on the abapGit main branch), so there is no `.trob.xml` file format to be compatible
   with. This repo would define the first such serializer — with nothing to be
   compatible with and no import target.
3. **ABAP File Format**: no `TROB` type is defined in SAP's `abap-file-formats`
   repository (0 code-search hits).

Guessing the endpoint contract or the XML shape would ship a serializer that corrupts
user objects — forbidden. SAP's own uninstallation handling (the type is uninstalled
during upgrade as of SPAM/SAINT 0083) makes a first-ever serializer actively harmful.

## What the transport pipeline already does with TROB rows — VERIFIED (in-repo)

- **E071-equivalent surface**: the ADT CTS XML carries `abap_object` entries with
  `pgmid`/`type`/`name`/`wbtype`/`uri`/`obj_info`/`obj_desc`/`obj_func` attributes
  (`packages/adt-schemas/src/schemas/generated/schemas/sap/transportmanagment.ts`),
  wrapped by `AdkTransportObjectRef`
  (`packages/adk/src/objects/cts/transport-import.ts`) with OBJFUNC semantics
  (`'D'` deletion, `'K'` key entry, `''` regular modification).
- **Fail-closed classification**: `buildTransportSourceManifest` resolves TROB rows
  through `resolveDmcMigrationReference` (`DMC_MIGRATION_OBJECT_TYPES` in
  `packages/adk/src/transport-source-manifest.ts`) **before** the generic
  `OBJECT_TYPE_UNSUPPORTED` fallback, so TROB rows carry the dedicated DMC diagnostic,
  never the generic one.
- **Bookkeeping persistence**: every CTS row — TROB included — is kept in
  `inventory` and `inventoryResolutions` (audit channel) and persisted in the flow
  transport descriptor as a **normalized projection** of the CTS rows, not a verbatim
  copy: `inventoryEntry` trims and uppercases the identity fields (`pgmid`/`type`/
  `name`/`objFunc`/`wbtype`) before writing `transportObjectInventoryEntrySchema`:
  `pgmid`/`type`/`name`/`wbtype`/`uri`/`objFunc`/`sourceTransport` in
  `packages/adt-flow/src/schemas.ts`. The upstream issue's proposed disposition —
  "emit the transport object list as flow transport-descriptor metadata rather than an
  object handler" — is therefore already the shipped behavior: the transport bookkeeping
  is persisted, and the DMC diagnostic keeps the unmaterialized rows visible and
  actionable.
- **Adjacent type**: `R3TR TOBJ` (Definition Maintenance and Transport Object,
  OBJH/OBJS family) is also fail-closed in the manifest
  (`TOBJ_MAINTENANCE_OBJECT_UNSUPPORTED`) even though a TOBJ abapGit handler exists in
  this repo; `TROB` is a different object family and must never alias the TOBJ handler.

## Dispositions considered and rejected

- **abapGit object handler** (`LCL_OBJECT_TROB`-style): dead code. The ADK model layer
  requires an ADT contract to load from and save to (`add-object-type` recipe steps 1-2);
  no such endpoint exists, so a handler would fabricate a file format no client consumes
  and no system can materialize.
- **Reclassification to `non-source`** (the TABU/CDAT/ADIR/SUSK pattern from
  `classify-non-source-cts-coverage`): rejected. TROB is a DMC framework definition with
  content, not table data or object-directory bookkeeping; the established design keeps
  unsupported repository object types visible as typed source-relevant omissions, and the
  upstream issue's counting caveat requires per-row diagnostic confirmation from adoption
  artifacts before any behavioral change.
- **"Emit the object list as transport-descriptor metadata"** (issue's final proposal):
  already shipped — see the persistence bullet above; nothing new to build.

## What evidence would change the verdict

- A DMC/LTMOM serialization surface SAP-side (an LTMOM transport-container export of a
  real translation object, or the DMC framework's own serialization classes/table
  layout), plus an agreed Git file format.
- Adoption-artifact evidence that TROB rows carry no per-row omission diagnostic, which
  could justify revisiting the `non-source` classification with an explicit spec change.
- SAP reversing the uninstallation handling (TROB is handled as uninstalled as of
  SPAM/SAINT 0083).

## Test markers

- `packages/adt-plugin-abapgit/tests/handlers/trob-dmc-boundary.test.ts` — pins that no
  abapGit handler exists for `TROB` and that the adjacent `TOBJ` handler must not alias
  it; includes skipped blocks marking the unknowns above.
- `packages/adk/tests/transport-source-manifest.test.ts` — pins the fail-closed
  `DMC_MIGRATION_OBJECT_UNSUPPORTED` diagnostic for the covered set, `TROB` included.
