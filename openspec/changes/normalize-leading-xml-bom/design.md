# Design — Normalize one leading UTF-8 BOM

## W3C/XML semantics

XML 1.0 (Fifth Edition), section 4.3.3, states that entities encoded in UTF-8 MAY begin with the Byte Order Mark, the ZERO WIDTH NO-BREAK SPACE character `#xFEFF`, and that this is an encoding signature, "not part of either the markup or the character data of the XML document." The signature is meaningful only at the start of an XML entity.

This repository passes already-decoded JavaScript strings to `@xmldom/xmldom`. Node.js UTF-8 file decoding preserves a leading BOM as U+FEFF, so the document parser boundary must compensate for the fact that byte-level encoding detection has already happened. The correct narrow normalization is therefore:

1. inspect the input string before parsing;
2. remove exactly one U+FEFF when it is the first code point;
3. strict-parse the resulting string with the existing `onWarningStopParsing` behavior.

A second leading U+FEFF is not part of a single UTF-8 encoding signature. After exactly one leading signature is removed, the second U+FEFF appears before the document element and must remain a strict XML error. U+FEFF after the document element start is not a BOM. Inside character data it is a legal XML 1.0 character and must be preserved as data, including at the boundaries of that character data. As text in the prolog or epilog outside markup it is not XML whitespace and must be rejected. U+FEFF inside legal markup constructs such as comments, processing instructions, CDATA, attribute values, or the doctype remains subject to the normal XML rules for that construct rather than being reinterpreted as a BOM.

## Parser seam

Add a tiny exported document-level helper in `packages/ts-xsd/src/xml` that owns this normalization plus strict DOM document construction. Typed `parseXml` consumes that seam. `parseXsd` may consume the same seam because an XSD document is also an XML entity and the helper carries no typed-schema semantics.

## `ls-enho` reuse decision

The ENHO evidence parser intentionally performs direct DOM inspection rather than full typed schema parsing. It can still reuse the document-level seam without adopting typed schema parsing: `parseXmlDocument` carries no schema semantics, and `@abapify/ts-xsd` is the correct low-level owner for strict XML document construction. `adt-cli` therefore declares that direct dependency and replaces its duplicated BOM normalization plus hand-built DOMParser setup with the shared helper. This keeps the narrow evidence extractor narrow while giving it the same leading-BOM, warning-as-error, and illegal-character boundary as typed/schema XML parsing. Existing ENHO BOM regression coverage remains unchanged.

## Strictness invariants

The helper must not implement general whitespace stripping, repeated BOM stripping, entity recovery, namespace changes, or malformed-XML repair. Existing behavior must continue to reject empty input, trailing content, warning-level malformed attributes, illegal XML characters, missing roots, and schema mismatches.

## XML whitespace boundary

JavaScript `trim()` removes U+FEFF because it is Unicode whitespace, but XML 1.0 whitespace is only `#x20`, `#x9`, `#xD`, and `#xA`. Text extraction and boolean lexical validation therefore use XML-specific whitespace trimming. This is required to preserve U+FEFF at element-text boundaries instead of silently losing data after DOM parsing.

`@xmldom/xmldom` validates epilog text before later markup with XML whitespace, but its end-of-document fast path uses JavaScript `\s`, which also matches U+FEFF. The helper therefore performs one narrow trailing scan after strict parsing succeeds: because a well-formed document element necessarily ends with `>`, trailing U+FEFF/XML-whitespace characters can only be epilog text. Finding U+FEFF there is rejected as invalid XML. This does not scan or reinterpret comments, processing instructions, CDATA, attributes, or the doctype, and it does not repair malformed XML; the DOM parser remains the strict document parser.
