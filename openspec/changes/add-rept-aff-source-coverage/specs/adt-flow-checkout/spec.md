## ADDED Requirements

### Requirement: AFF text-pool files are byte-faithful immutable payloads

In AFF output mode, exact `PROG/PX` text-pool parts SHALL materialize byte-faithfully with the AFF part filenames and namespace encoding described by the scenarios. Language evidence SHALL use `language`, then `masterLanguage`; absent or unrepresentable language evidence fails typed without writing a file.

#### Scenario: Exact symbols payload materializes

- **GIVEN** an exact immutable `symbols` selection and metadata exposing master language `EN`
- **WHEN** head checkout materializes in AFF mode
- **THEN** the repository contains `<name>.prog.texts.en.properties`
- **THEN** its content equals the immutable payload byte-for-byte
- **THEN** the `.adt` descriptor records provenance, hash, role, and ownership only

#### Scenario: Exact selections and headings payloads materialize

- **GIVEN** exact immutable `selections` and `headings` selections and metadata exposing language `EN`
- **WHEN** head checkout materializes in AFF mode
- **THEN** the repository contains `<name>.prog.selections.en.properties` and `<name>.prog.headings.en.properties`
- **THEN** their contents equal their immutable payloads byte-for-byte

#### Scenario: Namespaced object names use AFF filename encoding

- **GIVEN** an exact immutable text-pool selection for namespaced object `/NMSPC/ZPOOL`
- **WHEN** head checkout materializes in AFF mode
- **THEN** the repository filename uses the AFF encoded object form `(nmspc)zpool`
- **THEN** the slash-separated namespace form is not used as a filename

#### Scenario: Master language is the fallback filename language

- **GIVEN** metadata exposes master language `EN` and no language field
- **WHEN** an exact immutable text-pool part materializes in AFF mode
- **THEN** the filename language is `en`

#### Scenario: Missing or unrepresentable language fails closed

- **GIVEN** metadata exposes neither language nor master language, or exposes a language outside the validated two-letter filename shape
- **WHEN** materialization is requested in AFF mode
- **THEN** a typed format error is raised
- **THEN** no text-pool file is written

#### Scenario: Unproven text-pool row is a typed gap

- **GIVEN** a text-pool row lacks an exact proven boundary
- **WHEN** partial checkout runs in AFF mode
- **THEN** the row is reported as a typed gap
- **THEN** no active-head or guessed text-pool file is written

### Requirement: Text-pool payloads are not transformed or fanned out

Payload bytes SHALL NOT be translated, normalized, parsed for payload semantics, or copied into `.adt` descriptors. The checkout SHALL NOT fan out translations or write additional language files beyond the single evidenced language.

#### Scenario: Single evidenced language only

- **GIVEN** an exact immutable text-pool payload and metadata exposing only language `EN`
- **WHEN** head checkout materializes in AFF mode
- **THEN** only the `.en.properties` file for the evidenced language is written
- **THEN** no additional translation file is created
- **THEN** the payload bytes are copied without parsing or semantic transformation

### Requirement: Legacy text-pool serialization fails closed

Legacy abapGit output SHALL reject selected text-pool source components with a typed `FORMAT_SOURCE_COMPONENT_UNSUPPORTED` error rather than guessing a TPOOL mapping.

#### Scenario: Legacy mode selected

- **GIVEN** an exact immutable text-pool selection
- **WHEN** materialization is requested in legacy mode
- **THEN** a typed `FORMAT_SOURCE_COMPONENT_UNSUPPORTED` error identifies the unmapped text-pool component
- **THEN** no synthetic TPOOL payload is written
