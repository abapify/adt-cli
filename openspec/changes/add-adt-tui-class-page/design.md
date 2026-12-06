# Design — Typed Read-only Class Page

## Contract boundary

The TUI consumes the canonical `classes` XSD schema through `@abapify/adt-contracts`; it does not duplicate class XML field mapping. The schema export is public API because UI packages need parse-only access even when they do not use a live client contract.

## Navigation model

ADT uses object-relative links such as `objectstructure` and `includes/definitions` beneath object resources. These are resolved relative to the current object URL treated as a resource root (`/classes/zcl_x/`), not by standard file-style URL resolution that would drop the final object segment. Server-relative links remain unchanged; external or malformed links are not rewritten.

## Read-only composition

The class page prioritizesADT workflow order: source includes and object structure first, package/related objects next, then remaining hypermedia. Raw body and Eclipse ADT actions remain generic page-level actions.
