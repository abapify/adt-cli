## Implementation

- [x] Inspect the scanner-origin TLS path logic, supported deployment examples, existing tests, and trust-boundary evidence.
- [x] Remove the no-op root-containment/traversal-check logic and implement ordinary trusted-operator path resolution.
- [x] Make the static-scanner suppression concrete at the trusted file-read seam or remove it if a structural seam makes it unnecessary.
- [x] Add regression tests proving absolute paths, deliberate parent-relative paths, missing/unreadable or malformed material failure before listener allocation, and unchanged inline-content precedence.
- [x] Update MCP deployment and website security documentation to state the trusted-operator filesystem boundary without overclaiming sandboxing.
- [x] Run strict OpenSpec validation, focused adt-mcp tests, typecheck, lint, and formatting; record exact local/mock-only evidence.
