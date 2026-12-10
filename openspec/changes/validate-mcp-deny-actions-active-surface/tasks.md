## Implementation

- [x] Inspect existing deny-action parser/catalogue validation, surface registration, canonical server construction, direct registration, HTTP startup, tests, and operator documentation.
- [x] Add a central MCP tool-surface membership seam using the canonical facade operation set and the static MCP catalogue.
- [x] Validate denyActions against the resolved active surface in canonical `createMcpServer` and direct `registerTools` before registration/serving.
- [x] Validate the resolved policy/surface pair at HTTP listener startup before serving, consistently with canonical session construction.
- [x] Add regression tests for facade/full/both acceptance and rejection, exact `delete_object` and `sap_write.delete_object` boundaries, direct registration, canonical construction, HTTP startup, action-qualified behavior, and valid startup controls.
- [x] Update operator/security/deployment documentation and composition-boundary notes; do not hand-edit generated MCP tool artifacts.
- [x] Run strict OpenSpec validation, focused tests, package tests/typecheck/lint/build, generated-docs freshness when applicable, website build when website docs change, formatting, and diff checks.
