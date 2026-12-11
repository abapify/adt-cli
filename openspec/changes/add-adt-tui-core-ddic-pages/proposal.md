# Proposal — Typed Read-only Core DDIC Pages

## Why

Core dictionary objects currently fall back to generic TUI rendering even though canonical read contracts and checked-in XML fixtures exist for DOMA, DTEL, TABL/DT tables, and TABL/DS structures. Typed read-only pages can expose truthful metadata and navigation without expanding into writes or unrelated dictionary families.

## What changes

- Add typed read-only routes for `/sap/bc/adt/ddic/domains/:slug`, `/sap/bc/adt/ddic/dataelements/:slug`, `/sap/bc/adt/ddic/tables/:slug`, and `/sap/bc/adt/ddic/structures/:slug`.
- Parse responses through the canonical schemas exported by `@abapify/adt-contracts`; require a nonblank object name for typed rendering.
- Use metadata-only page composition for DOMA and DTEL and the existing source-object composition for contract-backed TABL/DT and TABL/DS source navigation.
- Render only fields present in the parsed schema result. Domain/data-element detail sections appear only when the canonical schema actually parses them.
- Preserve package and hypermedia navigation through shared helpers, deduplicate links, and decline malformed payloads to the existing generic fallback.
- Regenerate the filesystem route manifest and compatibility evidence.

## Scope boundaries

This slice is read-only and limited to DOMA, DTEL, TABL/DT, and TABL/DS. VIEW is out of scope because there is no typed contract yet. It does not implement editing, activation, locking, create/delete, live SAP validation, DDLX/DTEB, table types, search helps, or other object families. The checked-in domain fixture's direct detail element shape is not parsed as schema-backed domain detail, so no fixture-derived domain detail rows may be claimed from it.
