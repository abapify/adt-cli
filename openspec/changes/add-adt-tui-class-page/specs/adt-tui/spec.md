# Spec — ADT TUI Class Page

## ADDED Requirements

### Requirement: typed read-only class inspection

The TUI SHALL render a typed read-only page for class object metadata at `/sap/bc/adt/oo/classes/:slug`.

#### Scenario: class metadata response

- **WHEN** the response is a schema-valid class metadata document
- **THEN** the page displays the class name, description, visibility, category, final/abstract flags, package, language/version, and lifecycle metadata

#### Scenario: class includes

- **WHEN** class metadata declares definitions, implementations, macros, test classes, or local types includes
- **THEN** the page exposes those includes as read-only navigation targets

### Requirement: object-relative hypermedia resolution

The TUI SHALL resolve ADT object-relative hypermedia links against the current object resource root.

#### Scenario: relative include link

- **WHEN** `/sap/bc/adt/oo/classes/zcl_test` links to `includes/definitions`
- **THEN** navigation targets `/sap/bc/adt/oo/classes/zcl_test/includes/definitions`

#### Scenario: server-relative link

- **WHEN** a link already starts with `/sap/bc/adt/`
- **THEN** navigation preserves that path unchanged
