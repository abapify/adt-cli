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

### Requirement: Partial text-pool checkouts preserve unselected components

Exact `PROG/PX` checkout SHALL preserve previously owned `symbols`, `selections`, and `headings` files that the current transport neither selects nor deletes. Indexed preserved files SHALL retain their immutable version references. Explicit per-part deletion SHALL remove only that part, even when no other part has a present version selection. Component-scoped `LIMU/REPT` deletions SHALL NOT trigger whole-object tombstones.

#### Scenario: Symbols-only update retains companions

- **GIVEN** indexed `PROG/PX` symbols, selections, and headings files
- **WHEN** a later exact transport selects only new symbols source
- **THEN** symbols are replaced while selections and headings remain byte-identical
- **THEN** descriptor selections retain the immutable versions of the preserved parts

#### Scenario: Explicit part deletion removes only that part

- **GIVEN** indexed `PROG/PX` symbols and headings files
- **WHEN** an exact transport deletes headings and selects symbols
- **THEN** only the headings file is removed
- **THEN** the symbols file is materialized from the selected immutable version

#### Scenario: Deletion-only part evidence preserves companions

- **GIVEN** indexed `PROG/PX` symbols, selections, and headings files
- **WHEN** an exact transport contains only a component-scoped headings deletion
- **THEN** only the headings file is removed
- **THEN** symbols and selections remain byte-identical
- **THEN** the descriptor remains present and retains only the immutable selections of the non-deleted parts

### Requirement: Program file ownership is partitioned by repository object family

Ownership, fresh adoption, collision checks, and absence detection SHALL partition same-name `PROG` source files from `PROG/PX` text-pool `.properties` files. A `PROG/PX` checkout SHALL NOT claim ordinary `.prog` source or metadata files, and an ordinary `PROG` checkout SHALL NOT claim text-pool `.properties` files.

#### Scenario: Same-name program source is not deleted by text-pool checkout

- **GIVEN** an unowned same-name ordinary `.prog.abap` source file
- **WHEN** a fresh `PROG/PX` checkout materializes its text-pool properties
- **THEN** the ordinary program source remains untouched and unowned by the text-pool descriptor

#### Scenario: Text-pool properties are not deleted by ordinary program checkout

- **GIVEN** an unowned same-name text-pool `.properties` file
- **WHEN** a fresh ordinary `PROG` checkout materializes program source
- **THEN** the text-pool properties file remains untouched and unowned by the program descriptor
