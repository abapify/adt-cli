## ADDED Requirements

### Requirement: AFF text-pool files are byte-faithful immutable payloads

In abapGit AFF output mode, exact selected `PROG/PX` text-pool parts SHALL be materialized byte-faithfully as `<name>.prog.texts.<lang>.properties`, `<name>.prog.selections.<lang>.properties`, and `<name>.prog.headings.<lang>.properties`. The language SHALL be the single language exposed by the selected object metadata, lowercased for the AFF filename. The implementation SHALL NOT fan out translations, newline-normalize, parse, or copy payload text into `.adt` descriptors.

#### Scenario: Exact symbols payload materializes

- **GIVEN** an exact immutable `symbols` selection and metadata exposing master language `EN`
- **WHEN** head checkout materializes in AFF mode
- **THEN** the repository contains `<name>.prog.texts.en.properties`
- **THEN** its content equals the immutable payload byte-for-byte
- **THEN** the `.adt` descriptor records provenance, hash, role, and ownership only

#### Scenario: Unproven text-pool row is a typed gap

- **GIVEN** a text-pool row lacks an exact proven boundary
- **WHEN** partial checkout runs in AFF mode
- **THEN** the row is reported as a typed gap
- **THEN** no active-head or guessed text-pool file is written

### Requirement: Legacy text-pool serialization fails closed

Legacy abapGit output SHALL reject selected text-pool source components with a typed documented unsupported format error rather than guessing a TPOOL mapping.

#### Scenario: Legacy mode selected

- **GIVEN** an exact immutable text-pool selection
- **WHEN** materialization is requested in legacy mode
- **THEN** a typed unsupported format error identifies the unmapped text-pool component
- **THEN** no synthetic TPOOL payload is written
