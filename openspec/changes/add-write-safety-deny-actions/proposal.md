# Add write-safety deny-actions enforcement

## Why

Operators can enable broad write/read-only/risk gates, but cannot explicitly deny one exact surface operation or dynamic action. ARC-1-style exact deny rules are needed for high-risk operations such as `sap_write.delete_object` without disabling an entire surface or risk class.

## What Changes

- Add optional `denyActions` to the shared write-safety policy contract, defaulting to an empty list.
- Evaluate exact operation/action deny rules before every read or allow shortcut, including unknown read-shaped operations, scope allows, high-risk gates, and the MCP transport-control session lifecycle carveout.
- Validate malformed deny rules fail-closed during policy resolution/startup; do not silently ignore typo-shaped security configuration.
- Wire `MCP_WRITE_SAFETY_DENY_ACTIONS`, `ADT_WRITE_SAFETY_DENY_ACTIONS`, and CLI `writeSafety.denyActions` configuration with the existing comma-separated and env-over-file semantics.
- Validate MCP rules against the static tool/action catalogue so operation and action typos fail at startup where the catalogue can prove them invalid.
- Document the exact grammar, precedence, configuration surfaces, and the boundary that this slice is enforcement only.

## Impact

- Affected specs: `write-safety`
- Affected code: `packages/adt-services`, `packages/adt-mcp`, `packages/adt-cli`, operator/security documentation.
- No live SAP behavior is validated or claimed.
- Explicit non-goal: advertised input schemas and `tools/list` pruning/hyperfocused mode are unchanged in this slice; no ARC-1 parity closure is claimed.
