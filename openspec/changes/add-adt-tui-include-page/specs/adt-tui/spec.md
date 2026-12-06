# Spec — ADT TUI Include Page

## ADDED Requirements

### Requirement: typed read-only include inspection

The TUI SHALL render a typed read-only page for include object metadata at `/sap/bc/adt/programs/includes/:slug`.

#### Scenario: include metadata response

- **WHEN** the response is a schema-valid include metadata document
- **THEN** the page displays the include name, description, type, package, language/version, source flags, context object, and lifecycle metadata

#### Scenario: include navigation

- **WHEN** include metadata declares main source, object structure, package, or context references
- **THEN** the page exposes those references as read-only navigation targets resolved according to ADT URL semantics
