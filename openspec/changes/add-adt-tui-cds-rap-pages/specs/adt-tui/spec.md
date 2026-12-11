# Spec — ADT TUI CDS/RAP Source Pages

## ADDED Requirements

### Requirement: typed read-only CDS/RAP source object inspection

The TUI SHALL render typed read-only pages for DDLS, DCLS, SRVD, and BDEF object metadata at their registered endpoint families.

#### Scenario: CDS/RAP metadata response

- **WHEN** the response is a schema-valid DDLS, DCLS, SRVD, or BDEF metadata document
- **THEN** the page displays the object name, description, type, package, language/version, source flags, and lifecycle metadata available in the canonical schema shape

#### Scenario: source navigation

- **WHEN** CDS/RAP metadata declares a `source/main` source URI or source hypermedia link
- **THEN** the page exposes main source as a read-only navigation target resolved to exactly one correct object source URL
- **AND** collection-relative `./<object>/source/main` links do not duplicate the object slug

#### Scenario: truthful optional navigation

- **WHEN** package, object-structure, or additional hypermedia links are present in metadata
- **THEN** the page exposes them through the shared read-only navigation helpers
- **AND** links absent from metadata are not fabricated

### Requirement: malformed CDS/RAP metadata fallback

The TUI SHALL decline typed rendering when a CDS/RAP payload is malformed, has the wrong root object, or lacks a nonblank object name.

#### Scenario: invalid typed payload

- **WHEN** DDLS, DCLS, SRVD, or BDEF metadata cannot satisfy its canonical schema/name boundary
- **THEN** the typed page returns no result
- **AND** centralized page selection uses the existing generic object fallback

#### Scenario: invalid source boolean lexical form

- **WHEN** source metadata uses a value outside `true`, `false`, `1`, or `0` for `fixPointArithmetic` or `activeUnicodeCheck`
- **THEN** the typed page returns no result instead of displaying the coerced boolean as metadata truth
- **AND** centralized page selection uses the existing generic object fallback
