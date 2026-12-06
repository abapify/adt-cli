# Spec — ADT TUI Interface Page

## ADDED Requirements

### Requirement: typed read-only interface inspection

The TUI SHALL render a typed read-only page for interface object metadata at `/sap/bc/adt/oo/interfaces/:slug`.

#### Scenario: interface metadata response

- **WHEN** the response is a schema-valid interface metadata document
- **THEN** the page displays the interface name, description, package, language/version, source flags, and lifecycle metadata

#### Scenario: interface main source

- **WHEN** interface metadata declares or omits the conventional `source/main` source URI
- **THEN** the page exposes main source as a read-only navigation target resolved beneath the current interface object URL

### Requirement: deduplicated object navigation

The TUI SHALL deduplicate typed object navigation rows that resolve to the same target.

#### Scenario: repeated source hypermedia representations

- **WHEN** response hypermedia contains multiple source links differing only by representation type
- **THEN** the interface page exposes one navigation row for that resolved source target

### Requirement: generic fallback for declined typed pages

The TUI SHALL render the generic object page when a typed object route declines a malformed or unsupported payload.

#### Scenario: interface metadata missing required identity

- **WHEN** an interface response has the interface root element but no non-empty object name
- **THEN** the typed interface page declines the payload
- **AND** the navigator renders the generic object page instead of an empty content state
