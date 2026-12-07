## 1. Evidence model and collection

- [x] 1.1 Add regression tests for the compatibility model, row universe, conservative surface classification, AFF evidence separation, and REST/TUI boundaries.
- [x] 1.2 Implement evidence collection and generation in `tools/docs-gen`, including machine-readable capability metadata, canonical digest, JSON artifact, and Markdown rendering.
- [x] 1.3 Reuse or invoke the existing AFF coverage machinery without counting file-format round-trips as ADT lifecycle support.

## 2. Website publication

- [x] 2.1 Generate `website/static/compatibility-matrix.json` and `website/docs/compatibility.md`.
- [x] 2.2 Add the page to sidebar navigation and relevant introduction/proof links without overclaiming.

## 3. Verification

- [x] 3.1 Run docs generation and `docs-gen:docs:check` freshness validation.
- [x] 3.2 Run strict OpenSpec validation for this change.
- [x] 3.3 Run affected package tests, typecheck, lint, build, website build, formatting, whitespace checks, and available static-analysis checks with `--skip-nx-cache`.
