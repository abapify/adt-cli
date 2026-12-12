# Design — Add TTYP TUI Metadata Page

## Typed metadata boundary

The TTYP loader parses response XML with `tabletypesContract.bodySchema` and requires the canonical `tableType` root with a nonblank object name. Parse failures, wrong roots, missing names, and invalid nested boolean lexemes throw inside the typed page loader so centralized page selection falls back to the generic object page. XML well-formedness failures remain rejected at the shared parser boundary when error-level diagnostics are reported.

Before schema parsing, the loader validates only schema-owned `xs:boolean` attributes at exact paths: `primaryKey/@isVisible`, `primaryKey/@isEditable`, `primaryKey/components/@isVisible`, `secondaryKeys/@isVisible`, `secondaryKeys/@isEditable`, and each `secondaryKeys/secondaryKey/components/@isVisible`. Accepted lexical forms are exactly `true`, `false`, `1`, and `0` after XML Schema whitespace collapsing. The reusable validator accepts caller-supplied exact element paths plus attribute names; it is not a generic scan for attributes whose names look boolean. Namespace-local duplicate forms are validated independently and conflicting boolean values decline typed rendering rather than depending on attribute order.

## Rendering model

The page uses the neutral shared metadata-only page factory. Core ADT identity rows remain outside the bounded adaptive detail window. Parsed scalar rows cover row-type details, initial row count, access type, primary-key scalar metadata, and the secondary-key allowed state.

Primary-key components and unbounded secondary keys/components render as rows in the shared adaptive detail window. Rows use stable identity-derived keys with deterministic composite occurrence fallbacks so repeated shapes do not duplicate React keys. Empty or missing values are omitted rather than rendered as misleading rows or navigation links.

`valueHelps` are ADT editor input-help metadata. They are not table-type business/object metadata and are omitted from this slice.

Package navigation and declared response hypermedia continue through the shared helpers. The page does not fabricate source links, object-structure links, or write actions.
