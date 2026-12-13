# Normalize one leading UTF-8 BOM at the strict XML parser boundary

## Why

Upstream abapGit XML files can begin with a UTF-8 byte order mark. When those files are read as JavaScript UTF-8 strings, the encoding signature remains as one leading U+FEFF code point. The XML 1.0 specification permits UTF-8 entities to begin with that signature and states that it is not markup or character data. The strict typed XML parser in `ts-xsd` currently passes the string directly to `@xmldom/xmldom`, so real upstream abapGit XML documents are rejected before schema parsing.

## What changes

- Add one shared strict XML document parsing seam in `ts-xsd` that removes exactly one leading U+FEFF before DOM parsing.
- Use that seam for typed XML parsing without weakening illegal-character rejection, warning-as-error behavior, trailing-content rejection, or schema fail-closed behavior.
- Specify exact U+FEFF behavior: one leading encoding signature is accepted; repeated leading U+FEFF is rejected because the second code point is content outside the document element; U+FEFF inside element content remains ordinary legal XML character data and is neither stripped nor interpreted as a BOM.
- Reuse the seam in the narrow `adt ls` ENHO evidence parser through a direct low-level `ts-xsd` dependency, without routing evidence extraction through typed schema parsing.

## Impact

- Affected spec: `ts-xsd` strict XML parsing behavior.
- Affected packages: `packages/ts-xsd` and `packages/adt-cli`.
- Compatibility: additive acceptance of XML documents whose only leading anomaly is one UTF-8 encoding signature. Malformed XML rejection remains strict.
- Non-goals: no redesign of namespace handling, AFF validation, evidence extraction, XML schema parsing, or malformed-XML policy.
