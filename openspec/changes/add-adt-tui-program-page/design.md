# Design — Typed Read-only Program Page

## Contract boundary

The TUI consumes the canonical `programs` XSD schema through `@abapify/adt-contracts`; it does not duplicate program XML field mapping. The schema export is public API because UI packages need parse-only access even when they do not use a live client contract.

## Shared source-object composition

Interfaces and programs share the same read-only source-object shell: main source first, object structure and package next, optional related links, then remaining hypermedia. The page factory owns that shell and common metadata rows; object-specific pages provide only schema loading, labels/icons, related links, and additional metadata rows. This avoids copy-paste divergence as more source-centric object families are added.

## Read-only behavior

Program main source uses the object-relative `source/main` fallback semantics established for interfaces. Missing or whitespace-only object names are invalid metadata and cause the typed page to decline, after which the centralized selector renders the generic object page.
