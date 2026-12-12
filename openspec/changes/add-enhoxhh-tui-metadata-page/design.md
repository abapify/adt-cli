# Design — Add ENHO/XHH TUI Metadata Page

## Evidence boundary

Repository evidence distinguishes two enhancement implementation payload shapes. `ENHO/XHH` is represented by the existing custom `badi` schema as an `enh:enhancementImplementation` envelope in namespace `http://www.sap.com/adt/abapsource/enhancements`, backed by the explicitly synthetic fixture `packages/adt-fixtures/src/fixtures/enhancements/enhoxhh/single.xml`. ADT discovery evidence in `packages/adt-client/fixtures/sap/bc/adt/core/discovery.xml` publishes collection `/sap/bc/adt/enhancements/enhoxhh` with Atom category scheme `http://www.sap.com/wbobj/enhancements` and term `enhoxhh`.

`ENHO/XHB` uses the different `enho:objectData` fixture shape and remains out of scope. The only in-repository uses of `/sap/bc/adt/enhancements/enhobjects` are generic path mappings with no discovery, schema, fixture, or contract evidence. This slice therefore treats `enhobjects` as stale TUI endpoint-matrix data rather than a distinct proven generic surface. The recognition row is narrowed to canonical `enhoxhh` and keyed as explicit subtype `ENHO/XHH`; it is not evidence for all `ENHO` subtypes.

## Loader and fallback model

The loader parses response XML with the existing enhancement contract's `bodySchema` and validates the namespace-preserving root before parsing. Typed rendering requires root local name `enhancementImplementation`, the SAP enhancement namespace, a nonblank schema `name`, and exact schema `type` value `ENHO/XHH`. Wrong roots, wrong namespaces, missing names, wrong subtype values, malformed XML, trailing document content, and XHB `enho:objectData` payloads throw inside the typed loader so centralized page selection falls back generically. The route wrapper additionally declines the discovery-published `/validation` control endpoint, including encoded terminal segments, because it is not an object named `validation`.

The schema-owned XHH envelope does not consume `xs:boolean` values. No XHH boolean coercion validator is added, and boolean-bearing XHB-only shapes are explicitly not validated or typed by this slice.

## Rendering model

The page uses the shared metadata-only page factory and bounded adaptive detail-window behavior. Core identity metadata remains in the common metadata rows. The detail section may state additional parsed envelope scalar metadata such as the master system; it must not invent BAdI implementation details because the XHH envelope schema does not carry them. The schema-shaped XHH projection has no repeated collection rows in this slice, so there is no object-specific collection key factory; shared rows retain stable non-index keys through the metadata factory.

Package navigation uses the parsed `packageRef`. Source and other navigation are exposed only when declared as response hypermedia links by the generic response parser; the page does not infer `source/main` from the endpoint pattern. No write, activation, lock, edit, create, or delete action is rendered.

## Generated surfaces

The filesystem route is added under `src/pages/sap/bc/adt/enhancements/enhoxhh/[slug].tsx`, and `_routes.ts` is regenerated only by `scripts/generate-routes.ts`. The endpoint matrix uses object type key `ENHO/XHH` so generated compatibility evidence can represent the narrow subtype instead of implying typed support for every ENHO subtype. Compatibility artifacts are regenerated only through `docs-gen`.
