# Proposal — Add ENHO/XHH TUI Metadata Page

## Why

Enhancement implementation objects of subtype `ENHO/XHH` are published by ADT discovery at `/sap/bc/adt/enhancements/enhoxhh` and already have a typed `enh:enhancementImplementation` envelope contract. The TUI currently has no typed route for that canonical collection, while its generic endpoint matrix points at an unevidenced `/enhancements/enhobjects` collection. A narrow metadata-only page can render the schema-owned envelope without inventing BAdI implementation internals or write behavior.

## What changes

- Add one typed read-only TUI route for `/sap/bc/adt/enhancements/enhoxhh/{name}` backed by the existing `badi` schema through the enhancement contract evidence.
- Require the canonical `enhancementImplementation` root namespace/local name, a nonblank object name, and exact `ENHO/XHH` type evidence; unsupported payloads decline typed rendering and use the existing generic fallback.
- Render only parsed envelope metadata, package navigation, and hypermedia links declared in the response. Do not fabricate BAdI implementation rows, object internals, source links, or write actions.
- Correct the TUI endpoint recognition row narrowly to the discovery-evidenced `enhoxhh` collection with an explicit XHH subtype boundary; leave the stale `enhobjects` collection unrecognized as canonical.
- Refresh generated TUI routing and compatibility evidence through their generators.

## Scope boundaries

This slice does not implement writes, activation, locking, editing, creation, deletion, destination/auth behavior, live SAP validation, or support for `ENHO/XHB`, `ENHS`, `SHLP`, `VIEW`, `TRAN`, or any other object type. The XHH fixture is explicitly synthetic/schema-shaped because the available live BTP probing returned HTTP 403; it is not live SAP evidence.
