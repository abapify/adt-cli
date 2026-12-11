# Design — Typed Read-only Core DDIC Pages

## Contract boundary

The TUI loaders use `domainsContract.bodySchema`, `dataelementsContract.bodySchema`, `tablesContract.bodySchema`, and `structuresContract.bodySchema` from `@abapify/adt-contracts`. DOMA extracts the canonical `domain` root, DTEL extracts the custom `wbobj` wrapper root, and TABL/DT plus TABL/DS extract the custom `blueSource` root. Every loader requires a nonblank `name` and returns only the parsed object. No parallel XML model is introduced.

## Page composition

DOMA and DTEL are metadata-only objects in this slice. Their pages follow the existing message-class composition pattern: core identity metadata rows, optional schema-parsed detail rows/sections, package navigation, declared hypermedia navigation, and no invented source or object-structure links. Detail rows and fixed-value rows share one adaptive bounded content window because Ink broadcasts paging input to every input hook. The window content is keyed by object URL so paging state resets when navigation moves between domains or data elements.

TABL/DT and TABL/DS reuse `createSourceObjectPage` because their contracts expose `source/main`. Their loaders preflight source boolean lexical forms through the existing `assertValidSourceBooleanAttributes` seam before contract parsing. The checked-in table fixture is explicitly a schema-shaped sanitized mock, not live capture evidence.

## Truthful detail rendering

The page configuration may render domain type/output/value information, fixed values, and data-element field metadata only from properties present in the parsed schema result. The current checked-in domain fixture puts direct attribute-shaped detail elements under the domain root while the SAP XSD models details under a `content` element with child elements, and the current data-element fixture omits inner `dataElement` content. Those unparsed fixture details are therefore absent rather than reconstructed.

## Fallback behavior

Schema parse failures, wrong root payloads, missing or whitespace-only names, invalid TABL source boolean lexemes, invalid lexemes in the narrow canonical DOMA/DTEL boolean element paths, and repetitions of those maxOccurs=1 boolean paths are invalid for typed rendering. Loaders throw in those cases; the page declines and centralized selection keeps the generic object fallback. The element validator is scoped to explicit schema-owned paths rather than scanning for broad boolean-looking names, ignores processing instructions when selecting the document element, and rejects repeated scalar boolean elements before lenient parser coercion.

## Evidence regeneration

`scripts/generate-routes.ts` remains the only owner of `_routes.ts`. The existing docs generator regenerates compatibility artifacts after the endpoint projection includes the structure endpoint distinction; generated compatibility output is not hand-edited.
