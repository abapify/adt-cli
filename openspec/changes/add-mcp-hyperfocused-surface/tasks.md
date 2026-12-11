## Implementation

- [x] Inspect existing tool-surface selection, facade dispatch, write-safety interception/projection, destination composition, and benchmark generation.
- [x] Add strict OpenSpec proposal/design/tasks/spec and validate it before implementation.
- [x] Add `hyperfocused` surface selection and a universal `sap` tool whose enum is mechanically derived from the canonical facade action matrix.
- [x] Export/reuse facade `execute*Action` dispatch functions and implement fully qualified canonicalization plus typed runtime dispatch without duplicating business logic.
- [x] Canonicalize universal invocation identity inside write-safety evaluation/runtime context and extend deny validation/projection for hyperfocused mode.
- [x] Reject destination/scoped composition fail-fast unless complete support exists.
- [x] Add tests for exact tools/list surface, matrix completeness, representative read/write/connect/disconnect dispatch, validation before I/O, classification/evidence, exact/prefix deny validation/projection/enforcement, and destination composition failure.
- [x] Update MCP operator/security/comparison documentation and regenerate benchmark artifacts through the existing generator/freshness path.
- [x] Run strict OpenSpec validation, formatting, adt-mcp tests/typecheck/lint/build, downstream checks when needed, generated freshness checks, and final format check.
