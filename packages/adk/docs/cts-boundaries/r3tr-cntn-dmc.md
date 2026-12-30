# R3TR CNTN — reverse-engineered semantics and boundary verdict

Status of the research behind the `DMC_MIGRATION_OBJECT_UNSUPPORTED` classification for
`R3TR CNTN` rows in `packages/adk/src/transport-source-manifest.ts`. Evidence levels are
labeled explicitly: **VERIFIED** (multiple independent public sources or in-repo captures)
vs **HYPOTHESIS** (unproven). Upstream driver:
https://github.com/abapify/adt-cli/issues/511 (bead `adt-d8o0`). The companion documents
for the other DMC-family boundaries in this directory are
[r3tr-rule-dmc.md](r3tr-rule-dmc.md), [r3tr-trob-dmc.md](r3tr-trob-dmc.md), and
[r3tr-vrbl-dmc.md](r3tr-vrbl-dmc.md).

## Verdict

**No serializer can be implemented for `R3TR CNTN` from available evidence, and none
should be guessed.** The object type has no ADT resource, no upstream abapGit serializer,
and no ABAP File Format definition. The correct handling is the already-shipped
fail-closed classification (`DMC_MIGRATION_OBJECT_UNSUPPORTED`, added in
https://github.com/abapify/adt-cli/pull/530) — CNTN is already a member of
`DMC_MIGRATION_OBJECT_TYPES` in `transport-source-manifest.ts` — not an alias and not a
serializer.

## What R3TR CNTN actually is — VERIFIED

`R3TR CNTN` is a sender/recipient container definition of the SAP S/4HANA migration
cockpit (DMC framework, modeled in transaction LTMOM alongside rules, translation
objects, and variables). SAP's own object-type short text is **"DMC: Definition of a
Container (Sender/Recipient)"**. Two independent public sources:

- SAP's own object-type catalog shipped in the open-source
  [SAP/project-kernseife](https://github.com/SAP/project-kernseife) repository
  (`btp/db/data/kernseife.db-ObjectTypes.csv`, 1756 object types): row
  `CNTN,DMC: Definition of a Container (Sender/Recipient),exotic`.
- A public TADIR object-type compilation:
  https://sap-tips.fjourneau.net/2025/01/11/sap-technical-object-types/ —
  `R3TR CNTN | DMC : définition d'un conteneur (émetteur / récepteur)` (same short
  text, French locale).

The DMC-family framing was established for `RULE`/`TROB` in
[r3tr-rule-dmc.md](r3tr-rule-dmc.md) and [r3tr-trob-dmc.md](r3tr-trob-dmc.md) and for
`VRBL` in [r3tr-vrbl-dmc.md](r3tr-vrbl-dmc.md); `CNTN` is a member of the same
`DMC_MIGRATION_OBJECT_TYPES` set in `transport-source-manifest.ts`. The family-wide
live-capture evidence applies unmodified (r3tr-rule-dmc.md, December 2026): a fresh
read-only ADT discovery GET on a configured development system found zero occurrences of
`DMC`, `LTMOM`, `migration`, or `CNV_` in the full service document. LTMOM is a SAPGUI
transaction, not an ADT editor. The in-repo cached discovery capture
(`packages/adt-client/fixtures/sap/bc/adt/core/discovery.xml`) agrees: zero `CNTN`
category terms or URIs; the only case-insensitive "container" matches are HDI namespace
collections ("Namespace in HDI container"), an unrelated object family.

## The upstream issue's "SWF/BOR container" framing is a dashboard mislabel

The upstream issue describes CNTN as "Container object (SWF/BOR container transport)".
**VERIFIED (disproven as a type-semantics claim):**

- SAP's kernseife catalog contains exactly ONE `CNTN` row and it is DMC. The
  workflow/BOR family in the same catalog carries the workflow types under different
  keys — `PDTS` ("Standard Task"), `PDWS` ("Workflow template"), `SWFC`–`SWFX` — and the
  catalog's workflow-container transport type is **`SCNT`** ("Workflow Container PPF
  (Definition + Data)"), a different object-type key. No SWF/BOR container TADIR type
  named `CNTN` exists.
- abapGit has no CNTN handler at all: `src/objects/zcl_abapgit_object_cntn.clas.abap`
  does not exist (HTTP 404) and a code search for `CNTN` across the public abapGit ABAP
  sources returns 0 hits. If CNTN were a workflow-container transport type, abapGit's
  workflow serializers would be the reference — but they serialize no standalone CNTN
  type.

**HYPOTHESIS (labeled, plausible origin of the mislabel):** the SWF/BOR workflow
container is a data-holder structure inside workflow/task definitions, not a standalone
TADIR type — upstream workflow-task serializers embed a raw `CONTAINER` XML element
inside the task/workflow document (the in-repo `PDTS` handler documents exactly this),
and the near-key `SCNT` workflow-container type is visually one character from `CNTN`.
A dashboard labeler matching on the word "container" could attach the ubiquitous
SWF/BOR meaning to the DMC type — the same dashboard-mislabel pattern as `RULE`
("validation/check rules"), `TROB` ("transport object entries"), and `VRBL`
("report variant"). The mislabel matters only for framing: the three-surface verdict is
identical either way, because no surface exists for either reading.

## Why serialization is impossible without live evidence — VERIFIED

The three-surface test, same as RULE/TROB/VRBL/WAPA. All three are absent:

1. **ADT resource**: no DMC/LTMOM area exists in discovery (family-wide fresh live
   capture documented in r3tr-rule-dmc.md; in-repo cached capture has zero `CNTN`
   entries).
2. **abapGit serializer**: no `LCL_OBJECT_CNTN` / `zcl_abapgit_object_cntn` exists
   upstream (HTTP 404; 0 code-search hits), so there is no `.cntn.xml` file format to
   be compatible with. This repo would define the first such serializer — with nothing
   to be compatible with and no import target.
3. **ABAP File Format**: no DMC object type is defined in SAP's `abap-file-formats`
   repository (verified for the family in r3tr-rule-dmc.md).

Guessing the endpoint contract or the XML shape would ship a serializer that corrupts
user objects — forbidden. DMC container semantics require DMC framework artifacts
(`DMC*` tables / an LTMOM transport-container export of a real sender/recipient
container) this ADT-only client cannot reach. The only acceptable partial for this type
is the documentation and test markers produced here.

## What the transport pipeline already does with CNTN rows — VERIFIED (in-repo)

- **Fail-closed classification**: CNTN is a member of `DMC_MIGRATION_OBJECT_TYPES` in
  `packages/adk/src/transport-source-manifest.ts`; `resolveDmcMigrationReference`
  resolves CNTN rows to the dedicated `DMC_MIGRATION_OBJECT_UNSUPPORTED` diagnostic
  **before** the generic `OBJECT_TYPE_UNSUPPORTED` fallback, with a message that names
  "container" among the DMC kinds. CNTN rows are therefore typed as unsupported with a
  recorded cause, never silently dropped by the generic path.
- **Bookkeeping persistence**: every CTS row — CNTN included — stays in `inventory` and
  `inventoryResolutions` (audit channel) and is persisted in the flow transport
  descriptor as a **normalized projection** of the CTS rows; the shared mechanics are
  documented in [r3tr-trob-dmc.md](r3tr-trob-dmc.md).
- **Test coverage**: `packages/adk/tests/transport-source-manifest.test.ts` already
  pins the CNTN case (`Z_MIG_CONTAINER`, "DMC sender/recipient container").

## Dispositions considered and rejected

- **abapGit object handler** (`LCL_OBJECT_CNTN`-style): dead code. The ADK model layer
  requires an ADT contract to load from and save to (`add-object-type` recipe steps
  1-2); no such endpoint exists, so a handler would fabricate a file format no client
  consumes and no system can materialize.
- **Alias into the `PDTS` workflow-task handler** (the issue's SWF/BOR framing made
  concrete): wrong object family. The `PDTS` handler is registered for workflow
  standard tasks whose upstream serializer embeds a raw workflow `CONTAINER` element;
  routing CNTN rows into it would materialize DMC sender/recipient containers as
  workflow standard tasks. Pinned by `cntn-dmc-boundary.test.ts`.
- **Alias into a hypothetical workflow-container type (`SCNT`)**: no handler exists
  for `SCNT` either (in-repo registry), and `SCNT` is the PPF workflow container — a
  different object family from the DMC sender/recipient container regardless.
- **Reclassification to `non-source`** (the TABU/CDAT/ADIR/SUSK pattern from
  `classify-non-source-cts-coverage`): rejected. CNTN is a DMC framework definition
  with content, not table data or object-directory bookkeeping; the established design
  keeps unsupported repository object types visible as typed source-relevant omissions,
  and the upstream issue's counting caveat requires per-row diagnostic confirmation
  from adoption artifacts before any behavioral change.

## What evidence would change the verdict

- An ADT discovery capture (or public ADT documentation) showing a DMC container
  workbench resource able to serve `CNTN` sender/recipient definitions.
- Upstream abapGit gaining a CNTN serializer (a concrete `.cntn.xml` format to match).
- SAP-side artifacts this ADT-only client cannot reach today: an LTMOM
  transport-container export of a real sender/recipient container, or the DMC
  framework's own serialization classes/table layout (`DMC*` tables), plus an agreed
  Git file format.
- Until then: keep the fail-closed diagnostic; the boundary tests below pin it.

## DMC transport family map — VERIFIED (public TADIR lists)

`CNTN` is covered by `DMC_MIGRATION_OBJECT_TYPES` in `transport-source-manifest.ts`
together with `RULE`, `TROB`, `VRBL`, `MC01`/`MC02`, `RCAL`, `COBJ`, `SREL`, `CNPA`,
`PROJ`, `SPRJ` — see the family map in [r3tr-rule-dmc.md](r3tr-rule-dmc.md). The
`RULE`, `TROB`, and `VRBL` members have their own evidence tables and verdicts
([r3tr-rule-dmc.md](r3tr-rule-dmc.md), [r3tr-trob-dmc.md](r3tr-trob-dmc.md),
[r3tr-vrbl-dmc.md](r3tr-vrbl-dmc.md)).

## Test markers

- `packages/adt-plugin-abapgit/tests/handlers/cntn-dmc-boundary.test.ts` — pins that
  no abapGit handler exists for `CNTN` (or the near-key `SCNT`), that the `PDTS`
  workflow-task handler must not alias it, and that the registry exposes no main-type
  fallback; includes todo blocks marking the unknowns above.
- `packages/adk/tests/transport-source-manifest.test.ts` — pins the fail-closed
  `DMC_MIGRATION_OBJECT_UNSUPPORTED` diagnostic for the covered set (existing, the
  `Z_MIG_CONTAINER` case).
