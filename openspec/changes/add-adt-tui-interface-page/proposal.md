# Proposal — Typed Read-only Interface Page

## Why

The generalized object fallback can render interface metadata, but it does not expose the interface-specific source entry point, package navigation, object structure, language metadata, and read-only hypermedia workflow expected from an ADT-like object page.

## What changes

- Add a typed read-only page for `/sap/bc/adt/oo/interfaces/:slug` using the existing contract-backed interface schema.
- Render interface attributes, package, syntax language, and lifecycle metadata.
- Expose read-only navigation to main source, object structure, package, and remaining hypermedia links while deduplicating equivalent targets.
- Export the existing interface schema through the contracts public API instead of duplicating schema parsing in the TUI.
- Share small OO-page menu/metadata helpers with the typed class page instead of duplicating page plumbing.

## Scope boundaries

This slice is read-only. It does not implement interface editing, activation, locking, object-structure tree expansion, or typed pages for other object families. Unknown/malformed interface responses fail closed by falling back rather than guessing.
