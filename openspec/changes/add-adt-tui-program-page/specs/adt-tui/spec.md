# Spec — ADT TUI Program Page

## ADDED Requirements

### Requirement: typed read-only program inspection

The TUI SHALL render a typed read-only page for program object metadata at `/sap/bc/adt/programs/programs/:slug`.

#### Scenario: program metadata response

- **WHEN** the response is a schema-valid program metadata document
- **THEN** the page displays the program name, description, type, package, language/version, source flags, program type, and lifecycle metadata

#### Scenario: program source navigation

- **WHEN** program metadata declares or omits the conventional `source/main` source URI
- **THEN** the page exposes main source as a read-only navigation target resolved beneath the current program object URL

### Requirement: reusable source-object page composition

The TUI SHALL share source-centric object page composition across typed object pages rather than duplicating menu and metadata plumbing.

#### Scenario: program and interface pages

- **WHEN** program and interface metadata pages are rendered
- **THEN** both use the same read-only source, object-structure, package, hypermedia, lifecycle, and fallback composition
- **AND** each contributes only object-specific schema parsing, labels, icons, related links, and additional metadata rows
