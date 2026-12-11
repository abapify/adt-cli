# Design — Typed Read-only CDS/RAP Source Pages

## Contract boundary

The TUI uses the canonical contract-owned schemas and response types already exported by `@abapify/adt-contracts`: `ddlSourcesContract.bodySchema`/`DdlSourceResponse`, `dclSourcesContract.bodySchema`/`DclSourceResponse`, `srvdSourcesContract.bodySchema`/`SrvdSourceResponse`, and `behaviordefinitionsContract.bodySchema`/`BehaviorDefinitionResponse`. Each loader extracts only the canonical root payload (`ddlSource` or its schema-supported `source` alias for DDLS, `dclSource`, `srvdSource`, or `blueSource`) and requires a nonblank `name`. No parallel XML model is introduced.

## Page composition

The existing `createSourceObjectPage` factory remains the single composition seam for source-centric typed pages. The four new pages supply labels, icons, colors, footer copy, loaders, and small object-specific metadata rows. Package, object-structure, and hypermedia menu entries continue to come only from shared helpers and actual metadata/links.

## Hypermedia resolution

Some CDS/RAP fixtures represent source links as `./<object>/source/main` even when the current page URL already names `<object>`. The resolver treats this narrow collection-relative form as the same object resource, preventing duplicated slug paths such as `/sources/z_x/z_x/source/main`. Existing object-relative links such as `objectstructure`, `includes/definitions`, and `source/main` remain resolved beneath the current object URL.

## Fallback behavior

Schema parse failures, wrong root payloads, and missing or whitespace-only names are invalid for typed rendering. Loaders throw in those cases; the page factory declines and centralized selection keeps the existing generic fallback.

The shared `ts-xsd` conversion currently coerces some invalid `xs:boolean` lexemes to `false`. These loaders therefore preflight only the source-object root `fixPointArithmetic` and `activeUnicodeCheck` attributes against the XML Schema boolean lexical forms (`true`, `false`, `1`, `0`) before contract parsing. This narrow TUI validation does not change shared schema/parser behavior for other consumers.
