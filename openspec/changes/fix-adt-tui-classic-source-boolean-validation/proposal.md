# Proposal — Classic Typed TUI Source Boolean Validation

## Why

PR #549 added lexical validation of xs:boolean metadata for the typed CDS/RAP source pages because the shared ts-xsd parser coerces any non-`true`/`1` lexeme to `false`, so invalid SAP payloads would otherwise display coerced booleans as metadata truth. The classic typed read-only pages (CLAS, INTF, PROG, PROG/I, FUGR) predate that boundary and parse the same boolean metadata through the same contracts without validation.

## What changes

- Apply the existing `assertValidSourceBooleanAttributes` seam to the classic typed source-page loaders for classes, interfaces, programs, includes, and function groups.
- Extend the validated attribute set minimally to the additional xs:boolean root attributes declared in the classic canonical schemas (`startUsingVariant`, `lockedByEditor`, `modeled`, `final`, `abstract`, `sharedMemoryEnabled`, `constructorGenerated`, `hasTests`), which are susceptible to the same coercion.
- Add fixture-backed regression tests covering invalid lexical fallback and valid `true/false/1/0` acceptance.

## Scope boundaries

Read-only validation only. No writes, no new object families, no change to shared ts-xsd coercion behavior, and no live SAP validation claims. Malformed metadata, missing names, and hypermedia behavior are unchanged.
