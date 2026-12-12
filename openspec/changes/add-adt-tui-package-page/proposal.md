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

This slice is explicitly limited to the evidenced `packagesV1` wire shape. The checked-in SAP `packagesV2.xsd` uses a different namespace (`http://www.sap.com/adt/pak/packages`) and root shape (`adtPackage`/`adtPackageCommon`), but that filename alone is not endpoint evidence: independent package traffic using the v2 media type still uses the canonical `pak:package`/`packagesV1` wire model. Generating or redesigning that unverified alternate model is therefore out of scope; `packagesV2`-model-shaped, `packageTree`, wrong-root, wrong-namespace, malformed, or missing-name payloads fall back generically.

This slice does not implement writes, activation, locking, editing, creation, deletion, transport mutation, destination/auth behavior, live SAP validation, object listings, source links, tree rendering, or support for any additional object type.
