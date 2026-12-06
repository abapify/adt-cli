# Design — Typed Read-only Message Class Page

The TUI consumes the canonical `messageClass` XSD schema through `@abapify/adt-contracts`; it does not duplicate XML mapping. Unlike source-centric objects, message classes only expose package and hypermedia navigation unless the response itself contains additional links. Missing or whitespace-only object names are invalid metadata and cause the typed page to decline to the generic fallback.
