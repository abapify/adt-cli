# LIMU DOCU — reverse-engineered semantics and boundary verdict

Status of the research behind the `DOCU_SUBOBJECT_UNSUPPORTED` classification
in `packages/adk/src/transport-source-manifest.ts`. Evidence levels are
labeled explicitly: **VERIFIED** (multiple independent public sources or
in-repo captures) vs **HYPOTHESIS** (unproven). Upstream driver:
https://github.com/abapify/adt-cli/issues/512 (bead `adt-zefm`). The
fail-closed classification itself was introduced earlier by the merged
OpenSpec change `openspec/changes/document-docu-transport-subobject-boundary`.

## Verdict

**No serializer can be wired for LIMU DOCU subobject documentation rows from
in-repo evidence today, and issue #512's proposed "extend the docu
serialization to subobject rows (master language + translations), mirroring
abapGit's docv handling" would ship dead code.** File formats exist for
adjacent documentation object types (R3TR DOCT / R3TR DOCV — standalone
objects, not the LIMU DOCU keys) and their semantics are documented here — but
the data-fetch surface does not: SAP ADT exposes no owner-independent
documentation resource, and upstream
abapGit reads and writes this content exclusively through in-SAP function
modules and GUI transactions (SE61, SD11). The correct handling is the already
shipped fail-closed classification; nothing about issue #512 changes it.

## What LIMU DOCU actually is — VERIFIED (in-repo evidence)

A `LIMU DOCU` CTS row is a **documentation key owned by another repository
object**, not an independent repository object:

- SAP-generated downport code handles a documentation name as a
  two-character documentation id (`i_docname(2)`) plus the owned object key
  (`i_docname+2`) — recorded in
  `openspec/changes/document-docu-transport-subobject-boundary/proposal.md`.
- In-repo fixture evidence (`packages/adk/tests/transport-source-manifest.test.ts`):
  a `LIMU DOCU` row named `REZPROGRAM` with wbtype `PROG/P` is documentation
  id `RE` (report) owned by program `ZPROGRAM`.
- The content itself lives in the DOKU framework (DOKIL/DOKHL/DOKT plus
  SAPscript THEAD/TLINE) and is maintained through SE61 (general
  documentation) and the SD11 data modeler (data-modeler docu parts such as
  UENC/UEND/UENE/URL1/URL2/URLC/USPD).

Issue #512 labels the observed rows "object documentation (UENOS/UENO
subobjects)". Whether the affected docu ids are exactly UENO/UENOS has **not**
been confirmed from the adoption artifacts (the issue's own counting caveat
says the per-row diagnostic distribution must be confirmed before
implementation starts). It does not change the verdict: every documentation
id shares the same DOKU content model and the same missing ADT surface, so
the boundary is keyed on the composite `DOCU` row, not on a specific docu id.

## The abapGit reference semantics — VERIFIED (upstream source)

All three upstream reference handlers read and write DOKU content through
in-SAP surfaces only. Sources:
`src/objects/zcl_abapgit_object_{doct,docv,ueno}.clas.abap` in
https://github.com/abapGit/abapGit.

Both `doct` and `docv` serialize standalone R3TR objects (`R3TR DOCT`,
`R3TR DOCV`) — independent documentation objects with their own TADIR entries.
Neither handles `LIMU DOCU` rows: abapGit has no `DOCU` object type at all, so
a documentation key owned by another repository object is covered only through
the owning object's own serializer (if at all), never through a standalone
DOCU document.

- **`zcl_abapgit_object_doct`** (R3TR DOCT, general text): fixed docu id
  `TX`; delegates to the `zif_abapgit_longtexts` factory, which serializes a
  `LONGTEXTS` structure (per-language DOKIL + THEAD + TLINE items) into one
  `.doct.xml`. Data source: in-SAP DOKU tables via the longtexts helper.
  Jump target: SE61 batch input (SAPMSDCU).
- **`zcl_abapgit_object_docv`** (R3TR DOCV, individual documentation): parses
  the TADIR name as docu id (2 chars) + docu object (`obj_name(2)` /
  `obj_name+2`, with a namespace special case for `DT`), reads the DOKIL
  version and calls FM `DOCU_READ`; writes through FM `DOCU_UPDATE`, deletes
  through FM `DOCU_DEL`; one `.docv.xml` with a `DOC` node (title, THEAD
  head, TLINE lines). The serialized doc covers the object's main language;
  translations arrive as additional language variants through the same DOKU
  tables.
