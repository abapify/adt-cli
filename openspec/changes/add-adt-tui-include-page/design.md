# Design — Typed Read-only Include Page

The TUI consumes the canonical `includes` XSD schema through `@abapify/adt-contracts`; it does not duplicate include XML mapping. The shared source-object factory owns common metadata/menu composition. The include page contributes only schema loading, labels/icons, the `contextRef` related link, and context metadata rows.

Missing or whitespace-only object names are invalid metadata and cause the typed page to decline, after which the centralized selector renders the generic object page.
