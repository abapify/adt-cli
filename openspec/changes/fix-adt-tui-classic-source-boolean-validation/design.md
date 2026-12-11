# Design — Classic Typed TUI Source Boolean Validation

The validation seam stays exactly where PR #549 put it: `assertValidSourceBooleanAttributes` in `packages/adt-tui/src/lib/source-boolean-validation.ts` inspects only root-element attributes of the raw XML before schema parsing, using the W3C xs:boolean lexical space (`true`, `false`, `1`, `0`). No ts-xsd behavior changes globally.

The attribute list is extended because the classic root types declare more xs:boolean attributes than the shared abapsource pair: programs add `startUsingVariant`/`lockedByEditor`, includes and function groups add `lockedByEditor`, interfaces add `modeled` (abapoo), and classes add `final`, `abstract`, `sharedMemoryEnabled`, `constructorGenerated`, `hasTests`, and `modeled`. All are parsed with the same `value === 'true' || value === '1'` coercion, so all are equally susceptible. Only root attributes are inspected, so identically named nested-element attributes cannot collide.

Each classic loader calls the assertion before its schema parse, mirroring the CDS/RAP loaders. A thrown validation error propagates through the existing malformed-metadata path: the typed page declines and centralized selection renders the generic object fallback, identical to the missing-name behavior.
