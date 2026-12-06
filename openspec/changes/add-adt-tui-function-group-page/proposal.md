# Proposal — Typed Read-only Function Group Page

## Why

Function groups are core source-centric ABAP repository objects and already have canonical contracts plus real fixture evidence. They should use the same typed read-only source/object-structure/package workflow as programs instead of falling back to generic XML.

## What changes

- Add a typed read-only page for `/sap/bc/adt/functions/groups/:slug` backed by the canonical `groupsSchema` exported through contracts.
- Render function group metadata and expose read-only navigation to main source, object structure, package, and remaining hypermedia links.
- Reuse the shared source-object page factory.

## Scope boundaries

This slice is read-only. It does not implement function-group editing, activation, locking, function-module creation, include expansion, or typed function-module pages. Malformed metadata declines to the generic fallback.
