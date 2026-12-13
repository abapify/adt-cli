# Tasks — Normalize one leading UTF-8 BOM

- [x] 1. Add red-before typed XML parser regression coverage for exactly-one, repeated, misplaced, and interior U+FEFF behavior while preserving malformed-XML rejection.
- [x] 2. Implement the shared strict XML document parsing seam in `ts-xsd` and use it in typed XML parsing.
- [x] 3. Reuse the central document parser in the narrow `ls-enho` evidence parser without routing it through typed schema parsing. Preserve existing ENHO BOM regression coverage.
- [x] 4. Run strict OpenSpec validation, focused/full package tests, typecheck, lint, build, formatting, whitespace validation, downstream checks, and static-analysis delta validation.
