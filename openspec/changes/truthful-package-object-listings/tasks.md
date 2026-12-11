## Implementation

- [x] Implement and unit-test the shared bounded package-object listing service in `adt-services`.
- [x] Rewire `get_package`/`package_overview` and `list_package_objects` to the shared service; add MCP regression/integration coverage for complete, truncated, unknown, facade parity, and validation cases.
- [x] Update MCP generated-reference hand-written output sections through the docs generation workflow; refresh benchmark artifacts only if tool schemas change.
- [x] Run strict OpenSpec validation, affected package tests/typecheck/lint/build, freshness checks, formatting, and diff checks.
