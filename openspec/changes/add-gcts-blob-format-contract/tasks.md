# Tasks — Add the gCTS database-blob format contract

## 1. Evidence and specification

- [x] Inspect authenticated GitHub API evidence from `Rollingbasti/workbench-abap`, `ErVigue/gCTS_ABAP_DEMOS`, and `SAP-samples/s4hana-gcts-badi`.
- [x] Record exact object and nametab `.asx.json` paths plus the envelope boundary in the design.
- [x] Specify the distinction between AFF `<name>.<type>.json`, internal `.adt` metadata, and gCTS database-blob `.asx.json`.

## 2. Package contract implementation

- [x] Generate `packages/adt-plugin-gcts-blob` using the repository Nx library workflow.
- [x] Add a zod-backed `.asx.json` table-envelope parser with fail-closed contract errors.
- [x] Preserve unknown table names, envelope fields, and row fields without transformation.
- [x] Add conservative object-blob and nametab path parsers.
- [x] Add the `gcts-blob` FormatPlugin skeleton with an empty supported type list and explicit unsupported materialization.

## 3. Fixtures, tests, and documentation

- [x] Add reduced fixtures derived from real repository evidence with provenance/sanitization comments.
- [x] Test envelope parsing, malformed input failures, unknown-field preservation, path parsing, and plugin unsupported behavior.
- [x] Write user-facing package documentation that states this is a contract/reader slice only.
- [x] Document why `gcts-blob` is not wired into CLI import/export flows yet.

## 4. Validation

- [x] Run OpenSpec strict validation for this change.
- [x] Run focused Nx test, typecheck, lint, and build for `adt-plugin-gcts-blob`.
- [x] Run `bunx nx format:write` and `bunx nx format:check`.
