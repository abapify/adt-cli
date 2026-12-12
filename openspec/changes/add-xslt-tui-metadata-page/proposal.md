# Proposal — Add XSLT TUI Metadata Page

## Why

XSLT/Simple Transformation objects are recognized only through the generic TUI fallback, and the repository currently carries an incorrect `/sap/bc/adt/transformations/xslt` collection path in the CLI/TUI recognition maps. The checked-in discovery document and public open-source ADT client evidence both use `/sap/bc/adt/xslt/transformations` with `application/vnd.sap.adt.transformations+xml`, so a narrow typed read-only page can be added on explicit evidence rather than guessed endpoint behavior.

## What changes

- Correct the XSLT collection path to `/sap/bc/adt/xslt/transformations` in the existing read-only CLI/TUI URI recognition surfaces.
- Add canonical generated schema support for SAP `transformation.xsd` and a narrow read-only transformation metadata contract for `GET /sap/bc/adt/xslt/transformations/{name}`.
- Add one typed read-only TUI route for canonical `trans:transformation` payloads, including `transformationType` and strictly validated root `isGenerated` boolean lexemes.
- Render parsed object metadata plus declared source/hypermedia links only; absent source declarations remain absent rather than becoming invented `source/main` links.
- Regenerate generated schema exports, TUI routing, contract schema exports, and compatibility evidence through their generators.

## Scope boundaries

This slice does not implement writes, activation, locking, editing, creation, deletion, destination/auth behavior, live SAP validation, object-structure invention, or support for SHLP/VIEW/TRAN/ENHO/ENHS or any additional object type. The new TUI fixture is synthetic/schema-shaped evidence only, not a live SAP capture. Public open-source captures are used only as endpoint/media-type/shape evidence, not as validation performed by this repository.
