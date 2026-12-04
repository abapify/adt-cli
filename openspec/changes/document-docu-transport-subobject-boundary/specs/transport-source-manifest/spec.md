## ADDED Requirements

### Requirement: LIMU DOCU rows fail closed as documentation subobjects

`LIMU/DOCU` SHALL be treated as a documentation subobject row, not an
independent repository object or non-source row. It SHALL produce an inexact
unsupported entry and unresolved inventory diagnostic
`DOCU_SUBOBJECT_UNSUPPORTED` without owner-name parsing, metadata loading, or
source-history retrieval.

#### Scenario: LIMU DOCU remains source-relevant but unsupported

- **GIVEN** a transport contains a `LIMU/DOCU` row whose name is composite
- **WHEN** the transport source manifest is built
- **THEN** inventory retains the row
- **THEN** `inventoryResolutions` contains the row with outcome `unresolved` and diagnostic `DOCU_SUBOBJECT_UNSUPPORTED`
- **THEN** the manifest contains one `unsupported`, inexact entry with the same diagnostic
- **THEN** no repository owner is synthesized and no metadata load or source-history retrieval is attempted

### Requirement: R3TR DOCU does not inherit LIMU semantics

`R3TR/DOCU` SHALL NOT receive the LIMU subobject diagnostic because no direct
R3TR evidence is validated; it SHALL remain on the ordinary unsupported-object
path.

#### Scenario: R3TR DOCU is not given LIMU semantics

- **GIVEN** a transport contains an unevidenced direct `R3TR/DOCU` row
- **WHEN** the transport source manifest is built
- **THEN** it does not use the `DOCU_SUBOBJECT_UNSUPPORTED` subobject diagnostic
- **THEN** it follows the ordinary unsupported-object path
