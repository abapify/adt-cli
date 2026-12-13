# Spec — Attribute Reference Cardinality in Generated TypeScript

## ADDED Requirements

### Requirement: ref-local use="required" produces a non-optional property

When a local attribute reference carries `use="required"`, the generated TypeScript interface SHALL declare the corresponding property as non-optional (no `?` token). The property name SHALL remain the namespace-prefix-stripped reference local name, unchanged from prior behavior.

#### Scenario: referenced attribute with use="required"

- **WHEN** a complex type declares `<xsd:attribute ref="ns:name" use="required"/>`
- **THEN** the generated interface contains `name: <type>;` without a question token

#### Scenario: referenced attribute without use

- **WHEN** a complex type declares `<xsd:attribute ref="ns:description"/>` with no `use` attribute
- **THEN** the generated interface contains `description?: <type>;` as optional

#### Scenario: referenced attribute with use="optional"

- **WHEN** a complex type declares `<xsd:attribute ref="ns:description" use="optional"/>`
- **THEN** the generated interface contains `description?: <type>;` as optional

### Requirement: prohibited references remain removed

A local attribute reference carrying `use="prohibited"` SHALL NOT produce a property in the generated interface, and SHALL remove any inherited property of the same name, exactly as prohibited direct attributes do.

#### Scenario: prohibited reference

- **WHEN** a complex type declares `<xsd:attribute ref="ns:description" use="prohibited"/>`
- **THEN** the generated interface contains no `description` property for that reference

### Requirement: direct attribute cardinality unchanged

Direct (non-reference) attribute declarations SHALL keep their existing cardinality behavior: `use="required"` yields a non-optional property and any other or absent `use` yields an optional property.

#### Scenario: direct required attribute

- **WHEN** a complex type declares `<xsd:attribute name="a" type="xs:string" use="required"/>`
- **THEN** the generated interface contains `a: string;` without a question token
