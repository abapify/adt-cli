# Spec — ADT TUI Function Group Page

## ADDED Requirements

### Requirement: typed read-only function group inspection

The TUI SHALL render a typed read-only page for function-group metadata at `/sap/bc/adt/functions/groups/:slug`.

#### Scenario: function group metadata response

- **WHEN** the response is a schema-valid function-group metadata document
- **THEN** the page displays the group name, description, type, package, language/version, source flags, and lifecycle metadata

#### Scenario: function group navigation

- **WHEN** function-group metadata declares main source, object structure, or package references
- **THEN** the page exposes those references as read-only navigation targets resolved according to ADT URL semantics