- **`zcl_abapgit_object_ueno`** (R3TR UENO, data-modeler entity type — NOT
  classic object documentation): serializes the entity via
  `zcl_abapgit_objects_generic` (OBJH/OBJSL runtime metadata plus dynamic
  SELECTs over the DM* tables) and adds the docu parts UENC/UEND/UENE,
  URL1/URL2/URLC and USPD, read with FM `LXE_OBJ_DOKU_GET_XSTRING`
  (translation object type `IM`) and deleted with FM `SDU_DOCU_DELETE`. Jump
  target: SD11 batch input (SAPMUD00).

None of these handlers touches ADT. The "mirror abapGit's docv handling"
proposal therefore describes a _format_ that is known, fed by surfaces this
repository does not have.

## Three-surface test — VERIFIED

1. **abapGit serializer**: EXISTS (above) — the file formats are known
   (LONGTEXTS / DOC / generic DM* tables plus DOCU_* docu blocks).
2. **ADT resource**: ABSENT. The repo's cached live discovery capture
   (`packages/adt-client/fixtures/sap/bc/adt/core/discovery.xml`) exposes
   owner- or statement-specific documentation routes plus one content-less
   value-help collection:
   - CDS-family statement docu: `/sap/bc/adt/docu/{dcl,ddla,ddl,ddlx,drul,
dtdc,dteb,srvd}/langu`
   - behavior-definition docu: `/sap/bc/adt/bo/behaviordefinitions/docu/langu`
   - data-element docu supplements/status:
     `/sap/bc/adt/ddic/dataelements/docu/{supplements,status}`
   - message-class longtext: `/sap/bc/adt/messageclass/{mc}/messages/{no}/longtext`
   - knowledge-transfer documents: `/sap/bc/adt/documentation/ktd/documents`
   - ABAP keyword documentation: `/sap/bc/adt/docu/abap/langu`
   - a value-help collection for documentation program object types
     (`/sap/bc/adt/aps/com/sod1/docuprogramobjtype/values`), serving value
     lists only — no documentation content

   One listed route does serve DOKU content for a classic repository object
   family: the message-class longtext route returns DOKU longtext for
   message-class messages. What none of them provides is a route serving
   UENO/UENOS subobject documentation rows for arbitrary objects — the LIMU
   DOCU data issue #512 asks about. Every route is keyed to its own owner
   family (message classes, data elements, CDS-family statements, behavior
   definitions, KTD documents, ABAP keywords), and there is no
   owner-independent DOCU/UENO collection (the merged
   `document-docu-transport-subobject-boundary` OpenSpec change verified the
   same for the official ADT plug-ins). No `longtextdoc` or docu contract
   exists anywhere in this repository's packages.

3. **ABAP File Format**: EXISTS — but as a **companion**, not a fetch
   surface. `SAP/abap-file-formats` ships a root-level loose schema
   `docu-v1.json` (`AffDocuV1 = { formatVersion, lines }`, vendored as
   `packages/adt-plugin-gcts/src/schemas/generated/docu-v1.ts`) and real
   repositories carry documentation as `.docu.json` companion files next to
   the parent object's metadata (e.g. `z_x.doma.docu.json`). The companion
   file format and its file I/O exist and work (see the Git-file docu surface
   below); what nothing provides is the content — no ADT surface produces
   the DOKU payload, so a companion only round-trips documentation a Git
   tree already carries.

Folding a LIMU DOCU row into its owning object would not help either: the
owner's ADT surface does not serve its DOKU documentation (PROG/CLAS/FUGR/
TABL documentation is not exposed by ADT at all), there is no evidenced
general inverse mapping from the composite key to every owner type, and a
fold would only re-label one unsupported row as another unsupported row —
the exact WAPA precedent (`r3tr-wapa-limu-wapp.md`).

## The Git-file docu surface that already exists — VERIFIED

The repository has real Git-file docu machinery, which is why the "the docu
path exists and supports some docu" premise of issue #512 is true for file
format and file I/O — and false for the SAP-side data source:

**File format and file I/O — EXISTS, pinned by tests:**

