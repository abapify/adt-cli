# Spec — ADT TUI Message Class Page

## ADDED Requirements

### Requirement: typed read-only message class inspection

The TUI SHALL render a typed read-only page for message-class metadata at `/sap/bc/adt/messageclass/:slug`.

#### Scenario: message class metadata response

- **WHEN** the response is a schema-valid message-class document
- **THEN** the page displays the class name, description, type, package, language/version, responsible user, and message rows

#### Scenario: message class navigation

- **WHEN** message-class metadata declares a package or additional hypermedia links
- **THEN** the page exposes only those declared references as read-only navigation targets
- **AND** it does not invent source or object-structure links for the message-class object family
