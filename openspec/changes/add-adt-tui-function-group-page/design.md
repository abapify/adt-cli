# Design — Typed Read-only Function Group Page

The TUI consumes the canonical `groups` XSD schema through `@abapify/adt-contracts`; it does not duplicate function-group XML mapping. The shared source-object factory owns common metadata/menu composition. The function-group page contributes only schema loading and presentation identity.

Missing or whitespace-only object names are invalid metadata and cause the typed page to decline, after which the centralized selector renders the generic object page.
