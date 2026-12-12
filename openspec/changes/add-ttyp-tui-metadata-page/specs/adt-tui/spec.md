# Spec — ADT TUI TTYP Metadata

## ADDED Requirements

### Requirement: Typed read-only TTYP metadata rendering

The TUI SHALL provide a typed read-only page for DDIC Table Type payloads at `/sap/bc/adt/ddic/tabletypes/{name}` using the canonical `tabletypesContract` schema. The typed page SHALL render only parsed schema fields and SHALL NOT expose source, write, activation, lock, edit, create, or delete actions.

#### Scenario: schema-shaped table type renders typed metadata

- **WHEN** the response parses as a canonical `tableType` document with a nonblank object name
- **THEN** the TUI renders typed core metadata, row-type details, initial row count, access type, primary-key metadata, secondary-key allowed state, and key component rows from the parsed data

#### Scenario: editor value helps are not object metadata

- **WHEN** a parsed table type contains ADT editor `valueHelps`
- **THEN** those entries are not represented as table-type business or object metadata rows

### Requirement: Invalid or unsupported TTYP payloads fall back generically

The typed TTYP page SHALL decline malformed XML, wrong-root documents, missing-name documents, and documents whose schema-owned nested boolean attributes use invalid lexical forms. Centralized route selection SHALL render the existing generic fallback for declined payloads.

#### Scenario: wrong root falls back

- **WHEN** the table-type URL response has a non-`tableType` root
- **THEN** the typed TTYP page returns no result
- **AND** centralized selection uses the generic object page

#### Scenario: nested boolean lexical forms are strict before coercion

- **WHEN** a schema-owned `isVisible` or `isEditable` attribute is present on primary-key, secondary-keys, or applicable key-components containers
- **THEN** only `true`, `false`, `1`, and `0` after XML Schema whitespace collapsing are accepted for typed rendering

#### Scenario: conflicting namespace-local boolean forms fall back

- **WHEN** the same schema-owned boolean attribute is present in multiple namespace-local forms with conflicting values
- **THEN** the typed TTYP page returns no result rather than depending on attribute order or parser selection precedence

### Requirement: Key collections remain viewport-bounded

TTYP primary-key component rows and unbounded secondary-key/component rows SHALL participate in the shared bounded adaptive detail window rather than bypassing viewport budgeting. Repeated key/component shapes SHALL use stable non-index keys with deterministic composite fallbacks.

#### Scenario: unbounded secondary keys are windowed

- **WHEN** a table type contains multiple secondary keys or components
- **THEN** their rows are included in the shared adaptive detail window
- **AND** core identity rows remain outside that detail window
