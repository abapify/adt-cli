# Spec — ADT TUI Package Metadata

## ADDED Requirements

### Requirement: Typed read-only package metadata rendering

The TUI SHALL provide a typed read-only page for ABAP package object payloads at `/sap/bc/adt/packages/{name}` using the canonical generated `packagesV1` schema. The typed page SHALL render only parsed schema fields and declared hypermedia links and SHALL NOT expose source, object-listing, tree, write, activation, lock, edit, create, delete, or transport-mutation actions.

#### Scenario: canonical v1 package renders typed metadata

- **WHEN** the response parses as a canonical v1 `package` document in namespace `http://www.sap.com/adt/packages` with a nonblank object name
- **THEN** the TUI renders typed core metadata, parsed package attributes, application component, software component, transport layer, superpackage, package interfaces/use accesses, and subpackage references from the parsed data

#### Scenario: object semantics are distinct from editor controls

- **WHEN** parsed package data includes object boolean state and editor visibility/editability flags
- **THEN** object state is rendered as package metadata
- **AND** visibility/editability flags are grouped or labeled as editor controls rather than object semantics

#### Scenario: empty optional values are not meaningful rows

- **WHEN** optional package metadata parses as absent or empty
- **THEN** the page does not render that empty value as a meaningful metadata row

### Requirement: v1 shape boundary and generic fallback

The typed package page SHALL be explicitly v1-only. It SHALL decline v2-shaped payloads, `packageTree` payloads, malformed or trailing XML, wrong-root documents, wrong-namespace documents, missing-name documents, and `/sap/bc/adt/packages/$tree` as a control endpoint. Centralized route selection SHALL render the existing generic fallback for declined payloads.

#### Scenario: v2-shaped payload falls back

- **WHEN** a package URL response uses the v2 `adtPackage` root or namespace `http://www.sap.com/adt/pak/packages`
- **THEN** the typed package page returns no result
- **AND** centralized selection uses the generic object page

#### Scenario: tree control endpoint is not an object page

- **WHEN** the URL is `/sap/bc/adt/packages/$tree` or its encoded form
- **THEN** the response is not rendered as typed metadata for a package object named `$tree`

#### Scenario: namespace prefix is not semantic

- **WHEN** the root local name is `package` and its prefix or default namespace is bound to `http://www.sap.com/adt/packages`
- **THEN** namespace prefix choice does not prevent typed rendering
- **WHEN** the root is bound to any other namespace
- **THEN** typed rendering is declined

### Requirement: Package booleans use schema lexical validation

Before lenient parser coercion, schema-owned package `xs:boolean` attributes consumed by the typed page SHALL accept exactly `true`, `false`, `1`, and `0` after XML Schema whitespace collapsing of space, tab, carriage return, and line feed. Invalid lexical forms, exact repeated attributes, and conflicting namespace-local boolean forms SHALL decline typed rendering.

#### Scenario: XML whitespace is collapsed

- **WHEN** a consumed boolean attribute contains leading or trailing space, tab, carriage return, or line feed around a valid lexical form
- **THEN** the lexical form is accepted after XML Schema whitespace collapsing

#### Scenario: non-XML whitespace is not collapsed

- **WHEN** a consumed boolean attribute contains vertical tab or non-breaking space around an otherwise valid lexical form
- **THEN** typed rendering is declined

### Requirement: Subpackage navigation remains bounded and deduplicated

Usable subpackage references SHALL be exposed as navigable object links without duplicating links already represented in hypermedia/navigation. Subpackage, package-interface, and use-access rows SHALL use stable non-index keys and participate in the shared bounded adaptive detail window.

#### Scenario: subpackages are navigable

- **WHEN** a parsed subpackage reference carries a usable URI or a usable name
- **THEN** the package page exposes a navigation item for that subpackage
- **AND** duplicate navigation to the same resolved URI is not repeated

#### Scenario: unbounded package details are windowed

- **WHEN** package detail rows exceed the available viewport
- **THEN** they are included in the shared adaptive detail window
- **AND** core identity rows remain outside that detail window
