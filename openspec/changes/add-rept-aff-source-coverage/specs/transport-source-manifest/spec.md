## ADDED Requirements

### Requirement: Program text-pool ownership is evidence-based

The manifest SHALL resolve a non-deleted `LIMU/REPT` row to a `PROG/PX` text-pool object only when explicit same-name evidence is present: a `PROG/PX` wbtype and/or a `/sap/bc/adt/textelements/programs/<same-name>` URI. It SHALL NOT parse composite names, strip suffixes, or infer ownership from a bare name.

#### Scenario: Same-name PROG/PX evidence resolves

- **GIVEN** a non-deleted `LIMU/REPT` row for a program name
- **AND** the row carries `PROG/PX` wbtype evidence or a same-name program textelements URI
- **WHEN** the manifest is built
- **THEN** the row resolves to the same-named `PROG/PX` text-pool object

#### Scenario: Missing or foreign ownership evidence fails closed

- **GIVEN** a `LIMU/REPT` row with no evidence, mismatched URI evidence, class/function-group evidence, composite-name-only evidence, or deletion semantics
- **WHEN** the manifest is built
- **THEN** the entry is typed unsupported with an ownership diagnostic
- **THEN** no same-named program endpoint is queried as a guess

### Requirement: Text-pool components are exact per part

The manifest SHALL discover only `symbols`, `selections`, and `headings` `rept:subobject` entries, safely resolve their source and versions links, dedupe duplicate source links, and select versions independently per part. A missing versions relation or unproven boundary SHALL remain a typed gap. Sibling-derived boundaries and active-head substitution SHALL NOT be used for `PROG/PX`.

#### Scenario: Versioned part is exact

- **GIVEN** a text-pool part exposes a versions relation
- **AND** its feed proves a contiguous in-scope boundary
- **WHEN** the manifest is built
- **THEN** that part has an exact immutable base/head selection

#### Scenario: Version relation is absent

- **GIVEN** a text-pool part exposes no versions relation
- **WHEN** the manifest is built
- **THEN** that part is unsupported with a typed diagnostic
- **THEN** active head content is not selected
