# Spec — ADT TUI Object Coverage

## ADDED Requirements

### Requirement: Heterogeneous response handling

The TUI SHALL distinguish XML, JSON, and plain-text response bodies before rendering them.

#### Scenario: plain-text source response

- **WHEN** an ADT source endpoint returns ABAP source text
- **THEN** the TUI treats it as text rather than XML
- **AND** renders it as read-only numbered source

#### Scenario: JSON object response

- **WHEN** an endpoint returns a valid JSON object payload
- **THEN** the TUI treats it as JSON and preserves its fields for summary rendering

### Requirement: Generic object-family recognition

The TUI SHALL recognize the object endpoint families already exposed by the CLI for read-only object inspection.

#### Scenario: known object URL

- **WHEN** the current URL belongs to a registered object endpoint family such as a class, program, table, DDL source, service definition, message class, or enhancement object
- **THEN** the generic page identifies that object family in its title or content

#### Scenario: unknown object URL

- **WHEN** the current URL does not belong to a registered object endpoint family
- **THEN** the generic hypermedia/content fallback still renders the response instead of dropping it
