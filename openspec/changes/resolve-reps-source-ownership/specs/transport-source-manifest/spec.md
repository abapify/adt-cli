## ADDED Requirements

### Requirement: LIMU REPS ownership uses explicit evidence

The transport source manifest SHALL resolve a `LIMU/REPS` leaf only through explicit structural evidence: CTS URI/workbench-type owner identity, standalone include metadata (`contextRef` when present), or an explicit function-group source resource. Function-group embedded include containment alone SHALL NOT cause substitution of group main source. It SHALL NOT infer ownership by stripping or parsing conventional suffixes from the leaf name.

#### Scenario: Main program leaf

- **GIVEN** a `LIMU/REPS` leaf is explicitly typed as a main-program source or its CTS URI identifies a main program resource
- **WHEN** the manifest is built
- **THEN** source discovery uses that main program resource

#### Scenario: Standalone include with context

- **GIVEN** a `LIMU/REPS` leaf identifies a standalone include resource
- **AND** the include metadata contains a `contextRef` to a main program
- **WHEN** the manifest is built
- **THEN** the manifest preserves the main program as repository owner while source discovery uses the include resource

#### Scenario: Function-group embedded include lacks a typed resource

- **GIVEN** a `LIMU/REPS` leaf identifies an include contained in a function group
- **WHEN** no existing typed ADK source-history model can expose that embedded include and its versions link
- **THEN** the manifest entry is unsupported with a typed ownership diagnostic
- **THEN** the function group's main source is not substituted for the embedded include

#### Scenario: Ownership cannot be established

- **GIVEN** a `LIMU/REPS` leaf has no explicit owner evidence
- **WHEN** the manifest is built
- **THEN** the entry is unsupported with a typed ownership diagnostic
- **THEN** no same-named standalone program endpoint is queried
