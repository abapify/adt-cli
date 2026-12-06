# Proposal — Typed Read-only Program Page

## Why

Programs are a core ADT repository object family, but the TUI still renders them only through the generic fallback. Program metadata already has a canonical contract schema and real fixture evidence, so the TUI can expose the same ADT-like read-only source/object-structure/package workflow now available for interfaces.

## What changes

- Add a typed read-only page for `/sap/bc/adt/programs/programs/:slug` using the canonical program schema exported through contracts.
- Render program metadata, program type, source flags, lifecycle metadata, logical database, and authorization group when present.
- Expose read-only navigation to main source, object structure, package, and remaining hypermedia links.
- Extract a reusable source-object page factory from the interface page so program/interface and future source-centric objects share menu and metadata plumbing instead of copying it.
- Move the shared typed-object helpers from the OO-specific folder to the ADT page level.

## Scope boundaries

This slice is read-only. It does not implement program editing, activation, locking, execution, variant handling, text elements, or typed pages for includes/function groups. Malformed program metadata declines to the existing generic fallback.
