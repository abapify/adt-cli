# Proposal — Typed Read-only CDS/RAP Source Pages

## Why

The TUI already has typed read-only pages for classic ABAP source objects, but modern CDS/RAP source objects still render through the generic fallback despite canonical contracts and checked-in XML fixtures. DDLS, DCLS, SRVD, and BDEF share the same source-centric navigation shape, so they can be covered truthfully without expanding into writes or unrelated object families.

## What changes

- Add typed read-only pages for DDLS (`/sap/bc/adt/ddic/ddl/sources/:slug`), DCLS (`/sap/bc/adt/acm/dcl/sources/:slug`), SRVD (`/sap/bc/adt/ddic/srvd/sources/:slug`), and BDEF (`/sap/bc/adt/bo/behaviordefinitions/:slug`).
- Parse each metadata document through the canonical schema exposed by `@abapify/adt-contracts`; use the shared BDEF `blueSource` envelope shape rather than inventing parallel XML models.
- Reuse the existing source-object page factory and shared package/object-structure/hypermedia helpers.
- Resolve collection-relative `./<object>/...` source hypermedia without duplicating the object slug, while preserving existing object-relative links.
- Regenerate the filesystem route manifest and compatibility evidence, then update user-facing coverage copy.

## Scope boundaries

This slice is read-only and limited to DDLS, DCLS, SRVD, and BDEF metadata/source navigation. It does not implement editing, activation, locking, create/delete, live SAP validation, or typed pages for other object families. Malformed metadata or metadata without a nonblank object name declines to the existing generic fallback.
