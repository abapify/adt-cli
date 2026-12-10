# Validate MCP deny actions against the active tool surface

## Why

MCP deny-action rules are security configuration. A rule that names a catalogued operation absent from the selected `MCP_TOOL_SURFACE` currently starts successfully and merely has no discovery projection effect in some compositions. That makes a production operator believe an operation is denied when the selected surface cannot even serve the exact identity being configured. Strict fail-closed startup validation is safer and makes configuration errors actionable.

## What Changes

- Add one central MCP surface-membership validation seam for `denyActions`, reusing the existing shared deny-action parser and static MCP catalogue validation.
- Validate exact operation identity against the resolved active surface before serving in canonical `createMcpServer`, direct `registerTools` composition, and HTTP listener startup.
- Define membership exactly: `full` serves fine-grained identities only, `facade` serves the canonical facade identities only, and `both` serves both sets.
- Keep grammar, action-qualified validation, write-safety enforcement, tools/list projection, destination/scoped execution, and facade/fine-grained exact identity semantics unchanged once the operation itself is served.
- Document that low-level direct `writeSafetyServer` composition has no tool-surface parameter; active-surface validation belongs to supported production registration/server composition boundaries rather than to a fabricated low-level surface.
- Correct operator/security/deployment documentation that currently describes absent-surface rules as discovery no-ops in a way that implies production configurations may contain them.

## Impact

- Affected specs: `write-safety`
- Affected code: `packages/adt-mcp` surface validation and composition startup paths only.
- Affected docs: MCP README, deployment documentation, website security documentation, and package agent/operator notes where they describe write-safety composition boundaries.
- No live SAP validation is performed or claimed; evidence is static, in-memory, and mock-only.
- Explicit non-goals: changing deny-action grammar, matching/enforcement precedence, per-request dynamic policy behavior, hyperfocused mode, destination authorization, scoped execution semantics, safe-execute semantics, generated tool artifacts, CLI write-safety behavior, release/publish workflows.
