# Design — Add XSLT TUI Metadata Page

## Endpoint and media-type evidence

The in-repository ADT discovery fixture advertises collection `/sap/bc/adt/xslt/transformations` and accept media type `application/vnd.sap.adt.transformations+xml`; generated endpoint documentation reflects the same collection. Public open-source ADT client implementation, probe metadata, and test evidence independently use the same collection and metadata media type for object GETs. On that evidence the incorrect `/sap/bc/adt/transformations/xslt` recognition rows are corrected. No broader endpoint surface is inferred.

The contract is intentionally narrow: one metadata GET operation at `/sap/bc/adt/xslt/transformations/{name}` with `Accept: application/vnd.sap.adt.transformations+xml`. It is not a CRUD contract and exposes no write, lock, unlock, activation, create, or delete operation.

The CLI `ls` correction uses abapGit's real XSLT file shape: metadata `<name>.xslt.xml` is the object marker, while `<name>.xslt.source.xml` is the transformation source sidecar and must not produce a duplicate row. This is narrower than teaching the scanner every XML metadata layout.

## Canonical schema integration

SAP's checked-in `transformation.xsd` declares root `trans:transformation` as `trans:Transformation`, extending `abapsource:AbapSourceMainObject` with optional `transformationType` and `isGenerated` attributes. The schema is added as a target of the existing `ts-xsd` generation configuration; all generated schema/type/export files are produced by the normal generator rather than edited by hand.

Current ts-xsd type generation represents simpleType-backed `transformationType` as `unknown`; the TUI loader therefore narrows it explicitly to `XSLTProgram | SimpleTransformation` and rejects other values. Fixing that pre-existing generator inference gap is tracked separately rather than hand-editing generated output.

The TUI loader parses through the speci-wrapped generated schema exported by `adt-contracts`, requires the `transformation` root object and a nonblank inherited object name, and declines wrong roots or malformed payloads so central selection uses the generic fallback.

## Boolean validation boundary

`isGenerated` and the inherited root `fixPointArithmetic`/`activeUnicodeCheck` attributes are schema-owned `xs:boolean` attributes. Before ts-xsd leniency can coerce them, lexical validation accepts exactly `true`, `false`, `1`, and `0` after XML Schema whitespace collapsing. Namespace-local duplicates are checked independently; invalid or conflicting values decline typed rendering. This validation remains scoped to the transformation root and does not become a generic scan of every boolean-looking XML attribute.

## Rendering model

The page reuses the shared source-object metadata page pattern, extended so transformation pages can require an explicitly declared `sourceUri` instead of silently defaulting to `source/main`. Parsed metadata rows cover core inherited ADT identity fields plus `Transformation Type` and `Generated`. Declared source, object-structure, package, and hypermedia links are exposed through the existing helpers; no source or write navigation is fabricated when the payload does not declare it.

The page has no unbounded object-specific collection in this slice. Shared metadata rendering and existing adaptive bounded-window behavior remain the governing patterns if schema-owned detail rows are later added. Menu items use stable href/identity-derived non-index keys through existing helpers.

## Fixture evidence boundary

The fixture is synthetic and schema-shaped: it follows the canonical XSD and public capture shape but uses mocked names, users, packages, timestamps, and etag values. It is labeled in its XML header as not a live SAP capture. Tests treat it as parser/rendering evidence only and make no live SAP claim.
