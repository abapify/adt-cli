# Proposal — Add SRVB TUI Metadata Page

## Why

SAP RAP Service Binding (SRVB) objects are already reachable at `/sap/bc/adt/businessservices/bindings/{name}`, but the TUI can render them only through the generic fallback. SRVB is metadata-only, so a narrow typed read-only page can expose the canonical service binding, protocol, publication flags, and service content without inventing source or write behavior.

## What changes

- Add one typed read-only TUI route for SRVB object payloads backed by the canonical `bindingsContract` schema.
- Validate the schema-owned root `xs:boolean` lexical forms before lenient parser coercion; malformed payloads decline typed rendering and use the existing generic fallback.
- Render only parsed metadata fields, including service/content collections inside the existing bounded adaptive detail window.
- Move the existing generic metadata-only page factory out of the DDIC-private path without changing DOMA/DTEL behavior, so SRVB does not import across an unrelated object family.
- Refresh generated TUI routing and compatibility evidence.

## Scope boundaries

This slice does not implement publish/unpublish, writes, activation, locking, editing, creation, deletion, destination/auth behavior, live SAP validation, object-structure invention, or support for any additional object type. The checked-in SRVB fixture is synthetic/schema-shaped evidence only, not a live SAP capture.
