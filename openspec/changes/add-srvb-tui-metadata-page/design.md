# Design — Add SRVB TUI Metadata Page

## Typed metadata boundary

The SRVB loader parses response XML with `bindingsContract.bodySchema` and requires the canonical `serviceBinding` root with a nonblank object name. Parse failures, wrong roots, missing names, and invalid root boolean lexemes throw inside the typed page loader so centralized page selection falls back to the generic object page. XML well-formedness failures are rejected at the shared `ts-xsd` parser boundary when `@xmldom/xmldom` reports error-level diagnostics, rather than being duplicated in each object loader.

Before schema parsing, the loader validates only the schema-owned root `xs:boolean` attributes `releaseSupported`, `published`, `repair`, and `bindingCreated`. Accepted lexical forms are exactly `true`, `false`, `1`, and `0`.

## Shared metadata factory placement

`createDdicMetadataPage` is already a generic metadata-only page factory. It moves to a neutral shared page module and is renamed to reflect that broader ownership. DOMA and DTEL imports are updated mechanically; their rows, windows, navigation, and fallback behavior remain unchanged.

Core identity rows stay outside the bounded adaptive detail window. Extra scalar rows and unbounded collection rows are part of the shared detail window, keyed by object URL through the existing factory behavior.

## SRVB rendering model

The page renders only fields present in the parsed canonical schema projection: contract, root flags, service definition reference, binding type/version/category, implementation reference when meaningful, and service/content rows. Empty URI/name reference values are not exposed as navigation links or misleading object rows.

Services and content are unbounded. Their rows use stable identity-derived keys and a deterministic composite fallback for repeated shapes, then participate in the shared adaptive detail window rather than bypassing viewport budgeting.

Package navigation and declared response hypermedia continue through the shared helpers. The page does not fabricate source links, publish/unpublish actions, object-structure links, or write actions.
