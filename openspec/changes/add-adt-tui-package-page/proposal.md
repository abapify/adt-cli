# Proposal — Add ADT TUI Package Page

## Why

ABAP package (DEVC) metadata is already reachable at `/sap/bc/adt/packages/{name}`, and the repository carries a real `$TMP` package fixture shaped by the canonical `packagesV1` schema. The TUI currently renders that payload only through the generic fallback. A narrow typed read-only page can expose package attributes, transport properties, interfaces/use accesses, and subpackage navigation without inventing object listings or write behavior.

## What changes

- Add one typed read-only TUI route for package object payloads backed by the canonical generated `packagesV1` schema.
- Strictly require the canonical v1 `package` root in namespace `http://www.sap.com/adt/packages`, while accepting any correctly bound XML prefix.
- Validate schema-owned `xs:boolean` attribute lexical forms before lenient parser coercion; invalid or conflicting forms decline typed rendering and use the generic fallback.
- Render parsed object metadata separately from editor visibility/editability control flags, and expose usable subpackage references as deduplicated navigation links in the shared bounded adaptive window model.
- Treat `/sap/bc/adt/packages/$tree` as a control endpoint rather than a package object named `$tree`.
- Refresh generated TUI routing and compatibility evidence.

## Scope boundaries

This slice is explicitly v1-only. The checked-in SAP `packagesV2.xsd` uses a different namespace (`http://www.sap.com/adt/pak/packages`) and root shape (`adtPackage`/`adtPackageCommon`), while the typed contract currently parses `packagesV1` even though its Accept/Content-Type evidence mentions v2. Generating or redesigning v2 is therefore out of scope; v2-shaped, `packageTree`, wrong-root, wrong-namespace, malformed, or missing-name payloads fall back generically.

This slice does not implement writes, activation, locking, editing, creation, deletion, transport mutation, destination/auth behavior, live SAP validation, object listings, source links, tree rendering, or support for any additional object type.
