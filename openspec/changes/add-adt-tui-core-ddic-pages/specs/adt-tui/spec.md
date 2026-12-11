# Spec — ADT TUI Core DDIC Pages

## ADDED Requirements

### Requirement: typed read-only metadata-only DDIC inspection

The TUI SHALL render typed read-only pages for DOMA domain metadata at `/sap/bc/adt/ddic/domains/:slug` and DTEL data-element metadata at `/sap/bc/adt/ddic/dataelements/:slug`.

#### Scenario: domain or data-element metadata response

- **WHEN** the response is a schema-valid DOMA or DTEL metadata document with a nonblank object name
- **THEN** the page displays the object name plus description, type, package, language/version, responsible user, and lifecycle metadata available in the parsed canonical schema shape
- **AND** domain or data-element detail rows are displayed only when those details are present in the parsed schema result

#### Scenario: metadata-only navigation

- **WHEN** DOMA or DTEL metadata declares a package or additional hypermedia links
- **THEN** the page exposes only those declared references as read-only navigation targets
- **AND** it does not invent source or object-structure links for these metadata-only pages

#### Scenario: sparse checked-in fixtures remain truthful

- **WHEN** the checked-in domain fixture detail shape is not parsed by the canonical schema or the checked-in data-element fixture omits inner data-element content
- **THEN** the typed page still renders parsed core metadata
- **AND** it does not reconstruct or display the unparsed fixture details as typed schema truth

#### Scenario: invalid metadata boolean lexical form

- **WHEN** schema-backed DOMA or DTEL detail metadata uses a value outside `true`, `false`, `1`, or `0` for a canonical boolean element rendered by the page
- **THEN** the typed page returns no result instead of displaying the coerced boolean as metadata truth
- **AND** centralized page selection uses the existing generic object fallback

#### Scenario: boolean validation is anchored at the document element

- **WHEN** schema-backed DOMA or DTEL XML includes processing instructions before its document element and contains an invalid canonical boolean element
- **THEN** validation still inspects the document element rather than the processing instruction
- **AND** the typed page uses the existing generic object fallback

#### Scenario: repeated scalar metadata boolean elements

- **WHEN** a canonical DOMA or DTEL boolean element with schema cardinality of at most one is repeated
- **THEN** the typed page returns no result instead of coercing an array-valued boolean into metadata truth
- **AND** centralized page selection uses the existing generic object fallback

#### Scenario: long metadata detail content

- **WHEN** schema-parsed metadata detail rows or fixed values exceed the available terminal height
- **THEN** those detail rows share one adaptive bounded content window with hidden-row evidence and keyboard paging
- **AND** core identity metadata remains visible outside that window

### Requirement: typed read-only table and structure source inspection

The TUI SHALL render typed read-only pages for TABL/DT table metadata at `/sap/bc/adt/ddic/tables/:slug` and TABL/DS structure metadata at `/sap/bc/adt/ddic/structures/:slug`.

#### Scenario: table or structure metadata response

- **WHEN** the response is a schema-valid TABL/DT or TABL/DS `blueSource` metadata document with a nonblank object name
- **THEN** the page displays the object name plus description, type, package, language/version, source flags, and lifecycle metadata available in the parsed canonical schema shape

#### Scenario: table or structure source navigation

- **WHEN** TABL/DT or TABL/DS metadata declares a source URI or the contract-backed object has main source navigation
- **THEN** the page exposes main source as a read-only navigation target resolved beneath the object URL
- **AND** declared package, object-structure, and additional hypermedia links use the shared read-only navigation helpers without duplication

#### Scenario: invalid table or structure source boolean lexical form

- **WHEN** TABL/DT or TABL/DS source metadata uses a value outside `true`, `false`, `1`, or `0` for `fixPointArithmetic` or `activeUnicodeCheck`
- **THEN** the typed page returns no result instead of displaying the coerced boolean as metadata truth
- **AND** centralized page selection uses the existing generic object fallback

### Requirement: malformed core DDIC metadata fallback

The TUI SHALL decline typed rendering when a DOMA, DTEL, TABL/DT, or TABL/DS payload is malformed, has the wrong root object, or lacks a nonblank object name.

#### Scenario: invalid typed payload

- **WHEN** core DDIC metadata cannot satisfy its canonical schema/name boundary
- **THEN** the typed page returns no result
- **AND** centralized page selection uses the existing generic object fallback
