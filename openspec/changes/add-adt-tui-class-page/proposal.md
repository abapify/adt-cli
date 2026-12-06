# Proposal — Typed Read-only Class Page

## Why

The generalized object fallback can render class metadata, but it does not expose the class-specific structure that ADT users expect: visibility/finality attributes, package and related-object navigation, object structure, and class include sources. It also leaves ADT-relative hypermedia links such as `includes/definitions` unresolved, so important source navigation is broken.

## What changes

- Add a typed read-only page for `/sap/bc/adt/oo/classes/:slug` using the existing contract-backed class schema.
- Render class attributes, package, related objects, syntax language, and lifecycle metadata.
- Expose read-only navigation to class includes, object structure, package, transports, text elements, and remaining hypermedia links.
- Resolve ADT object-relative hypermedia hrefs against the current object URL and reuse that behavior in the generic fallback.
- Export the existing class schema through the contracts public API instead of duplicating schema parsing in the TUI.

## Scope boundaries

This slice is read-only. It does not implement class editing, activation, locking, object-structure tree expansion, or typed pages for other object families. Unknown/malformed class responses fall back or fail closed rather than guessing.
