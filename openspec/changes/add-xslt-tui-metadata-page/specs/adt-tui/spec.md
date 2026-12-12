# Spec — ADT TUI XSLT Metadata

## ADDED Requirements

### Requirement: Canonical transformation endpoint recognition

XSLT/Simple Transformation object URLs SHALL be recognized under `/sap/bc/adt/xslt/transformations`. Repository read-only URI recognition surfaces SHALL NOT use the unsupported `/sap/bc/adt/transformations/xslt` collection shape for XSLT objects.

#### Scenario: transformation object URL is recognized

- **WHEN** the TUI or CLI URI recognition inspects `/sap/bc/adt/xslt/transformations/zxslt_sample`
- **THEN** it classifies the URL as the XSLT transformation object family

#### Scenario: abapGit XSLT metadata produces one CLI row

- **WHEN** `adt ls` scans an abapGit repository containing `<name>.xslt.xml` metadata and `<name>.xslt.source.xml` source
- **THEN** it emits one XSLT object row using `/sap/bc/adt/xslt/transformations/{name}`
- **AND** the source sidecar does not produce a duplicate row

#### Scenario: legacy XSLT ABAP source does not duplicate metadata

- **WHEN** `adt ls` scans both `<name>.xslt.xml` metadata and a legacy `<name>.xslt.abap` source row
- **THEN** it emits one XSLT object row and prefers the metadata path

#### Scenario: namespace-escaped abapGit names produce encoded ADT URI segments

- **WHEN** `adt ls` scans `#ns#zxslt_sample.xslt.xml`
- **THEN** it decodes the object name to `/NS/ZXSLT_SAMPLE`
- **AND** emits the object name as one encoded URI path segment

#### Scenario: legacy inverted collection path is not canonical

- **WHEN** endpoint configuration is inspected
- **THEN** `/sap/bc/adt/transformations/xslt` is not present as the canonical XSLT collection path

### Requirement: Narrow read-only transformation metadata contract

The contracts package SHALL expose a typed metadata GET contract for `/sap/bc/adt/xslt/transformations/{name}` using `Accept: application/vnd.sap.adt.transformations+xml` and the canonical generated SAP transformation schema. The contract SHALL NOT expose write, create, delete, lock, unlock, activation, or editing operations in this slice.

#### Scenario: metadata GET descriptor is exact

- **WHEN** the transformation contract for object `ZXSLT_SAMPLE` is inspected
- **THEN** its method is `GET`
- **AND** its path is `/sap/bc/adt/xslt/transformations/zxslt_sample`
- **AND** its Accept header is `application/vnd.sap.adt.transformations+xml`
- **AND** its successful response uses the canonical transformation schema

#### Scenario: typed client transformation metadata inference

- **WHEN** typed client inference for `client.adt.xslt.transformations.get` is checked
- **THEN** the response type is the canonical transformation response type
- **AND** write lifecycle methods remain absent

### Requirement: Typed read-only transformation rendering

The TUI SHALL provide a typed read-only page for canonical `trans:transformation` payloads at `/sap/bc/adt/xslt/transformations/{name}`. The typed page SHALL render parsed inherited object metadata plus schema-owned `transformationType` and `isGenerated` values. It SHALL expose only declared source, package, object-structure, and hypermedia links and SHALL NOT expose write, activation, lock, edit, create, or delete actions.

#### Scenario: schema-shaped transformation renders typed metadata

- **WHEN** the response parses as a canonical `trans:transformation` document with a nonblank object name
- **THEN** the TUI renders typed core metadata, transformation type, generated state, and declared source metadata from the parsed data

#### Scenario: source links are never invented

- **WHEN** a transformation payload omits both the inherited `sourceUri` attribute and source hypermedia
- **THEN** the typed page does not fabricate a `source/main` navigation item

### Requirement: Transformation boolean lexemes are strict before coercion

The typed transformation loader SHALL validate schema-owned root `xs:boolean` attributes before lenient parser coercion. Accepted lexical forms SHALL be exactly `true`, `false`, `1`, and `0` after XML Schema whitespace collapsing. Invalid or conflicting namespace-local forms SHALL decline typed rendering.

#### Scenario: numeric boolean lexemes render

- **WHEN** root `isGenerated` uses `1` or `0`
- **THEN** it renders as the corresponding boolean value

#### Scenario: invalid or conflicting boolean lexemes fall back

- **WHEN** root `isGenerated` is not a valid `xs:boolean` lexical form or conflicts across namespace-local duplicate forms
- **THEN** the typed transformation page returns no result
- **AND** centralized selection uses the generic object page

#### Scenario: non-XML whitespace does not make a boolean valid

- **WHEN** root `isGenerated` is padded with whitespace outside the XML Schema whitespace set, such as U+00A0
- **THEN** it is not accepted as a valid `xs:boolean` lexical form
- **AND** the typed transformation page returns no result

### Requirement: Invalid or unsupported transformation payloads fall back generically

The typed transformation page SHALL decline malformed XML, trailing document content, wrong-root documents, and missing-name documents. Centralized route selection SHALL render the existing generic fallback for declined payloads.

#### Scenario: wrong root falls back

- **WHEN** the transformation URL response has a non-`transformation` root or the root is not in namespace `http://www.sap.com/adt/transformation`
- **THEN** the typed transformation page returns no result
- **AND** centralized selection uses the generic object page

#### Scenario: any prefix bound to the canonical namespace is accepted

- **WHEN** the transformation root local name is `transformation` and its prefix is bound to `http://www.sap.com/adt/transformation`
- **THEN** typed parsing may proceed regardless of the chosen prefix spelling

#### Scenario: missing object name falls back

- **WHEN** the canonical transformation root lacks a nonblank inherited object name
- **THEN** the typed transformation page returns no result
- **AND** centralized selection uses the generic object page
