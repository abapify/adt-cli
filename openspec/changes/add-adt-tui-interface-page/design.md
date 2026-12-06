# Design — Typed Read-only Interface Page

## Contract boundary

The TUI consumes the canonical `interfaces` XSD schema through `@abapify/adt-contracts`; it does not duplicate interface XML field mapping. The schema export is public API because UI packages need parse-only access even when they do not use a live client contract.

## Navigation model

Interface main source is object-relative (`source/main`) and uses the same ADT object-resource-root resolution introduced for class hypermedia. Links already present in response hypermedia are deduplicated by resolved target so alternate representations such as `text/plain` and `text/html` do not create duplicate navigation rows.

## Read-only composition

The interface page prioritizes ADT workflow order: main source and object structure first, package/related interfaces next, then remaining hypermedia. Raw body and Eclipse ADT actions remain generic page-level actions.
