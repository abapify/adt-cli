## ADDED Requirements

### Requirement: Program text-pool ownership is evidence-based

The manifest SHALL resolve a non-deleted `LIMU/REPT` row to a `PROG/PX` text-pool object only when explicit same-name evidence is present: a `PROG/PX` wbtype and/or a `/sap/bc/adt/textelements/programs/<same-name>` URI. When both signals are present they MUST agree; a conflict is a typed ownership diagnostic and fails closed. It SHALL NOT parse composite names, strip suffixes, or infer ownership from a bare name.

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

The manifest SHALL discover only `symbols`, `selections`, and `headings` `rept:subobject` entries and select versions independently per part. Missing versions or unproven boundaries remain typed gaps. Active-head substitution SHALL NOT be used for `PROG/PX`.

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

### Requirement: Text-pool source and versions links resolve exactly

Duplicate source links SHALL be deduplicated only after resolving and canonicalizing their targets. Distinct resolved source targets are conflicting evidence and SHALL fail closed. Source links SHALL resolve exactly to `source/<part>` and versions links exactly to its `versions` child; unsafe paths or conflicting versions evidence fail closed.

#### Scenario: Equivalent source-link spellings collapse

- **GIVEN** one text-pool part exposes vendor-media and HTML source links whose resolved canonical targets are identical
- **WHEN** the manifest is built
- **THEN** the duplicates collapse to one source component
- **THEN** that component is not reported as conflicting

#### Scenario: Distinct resolved source targets fail closed

- **GIVEN** one text-pool part exposes source links that resolve to distinct canonical targets
- **WHEN** the manifest is built
- **THEN** that part is unsupported with the typed `SOURCE_COMPONENT_CONFLICT` diagnostic
- **THEN** neither candidate source is selected by link order

#### Scenario: Conflicting versions relations fail closed

- **GIVEN** one text-pool part exposes two distinct versions-relation targets
- **WHEN** the manifest is built
- **THEN** that part is unsupported with a typed diagnostic
- **THEN** neither candidate feed is selected by link order

#### Scenario: Links outside the part resource fail closed

- **GIVEN** a text-pool source or versions link resolves outside the owning part's exact resource path
- **WHEN** the manifest is built
- **THEN** that part is unsupported with a URI safety diagnostic
- **THEN** the unrelated ADT resource is not read as text-pool history or payload
