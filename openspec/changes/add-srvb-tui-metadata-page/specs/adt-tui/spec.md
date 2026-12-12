# Spec — ADT TUI SRVB Metadata

## ADDED Requirements

### Requirement: Typed read-only SRVB metadata rendering

The TUI SHALL provide a typed read-only page for SAP RAP Service Binding payloads at `/sap/bc/adt/businessservices/bindings/{name}` using the canonical `bindingsContract` schema. The typed page SHALL render only parsed schema fields and SHALL NOT expose source, publish, unpublish, write, activation, lock, edit, create, or delete actions.

#### Scenario: schema-shaped service binding renders typed metadata

- **WHEN** the response parses as a canonical `serviceBinding` document with a nonblank object name
- **THEN** the TUI renders typed core metadata, contract and release/publication flags, service definition reference, binding metadata, and service/content rows from the parsed data

#### Scenario: empty implementation reference is not navigation

- **WHEN** a parsed service binding implementation reference has empty URI or name values
- **THEN** those empty values are not exposed as meaningful object navigation links or misleading rows

### Requirement: Invalid or unsupported SRVB payloads fall back generically

The typed SRVB page SHALL decline malformed XML, wrong-root documents, missing-name documents, and documents whose schema-owned root boolean attributes use invalid lexical forms. Centralized route selection SHALL render the existing generic fallback for declined payloads.

#### Scenario: wrong root falls back

- **WHEN** the binding URL response has a non-`serviceBinding` root
- **THEN** the typed SRVB page returns no result
- **AND** centralized selection uses the generic object page

#### Scenario: boolean lexical forms are strict before coercion

- **WHEN** a root `releaseSupported`, `published`, `repair`, or `bindingCreated` attribute is present
- **THEN** only `true`, `false`, `1`, and `0` are accepted for typed rendering

### Requirement: Service collections remain viewport-bounded

SRVB service/content rows SHALL participate in the shared bounded adaptive detail window rather than bypassing viewport budgeting. Repeated service/content shapes SHALL use stable non-index keys with deterministic composite fallbacks.

#### Scenario: unbounded service content is windowed

- **WHEN** a service binding contains multiple service/content entries
- **THEN** their rows are included in the shared adaptive detail window
- **AND** core identity rows remain outside that detail window
