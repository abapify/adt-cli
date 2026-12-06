# Design — Typed Read-only Object Structure Outline

## Detection boundary

Object-structure responses are heterogeneous across object types and currently have no canonical generated schema contract. The TUI therefore detects the runtime XML root `objectStructureElement` and conservatively parses only the documented fields needed for read-only outline rendering: name/type/visibility/level, nested elements, and atom source links. Payloads without a non-empty root object name decline to the generic fallback.

## Link semantics

Unlike object metadata links, object-structure links such as `./source/main#start=17,6` are relative to the object-structure document URL. They use standard document-relative resolution, not the object-resource-root resolution used for class metadata. ADT source positions are fragments, so navigation strips the fragment before fetching source while retaining the line number as display metadata.

## Large-outline navigation

Real object structures can contain more members than fit on one terminal screen. `PageRenderer` renders a fixed menu window centered around the current selection while preserving absolute selection state, so arrow-key navigation works for arbitrarily large outlines without changing the page function contract.
