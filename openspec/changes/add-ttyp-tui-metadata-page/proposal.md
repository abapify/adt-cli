# Proposal — Add TTYP TUI Metadata Page

## Why

DDIC Table Type (TTYP) objects are already recognized at `/sap/bc/adt/ddic/tabletypes/{name}`, but the TUI can render them only through the generic fallback. TTYP metadata is schema-defined and metadata-only in this slice, so a narrow typed read-only page can expose row type, access, and key metadata without inventing source or write behavior.

## What changes

- Add one typed read-only TUI route for TTYP object payloads backed by the canonical `tabletypesContract` schema.
- Validate schema-owned nested `xs:boolean` attribute lexical forms before lenient parser coercion; malformed or unsupported payloads decline typed rendering and use the existing generic fallback.
- Render only parsed table-type object metadata, with unbounded secondary-key/component rows inside the shared bounded adaptive detail window.
- Keep editor `valueHelps` outside object metadata rendering and make that boundary explicit in implementation evidence.
- Refresh generated TUI routing and compatibility evidence.

## Scope boundaries

This slice does not implement writes, activation, locking, editing, creation, deletion, destination/auth behavior, live SAP validation, object-structure invention, or support for any additional object type. The checked-in TTYP fixture is synthetic/schema-shaped evidence only, not a live SAP capture.
