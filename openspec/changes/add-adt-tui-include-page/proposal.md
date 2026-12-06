# Proposal — Typed Read-only Include Page

## Why

Program includes are core source-centric ABAP objects and already have canonical contracts plus real fixture evidence. They should use the same typed read-only source/object-structure/package workflow as programs instead of falling back to generic XML.

## What changes

- Add a typed read-only page for `/sap/bc/adt/programs/includes/:slug` backed by the canonical `includesSchema` exported through contracts.
- Render include metadata and expose read-only navigation to main source, object structure, package, owning context object, and remaining hypermedia links.
- Reuse the shared source-object page factory introduced for interfaces and programs.

## Scope boundaries

This slice is read-only. It does not implement include editing, activation, locking, version browsing, text elements, or context mutation. Malformed include metadata declines to the generic fallback.
