# @abapify/adt-mcp

[![npm](https://img.shields.io/npm/v/%40abapify%2Fadt-mcp)](https://www.npmjs.com/package/@abapify/adt-mcp)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/abapify/adt-cli/blob/main/LICENSE)

MCP server for SAP ADT operations – exposes adt-cli features as MCP tools.

## Install

```bash
npm install -g @abapify/adt-mcp
```

## Usage

For VS Code (`.vscode/mcp.json`):

```json
{
  "servers": {
    "adt": {
      "type": "stdio",
      "command": "npx",
      "args": ["@abapify/adt-mcp"]
    }
  }
}
```

For Claude Desktop / Cursor / Windsurf (`mcpServers` format):

```json
{
  "mcpServers": {
    "adt": {
      "command": "npx",
      "args": ["@abapify/adt-mcp"]
    }
  }
}
```

For a shared, session-aware server run `adt-mcp-http` (Streamable HTTP). See [MCP setup](https://adt-cli.netlify.app/getting-started/mcp-setup) for client-specific configuration details.

## Write safety

The server starts in a read-only-safe posture. Read tools work normally, while repository/transport/activation/destructive/external-side-effect mutations are denied before their handler or any SAP request runs. `sap_connect` and `sap_disconnect` remain available as HTTP transport control-plane operations needed to establish and clean up read-only sessions; stateful mutation batching through `changeset_*` remains write-gated.

Enable ordinary writes explicitly with the existing environment configuration convention:

```json
{
  "mcpServers": {
    "adt": {
      "command": "npx",
      "args": ["@abapify/adt-mcp"],
      "env": { "MCP_WRITE_SAFETY_ALLOW_WRITES": "1" }
    }
  }
}
```

`MCP_WRITE_SAFETY_ALLOW_WRITES=1` is the general write opt-in. High-risk operation classes still need their own explicit gates. For example, `run_abap` needs external-side-effects plus activation, and also destructive-delete unless `keepClass=true` is passed:

- `MCP_WRITE_SAFETY_ALLOW_ACTIVATION=1`
- `MCP_WRITE_SAFETY_ALLOW_TRANSPORT_MUTATION=1`
- `MCP_WRITE_SAFETY_ALLOW_DESTRUCTIVE_DELETE=1`
- `MCP_WRITE_SAFETY_ALLOW_EXTERNAL_SIDE_EFFECTS=1`

Optional scope restrictions are available as comma-separated environment lists: `MCP_WRITE_SAFETY_ALLOW_OBJECT_TYPES`, `MCP_WRITE_SAFETY_DENY_OBJECT_TYPES`, `MCP_WRITE_SAFETY_ALLOW_PACKAGE_PATTERNS`, `MCP_WRITE_SAFETY_DENY_PACKAGE_PATTERNS`, `MCP_WRITE_SAFETY_ALLOW_TRANSPORTS`, and `MCP_WRITE_SAFETY_DENY_TRANSPORTS`. When those restrictions are configured, operations whose affected object or package scope is knowable only after dispatch fail closed instead of treating a root package or type hint as proof of every affected object. Transport scopes are hierarchy-aware: the input task selector is evaluated before dispatch, and if SAP lock correlation returns a different parent request, the effective `corrNr` on the mutation request is evaluated again before that request is sent; distinct child and parent identities must both be admissible. Lock acquisition may be required for that discovery and is not side-effect-free, but the repository mutation is still denied before dispatch and existing cleanup releases the lock. The enforcement boundary is the shared ADT HTTP adapter for mutation requests carrying `corrNr`; mutations outside that adapter, correlations outside `corrNr`, or embedding-supplied client implementations that do not use the shared client/adapter are outside this enforcement slice. `MCP_WRITE_SAFETY_READ_ONLY=1` is an explicit kill switch, and `MCP_WRITE_SAFETY_UNKNOWN_OPERATIONS=deny` selects the strict unknown-operation mode; because the shared read inventory is intentionally sparse, that strict mode can also deny catalogued reads that have no exact inventory row. Invalid values fail server startup; denials return a stable `WRITE_SAFETY_*` reason code without echoing credentials or tool input values.

## Features

- ABAP read/write, activation, ATC, ABAP Unit, and transports as MCP tools
- Same service layer as `adt`; MCP adds a read-only-safe transport default
- stdio (`adt-mcp`) and Streamable HTTP (`adt-mcp-http`) transports

## MCP ergonomics benchmark

The package includes a deterministic offline benchmark that inspects the real registered MCP tool surface through the MCP SDK without contacting SAP. It measures exact tool count, compact serialized `tools/list` bytes/characters, input-schema bytes/characters, canonical scripted task round trips, and an explicitly approximate characters-per-token heuristic. It also compares those measurements with a **projection-only** model of the proposed intent-based facade; the facade tools are not registered or implemented as production behavior.

Generated artifacts live in `packages/adt-mcp/benchmark/generated/`:

- [`mcp-ergonomics-benchmark.json`](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/benchmark/generated/mcp-ergonomics-benchmark.json) — machine-readable artifact
- [`mcp-ergonomics-benchmark.md`](https://github.com/abapify/adt-cli/blob/main/packages/adt-mcp/benchmark/generated/mcp-ergonomics-benchmark.md) — human-readable report suitable for docs publication

From the repository root:

```bash
# Regenerate both artifacts
bunx nx run adt-mcp:mcp-ergonomics:update --skip-nx-cache

# Fail if the committed artifacts no longer match the real tool surface
bunx nx run adt-mcp:mcp-ergonomics:check --skip-nx-cache
```

Evidence boundaries are part of the artifact: no live SAP validation is performed, scripted round trips do not measure real LLM success, and tool-selection error rate is not inferred from static heuristics.

## Documentation

**[adt-cli.netlify.app/mcp/overview](https://adt-cli.netlify.app/mcp/overview)**

---

Part of [**abapify**](https://github.com/abapify/adt-cli) — open, typed tooling for SAP ABAP Development Tools (ADT): CLI, MCP server, and SDK.
