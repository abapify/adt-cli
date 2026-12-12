# Spec — ADT TUI ENHO/XHH Metadata

## ADDED Requirements

### Requirement: Typed read-only ENHO/XHH metadata rendering

The TUI SHALL provide a typed read-only page for enhancement implementation payloads of subtype `ENHO/XHH` at `/sap/bc/adt/enhancements/enhoxhh/{name}` using the existing `badi` schema and enhancement contract evidence. The typed page SHALL render only parsed schema envelope metadata and response-declared hypermedia/package navigation. The typed page SHALL NOT expose write, activation, lock, edit, create, or delete actions.

#### Scenario: schema-shaped XHH envelope renders typed metadata

- **WHEN** the response parses as an `enhancementImplementation` document in the SAP enhancement namespace with a nonblank name and exact type `ENHO/XHH`
- **THEN** the TUI renders typed core metadata from the parsed envelope
- **AND** package navigation is derived from the parsed package reference

#### Scenario: source navigation is declared rather than invented

- **WHEN** the response declares an Atom source hypermedia link
- **THEN** the TUI may expose that declared link for read-only navigation
- **AND** the TUI does not infer or fabricate a source link when none is declared

#### Scenario: BAdI implementation internals are not invented

- **WHEN** the XHH envelope schema carries no BAdI implementation entries
- **THEN** the TUI does not render implementation classes, filters, BAdI definitions, or other undeclared internals as typed facts

### Requirement: Invalid or unsupported enhancement payloads fall back generically

The typed ENHO/XHH page SHALL decline malformed XML, XML with trailing content, wrong-root documents, wrong-namespace documents, missing-name documents, documents whose type is not exactly `ENHO/XHH`, `ENHO/XHB` `enho:objectData` documents, and the `/sap/bc/adt/enhancements/enhoxhh/validation` control endpoint. Centralized route selection SHALL render the existing generic fallback for declined payloads.

#### Scenario: XHB objectData is not mistyped as XHH

- **WHEN** the enhoxhh route response has the `enho:objectData` root shape used by XHB evidence
- **THEN** the typed ENHO/XHH page returns no result
- **AND** centralized selection uses the generic object page

#### Scenario: wrong namespace falls back

- **WHEN** a document uses local root name `enhancementImplementation` outside the SAP enhancement namespace
- **THEN** the typed ENHO/XHH page returns no result
- **AND** centralized selection uses the generic object page

#### Scenario: validation control endpoint is not an object

- **WHEN** the URL is `/sap/bc/adt/enhancements/enhoxhh/validation`, including an encoded terminal `validation` segment or query parameters
- **THEN** the typed ENHO/XHH page returns no result
- **AND** centralized selection uses the generic object page

### Requirement: XHH endpoint recognition is subtype truthful

TUI endpoint recognition SHALL identify the canonical `/sap/bc/adt/enhancements/enhoxhh` collection as an explicit `ENHO/XHH` surface. It SHALL NOT treat the unevidenced `/sap/bc/adt/enhancements/enhobjects` collection as the canonical typed XHH route or as proof of support for all ENHO subtypes.

#### Scenario: canonical enhoxhh collection is recognized

- **WHEN** a URL is under `/sap/bc/adt/enhancements/enhoxhh`
- **THEN** endpoint recognition identifies the explicit XHH subtype surface
- **AND** the typed filesystem route matches object URLs under that collection

#### Scenario: stale enhobjects collection is not canonical

- **WHEN** a URL is under `/sap/bc/adt/enhancements/enhobjects`
- **THEN** endpoint recognition does not identify it as the canonical typed XHH surface
- **AND** no typed ENHO/XHH route matches it

### Requirement: XHH boolean validation remains schema scoped

The typed ENHO/XHH page SHALL validate schema-owned booleans before lenient parser coercion if the XHH schema consumes booleans. Valid lexical forms after XML Schema whitespace collapsing SHALL be exactly `true`, `false`, `1`, and `0`; invalid or conflicting namespace-local forms SHALL decline typed rendering. Booleans owned only by out-of-scope XHB payload shapes SHALL NOT be validated as XHH facts.

#### Scenario: current XHH envelope has no schema-owned booleans

- **WHEN** the current `badi` envelope schema contains no boolean attributes or elements
- **THEN** the XHH loader does not invent boolean validation requirements
- **AND** XHB-only boolean attributes do not make an XHB payload eligible for typed XHH rendering
