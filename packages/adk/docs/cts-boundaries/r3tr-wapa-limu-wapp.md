# R3TR WAPA / LIMU WAPP — reverse-engineered semantics and boundary verdict

Status of the research behind the `BSP_OBJECT_UNSUPPORTED` (R3TR WAPA) and
`WAPP_BSP_SUBOBJECT_UNSUPPORTED` (LIMU WAPP) classifications in
`packages/adk/src/transport-source-manifest.ts`. Evidence levels are labeled
explicitly: **VERIFIED** (multiple independent public sources or in-repo
live-system captures) vs **HYPOTHESIS** (unproven). Upstream driver:
https://github.com/abapify/adt-cli/issues/504 (bead `adt-algj`).

## Verdict

**No serializer can be wired for LIMU WAPP or R3TR WAPA from in-repo evidence
today, and the issue's proposed "runtime alias + reuse a WAPA handler" would
ship dead code.** Unlike the RULE/TROB boundaries, the abapGit format reference
exists and its semantics are documented here — but the data-fetch surface does
not: SAP ADT exposes no BSP application/page workbench resource, and the only
in-repo WAPA surface is a data-orphaned generic OBJSL wildcard handler. The
correct handling is the already-shipped fail-closed classification (shipped in
https://github.com/abapify/adt-cli/pull/530), not an alias and not a handler.

## What WAPA/WAPP actually is — VERIFIED (upstream abapGit source)

`zcl_abapgit_object_wapa` (`src/objects/zcl_abapgit_object_wapa.clas.abap` in
the public https://github.com/abapGit/abapGit repository) serializes:

- **R3TR WAPA** — a BSP application — to ONE `.wapa.xml` file with three XML
  values blocks:
  - `ATTRIBUTES` — `o2applattr` application attributes
  - `NAVGRAPH` — `o2applgrap_table` navigation graph
  - `PAGES` — an array of page records: `attributes` (`o2pagattr`),
    `event_handlers` (`o2pagevh_tabletype`), `parameters` (`o2pagpar_tabletype`),
    and `types` (`rswsourcet`)
- Page content is NOT inside the XML: `read_page` stores each page's content as
  a raw side file via `mo_files->add_raw` (extra = page name minus extension,
  ext = the page extension with `/` escaped to `_-`); deserialization reads it
  back with `mo_files->read_raw`.
- **LIMU WAPP** — a BSP page or UI5 repository file part — is ONE page inside
  the application, keyed by (applname, pagekey). abapGit never serializes a
  WAPP as a standalone file: pages fold INTO the WAPA document and raw files.
  Activation registers item type `WAPP` with the concatenated key built by
  `cl_wb_object_type=>get_concatenated_key_from_id(applname, pagekey, 'WG ')`,
  and SOTR texts are read with `pgmid = 'LIMU', object = 'WAPP'`.

This matches the CTS row shape the repo observes: a LIMU/WAPP row names the
owning application as the first 30 characters of the transport object name
followed by the page/part name (in-repo fixture evidence in
`packages/adk/tests/transport-source-manifest.test.ts`: name
`Z_UI5_APP` padded to 30 characters followed by `MANIFEST.JSON`).

The fetch surface is in-SAP only: `cl_o2_api_application` /
`cl_o2_api_pages` (O2* SAPGUI-layer APIs over O2* DDIC tables) — not ADT.

## Why the proposed alias + handler cannot serialize today — VERIFIED

The issue proposes "register a runtime alias so LIMU/WAPP folds into the owning
R3TR/WAPA group and reuse a WAPA handler". Applying the three-surface test
used for RULE/TROB:

1. **abapGit serializer**: EXISTS (above) — the file format is known, unlike
   RULE/TROB.
2. **ADT resource**: ABSENT. The repo's cached live discovery capture
   (`packages/adt-client/fixtures/sap/bc/adt/core/discovery.xml`) contains no
   BSP application workbench collection — only the UI5 deploy filestore
   collections (`/sap/bc/adt/filestore/ui5-bsp/{objects,ui5-rt-version,
deploy-storage}`), which address the deployed UI5 repository, not the O2
   WAPA object model. The transport source-history path needs an ADT source
   feed for the owner application, which is exactly what the pinned
   `BSP_OBJECT_UNSUPPORTED` / `WAPP_BSP_SUBOBJECT_UNSUPPORTED` boundaries state
   (`packages/adk/src/transport-source-manifest.ts`).
3. **ABAP File Format**: no BSP/WAPA type is defined in SAP's public
   `abap-file-formats` repository (verified against the full tree listing), and
   this repo's gCTS/AFF plugin has no WAPA handler.

Folding LIMU/WAPP into R3TR/WAPA would therefore only change WHICH fail-closed
diagnostic fires: the owner application itself hits `BSP_OBJECT_UNSUPPORTED`,
so a fold produces no serialization — it re-labels one unsupported row as
another unsupported row.

## The in-repo alias anchor (for a future surface)

There is no runtime alias registry. The real LIMU→owner fold lives in the
shared ADK owner rule (`packages/adk/src/objects/cts/transport-object-owner.ts`,
e.g. `resolveClassComponentOwnerName` folding LIMU METH/CPUB/CPRI/CPRO/CINC/
CLSD rows into R3TR CLAS) and is consumed by the transport-source manifest
resolvers and the inventory-owner folding. The abapGit handler registry
(`getHandler`) folds only R3TR subtypes to main types (`TABL/DS` → `TABL`); it
has no LIMU concept and must not gain a WAPP→WAPA alias (pinned by
`packages/adt-plugin-abapgit/tests/handlers/wapa-boundary.test.ts`).

If a real data surface ever appears, the WAPP fold belongs in the ADK owner
rule as a `resolveWappOwnerName`-style resolver (owner = first 30 characters of
the padded concatenated key), not in the plugin registry.

## The existing WAPA handler is data-orphaned — VERIFIED

`packages/adt-plugin-abapgit/src/lib/handlers/objects/objsl.ts` registers
`wapaHandler = createGenericObjslHandler('WAPA', wapa)` — a wildcard payload
handler that spreads a `{ name, tables }` record onto the XML (modeled on
upstream `zcl_abapgit_objects_generic`, which reads OBJSL runtime metadata
INSIDE SAP). Nothing in the repo constructs that payload: there is no ADK WAPA
model, no adt-contracts endpoint, and no caller. Upstream
`zcl_abapgit_object_wapa` is not a generic OBJSL serializer anyway — it maps
typed O2* structures — so "reuse the WAPA handler" would not produce
abapGit-compatible WAPA files even with data in hand.

## What evidence would change the verdict

- An ADT discovery capture (or public ADT documentation) showing a BSP
  application/page workbench resource (collection + content type) that can
  serve WAPA attributes and page parts. A UI5-filestore-only surface is NOT
  sufficient: it addresses deployed UI5 repository files, not the O2 page model
  (pagekey, event handlers, parameters, types) that abapGit serializes.
- A decision to support the in-SAP abapGit runtime as an execution surface
  (out of scope for this ADT-only client).
- Until then: keep the fail-closed diagnostics; the boundary tests below pin
  them.

## Test markers

- `packages/adt-plugin-abapgit/tests/handlers/wapa-boundary.test.ts` — pins
  that the registered WAPA handler is the data-orphaned generic wildcard (no
  O2* page model, no source surface), that no LIMU WAPP alias exists in the
  plugin registry, and marks the unimplementable serialization unknowns.
- `packages/adk/tests/transport-source-manifest.test.ts` — pins the fail-closed
  `BSP_OBJECT_UNSUPPORTED` / `WAPP_BSP_SUBOBJECT_UNSUPPORTED` diagnostics
  (existing).
