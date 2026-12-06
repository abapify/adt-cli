# Proposal — Typed Read-only Object Structure Outline

## Why

ADT object metadata links to `objectstructure`, but the TUI currently renders those responses through the generic XML fallback. Real object-structure documents are recursive outlines with hundreds of member links; a flat hypermedia menu is noisy and does not expose the ABAP outline workflow users expect.

## What changes

- Detect schema-less `objectStructureElement` XML responses independently of object type and render a typed read-only outline.
- Recursively flatten object members with indentation, type/visibility/level metadata, and source-line evidence.
- Resolve object-structure source links using document-relative semantics and strip source-position fragments before navigation.
- Scroll long menus in a fixed window so large outlines remain navigable in a terminal.
- Keep malformed/non-outline responses on the existing typed/generic fallback path.

## Scope boundaries

This slice is read-only. It does not implement source-position jumping, outline expansion/collapse state, editing, activation, or object-type-specific semantic grouping beyond the type metadata already present in ADT responses.
