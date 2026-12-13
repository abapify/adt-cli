# Spec — Strict XML parser UTF-8 BOM handling

## ADDED Requirements

### Requirement: exactly one leading UTF-8 encoding signature is accepted

The strict XML document parser SHALL treat exactly one U+FEFF at the very first position of an XML input string as a UTF-8 encoding signature and SHALL exclude that one code point before DOM parsing. The normalization SHALL apply only at position zero and SHALL remove no more than one occurrence.

#### Scenario: valid typed document with one leading BOM

- **GIVEN** a well-formed XML document for a declared schema element
- **WHEN** the input string begins with exactly one U+FEFF before the document element
- **THEN** typed XML parsing succeeds
- **AND** the parsed result is identical to parsing the same document without the leading U+FEFF

#### Scenario: BOM normalization does not weaken trailing-content rejection

- **GIVEN** an input string begins with one U+FEFF
- **WHEN** non-whitespace trailing content follows the document element
- **THEN** strict typed XML parsing rejects the document

### Requirement: repeated or misplaced leading U+FEFF is not silently accepted

The strict XML document parser SHALL NOT strip repeated U+FEFF code points. When exactly one leading encoding signature has been removed, any additional U+FEFF before the document element SHALL remain subject to ordinary XML well-formedness rules and SHALL cause rejection as content outside the document element.

#### Scenario: double leading BOM is rejected

- **GIVEN** an otherwise well-formed XML document
- **WHEN** the input string begins with two consecutive U+FEFF code points
- **THEN** strict typed XML parsing rejects the document

#### Scenario: U+FEFF after leading whitespace is rejected

- **GIVEN** an otherwise well-formed XML document
- **WHEN** the input string begins with whitespace followed by U+FEFF before the document element
- **THEN** strict typed XML parsing rejects the document because U+FEFF is not at the entity start

### Requirement: interior U+FEFF remains ordinary character data

The strict XML document parser SHALL NOT remove or reinterpret U+FEFF after the document element has started. A U+FEFF inside element character data SHALL be preserved as ordinary character data because it is a legal XML 1.0 character and is not an encoding signature there.

#### Scenario: interior U+FEFF is preserved

- **GIVEN** a well-formed XML document whose element text contains U+FEFF
- **WHEN** the document is parsed through typed XML parsing
- **THEN** parsing succeeds
- **AND** the parsed character data still contains U+FEFF

#### Scenario: boundary U+FEFF in element text is preserved

- **GIVEN** a well-formed XML document whose element text starts and ends with U+FEFF
- **WHEN** the document is parsed through typed XML parsing
- **THEN** parsing succeeds
- **AND** the parsed character data still contains both leading and trailing U+FEFF

### Requirement: U+FEFF is not XML whitespace in the document epilog

The strict XML document parser SHALL NOT treat U+FEFF as whitespace when validating text outside the document element. A U+FEFF in the epilog outside markup SHALL be rejected, including when it appears before a trailing comment. U+FEFF inside a legal comment or processing instruction SHALL remain ordinary markup content and SHALL not by itself cause rejection.

#### Scenario: trailing U+FEFF is rejected

- **GIVEN** an otherwise well-formed XML document
- **WHEN** U+FEFF follows the document element as epilog text
- **THEN** strict typed XML parsing rejects the document

#### Scenario: epilog U+FEFF before a trailing comment is rejected

- **GIVEN** an otherwise well-formed XML document with a trailing comment
- **WHEN** U+FEFF appears as epilog text before that comment
- **THEN** strict typed XML parsing rejects the document

#### Scenario: U+FEFF inside a trailing comment is allowed

- **GIVEN** an otherwise well-formed XML document
- **WHEN** U+FEFF appears inside a legal trailing comment rather than as epilog text
- **THEN** strict typed XML parsing does not reject the document solely because of that U+FEFF

### Requirement: malformed XML remains fail-closed

BOM normalization SHALL NOT weaken existing strict malformed-XML rejection. Empty input, missing document elements, warning-level malformed attributes, illegal XML characters, trailing content, and schema mismatches SHALL continue to fail closed.

#### Scenario: warning-level malformed attribute remains rejected

- **GIVEN** an XML input containing an attribute with warning-level malformed syntax
- **WHEN** the input is parsed with or without one leading U+FEFF
- **THEN** strict typed XML parsing rejects the document

#### Scenario: illegal XML character remains rejected

- **GIVEN** an XML input containing an illegal XML control character
- **WHEN** the input is parsed with or without one leading U+FEFF
- **THEN** strict typed XML parsing rejects the document
