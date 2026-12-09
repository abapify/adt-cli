# Tasks

- [x] 1. Extract exact connect/disconnect behavior into shared MCP session-control operation helpers and convert fine-grained tools into thin adapters without behavior changes.
- [x] 2. Extend `sap_admin` to exactly `connect`, `disconnect`, `system_info`, `discovery` with explicit static dispatch and strict action-specific validation.
- [x] 3. Add exact write-safety inventory bindings, action-aware transport-control carveout, and destination/scope classification for the two session-control actions.
- [x] 4. Extend unit, registration, write-safety, scope, and mock-backed HTTP integration tests for fine-grained/facade lifecycle parity and validation ordering.
- [x] 5. Update benchmark/projection wording, regenerate benchmark artifacts and MCP docs through owning generators, and build the website.
- [x] 6. Run strict OpenSpec validation, focused tests, broader Nx verification, format write/check, and whitespace diff validation.