- The gCTS/AFF plugin vendors the `docu-v1` schema (`AffDocuV1`) and the
  wave2 generic handlers emit `{name}.{type}.docu.json` companions from
  `data.docu` (`genericGetExtraFiles` in
  `packages/adt-plugin-gcts/src/lib/aff/generic.ts`, wired in
  `packages/adt-plugin-gcts/src/lib/handlers/objects/wave2-generic.ts`);
  `genericSetSources` plus the AFF deserializer parse a `.docu.json`
  companion back into `data.docu`. This is pinned by
  `packages/adt-plugin-gcts/tests/aff/source-companions.test.ts` (emit,
  absence, upstream schema validation, `setSources` round-trip, and the
  `z.nrob.docu.json` deserialize → serialize preservation test).
- The abapGit plugin registers docu-family mapping handlers:
  `doct.ts` (DOCT, id `TX`, LONGTEXTS structure), `docv.ts` (DOCV, `DOC`
  node), and `dsys.ts` (DSYS, id `HY`, LONGTEXTS). A fourth registration —
  the generic OBJSL wildcard `uenoHandler` in `objsl.ts` — existed when this
  audit ran but was removed by bead `adt-t0gn` (see the follow-up note
  below). No ADK object model exists for any of these types
  (`packages/adk/src` has no Doct/Dsys/Docv/Ueno classes); they are
  `createHandler(Type, ...)` mapping-only registrations.

**Data source — ABSENT, the actual boundary:**

- Nothing on the SAP side can produce the content those files would carry:
  no contract in this repository fetches DOKU content — the message-class
  longtext route included (see the three-surface test) — no ADK model
  hydrates `data.docu` from a SAP read, and the transport-source manifest
  fails a LIMU DOCU row closed before any object is built — the companion
  writer is never fed SAP-side docu data. A `.docu.json` file round-trips
  only documentation a Git tree already carries (Git → object → Git); the
  SAP → Git direction has no source.

So today a LIMU DOCU row has exactly one path: the fail-closed
`DOCU_SUBOBJECT_UNSUPPORTED` diagnostic, with no metadata load and no
source-history retrieval (pinned by
`packages/adk/tests/transport-source-manifest.test.ts`, both the LIMU and
the R3TR DOCU cases).

## Reported in the DOCU slice, removed since

`packages/adt-plugin-abapgit/src/lib/handlers/objects/objsl.ts` registered
`uenoHandler = createGenericObjslHandler('UENO', ueno)` — a
registered-but-unfed wildcard handler. Upstream UENO is not a generic OBJSL
object but a dedicated typed class (DM* tables plus DOCU_* docu blocks), so
the registration both lacked a data source and mis-modeled the upstream
serializer. The WAPA precedent removed such a data-orphaned registration in
the same slice that pinned its boundary; doing so here was judged outside
that slice's brief (pin the DOCU boundary, change nothing else), so it was
reported for a follow-up instead of removed silently.

**The follow-up has since been executed (bead `adt-t0gn`, 2026-12-31):** the
data-orphaned `uenoHandler` registration was removed from `objsl.ts` —
nothing depended on it (no callers, no tests, no ADK model) and it
mis-modeled the upstream serializer. The boundary is now pinned by
`packages/adt-plugin-abapgit/tests/handlers/ueno-boundary.test.ts` (no
handler under the `UENO` key, no import/export surface, no main-type
fallback).

## What evidence would change the verdict

- An ADT discovery capture (or public ADT documentation) showing an
  owner-independent documentation resource that can serve DOKU content for
  classic repository objects by docu id + object key + language — with a
  content type and a write path for master language and translations.
- Per-row adoption artifacts confirming which docu ids the observed LIMU
  DOCU rows actually carry (issue #512's own caveat).
- Until then: keep the fail-closed diagnostic; the boundary tests below pin
  it.

## Test markers

- `packages/adt-plugin-abapgit/tests/handlers/docu-boundary.test.ts` — pins
  that NO handler is registered under the composite `DOCU` key (strict,
  non-optional assertions that fail loudly on any registration), that the
  registry exposes no import/export surface for it, and that the
  subtype-fallback lookup cannot resurrect a registration for the
  UENO/UENOS docu-class subtypes. The removed data-orphaned `UENO` wildcard
  registration is pinned separately (its absence, by
  `ueno-boundary.test.ts` — see the follow-up note above).
- `packages/adk/tests/transport-source-manifest.test.ts` — pins the
  fail-closed `DOCU_SUBOBJECT_UNSUPPORTED` diagnostics (existing).
