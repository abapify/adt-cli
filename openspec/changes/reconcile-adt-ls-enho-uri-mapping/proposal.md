# Proposal — Reconcile `adt ls` ENHO URI Mapping

## Why

`adt ls` maps broad `enho` files to `/sap/bc/adt/enhancements/enhobjects`, but that collection is unevidenced in the repository discovery material. ADT evidence distinguishes enhancement-implementation subtype collections, in particular `/sap/bc/adt/enhancements/enhoxhh` (`ENHO/XHH`, hook/source-code plug-in evidence) and `/sap/bc/adt/enhancements/enhoxhb` (`ENHO/XHB`, BAdI implementation evidence). abapGit and AFF both carry local metadata that can identify those two technologies; treating all ENHO files as one unevidenced collection is therefore incorrect.

## What changes

- Scan abapGit `<name>.enho.xml` metadata and derive a subtype collection only from exact `TOOL` evidence: `HOOK_IMPL` -> `enhoxhh`, `BADI_IMPL` -> `enhoxhb`.
- Scan AFF `<name>.enho.json` metadata and derive a subtype collection only from schema-versioned evidence: v2 `sourceCodePlugin` -> `enhoxhh`, v2 `badiImplementation` and coherent BAdI-only v1 metadata -> `enhoxhb`. Both the current v1 `generalInformation.enhancementSpot` shape and the legacy root `enhancementSpot`/`referencedObjects` shape are accepted when complete and non-contradictory. AFF detection uses the required `formatVersion`/`header` metadata shape because upstream AFF data does not rely on a `$schema` URI.
- Omit ENHO files with missing, malformed, unsupported, or contradictory local subtype evidence and emit deterministic diagnostics to stderr. Do not emit the stale `enhobjects` URI and do not guess.
- Keep object output deterministic, preserve stdout as the machine-readable payload stream, use one shared format-specific namespace decoding plus percent-encoding seam for scanned rows, correct the inconsistent non-ENHO AFF namespace URI output, and preserve existing non-ENHO collection mappings/XSLT behavior.
- Add focused regression tests for evidenced, unsupported, malformed, namespaced, abapGit, AFF, XSLT, and non-ENHO behavior.

## Scope boundaries

This slice is local read-only scanning for `adt ls`. It does not implement writes, activation, locking, destination/auth behavior, TUI behavior, live SAP validation, or live SAP claims. It does not change the existing enhoxhh contract semantics, does not add an enhoxhb contract, and does not add object types merely for coverage. Other abapGit ENHO tools (`CLASS`, `CLASENH`, interface, function-group, Web Dynpro variants, and future values) remain unsupported unless upstream evidence later proves a subtype-specific collection mapping. The command already owns local scanning despite the package's newer command→service architecture direction; extracting that pre-existing scan seam into `adt-services` is a separate structural refactor tracked as `adt-le6w`, not part of this behavior correction.
