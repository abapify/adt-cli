---
title: MCP Setup
sidebar_position: 4
description: Wire the adt-mcp server into Claude Code, Cursor, VS Code, and generic MCP clients.
---

# MCP Setup

`@abapify/adt-mcp` is a [Model Context Protocol](https://modelcontextprotocol.io/) server that exposes the same typed contracts as the CLI to any MCP-aware AI client.

- **stdio mode (`adt-mcp`)** is stateless and carries SAP connection parameters per tool call.
- **Streamable HTTP mode (`adt-mcp-http`)** is session-scoped and uses the exact `sap_admin` actions `connect` / `disconnect` in the default facade surface — or fine-grained `sap_connect` / `sap_disconnect` in the explicit `full`/`both` surfaces — with `Mcp-Session-Id`.

See the [MCP overview](../mcp/overview.md) for architecture, or jump straight to the canonical [tool reference](../mcp/tools/sap_read.md).

## Install

```bash
# Global install (recommended for IDE integration)
npm install -g @abapify/adt-mcp

# Or run on demand with npx / bunx — no install required
npx -y @abapify/adt-mcp
bunx @abapify/adt-mcp
```

Verify it starts and speaks MCP:

```bash
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"smoke","version":"1"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' |
  npx -y @abapify/adt-mcp
```

You should see a JSON-RPC response listing the canonical facade tools (`sap_admin`, `sap_read`, `sap_search`, `sap_navigate`, `sap_quality`, `sap_activate`, `sap_write`, `sap_transport`).

The default production surface is the intent-based facade. `hyperfocused` is a separate explicit opt-in surface that advertises only the universal `sap` tool; its compact discovery schema trades action-specific schema guidance for lower discovery cost while retaining canonical typed runtime validation and write-safety identity. Destination/scoped execution is unsupported for hyperfocused in this slice. The fine-grained tools (`discovery`, `get_object`, `activate_object`, `cts_list_transports`, …) are the advanced surface: set `MCP_TOOL_SURFACE=full` in the server environment (or pass `--tool-surface full` to `adt-mcp-http`) to expose only fine-grained tools, or `both` for fine-grained plus facade during migration. Explicit server options win over the environment; invalid values fail startup. No fine-grained capability is removed — this is a pre-1.0 default-surface migration, and clients that rely on fine-grained tool names must opt in explicitly.

## Credentials model

### stdio (`adt-mcp`)

`adt-mcp` stdio mode does **not** persist session state between calls. Each tool invocation accepts connection parameters:

| Field      | Required | Example                         |
| ---------- | -------- | ------------------------------- |
| `baseUrl`  | ✓        | `https://sap.example.com:44300` |
| `username` | ✓        | `DEVELOPER`                     |
| `password` | ✓        | `...`                           |
| `client`   | optional | `100`                           |
| `language` | optional | `EN`                            |

Most MCP clients let you pin default values via `env` so the AI doesn't have to repeat them.

### Streamable HTTP (`adt-mcp-http`)

In HTTP mode, clients should:

1. initialize and retain `Mcp-Session-Id`
2. call `sap_admin` action `connect` once in the default facade surface (or fine-grained `sap_connect` in `full`/`both`) with explicit credentials, multi-system config, or local `~/.adt/sessions/<systemId>.json` fallback
3. run regular tools without re-sending credentials
4. call `sap_admin` action `disconnect` (or fine-grained `sap_disconnect` in `full`/`both`) or close the session

See the full deployment guide: [Deploying the adt-mcp HTTP server](https://github.com/abapify/adt-cli/blob/main/docs/deployment/mcp-http.md).

:::warning
Credentials live in plain text inside the MCP client's config file. Use a service account with the minimum authorizations needed, not your personal user.
:::

## Claude Code

```bash
claude mcp add adt -- npx -y @abapify/adt-mcp
```

Or edit `~/.claude/mcp_servers.json` manually:

```json
{
  "mcpServers": {
    "adt": {
      "command": "npx",
      "args": ["-y", "@abapify/adt-mcp"],
      "env": {
        "ADT_BASE_URL": "https://sap.example.com:44300",
        "ADT_USERNAME": "DEVELOPER",
        "ADT_PASSWORD": "...",
        "ADT_CLIENT": "100"
      }
    }
  }
}
```

Restart Claude Code. You should see `adt` in the MCP panel with the canonical facade tools listed.

## Claude Desktop

Edit `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%/Claude/claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "adt": {
      "command": "npx",
      "args": ["-y", "@abapify/adt-mcp"]
    }
  }
}
```

## Cursor

Add to `~/.cursor/mcp.json` (or the workspace-level `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "adt": {
      "command": "npx",
      "args": ["-y", "@abapify/adt-mcp"],
      "env": {
        "ADT_BASE_URL": "https://sap.example.com:44300",
        "ADT_USERNAME": "DEVELOPER",
        "ADT_PASSWORD": "...",
        "ADT_CLIENT": "100"
      }
    }
  }
}
```

Reload the Cursor window; the ADT tools appear in the chat tool picker.

## VS Code (GitHub Copilot Chat)

With the MCP-enabled Copilot Chat preview, edit `.vscode/mcp.json` in the workspace:

```json
{
  "servers": {
    "adt": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@abapify/adt-mcp"]
    }
  }
}
```

Or add to user settings (`settings.json`) under `"chat.mcp.servers"`.

## Generic JSON-RPC client

Any client that can spawn a process and exchange JSON-RPC messages on stdio works. Minimal smoke test:

```bash
npx -y @abapify/adt-mcp
```

Then send:

```json
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"smoke","version":"1"}}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":2,"method":"tools/list"}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"sap_admin","arguments":{"action":"discovery","baseUrl":"https://sap.example.com","username":"DEVELOPER","password":"...","client":"100"}}}
```

## Running from source

Cloning the monorepo and pointing the client at the built binary is useful when tracking `main`:

```json
{
  "mcpServers": {
    "adt": {
      "command": "node",
      "args": ["/absolute/path/adt-cli/packages/adt-mcp/dist/bin/adt-mcp.mjs"]
    }
  }
}
```

Rebuild with `bunx nx build adt-mcp` after each pull.

## First AI prompts to try

Once the server is connected, ask your assistant things like:

- "Use `sap_admin` with action `discovery` against my DEV system and summarize the collections."
- "Read `ZCL_MY_CLASS` with `sap_read` and explain the public interface."
- "List my open transports with `sap_transport`."
- "Run ATC on package `$TMP` using `sap_quality` action `atc_run` and report only priority 1–2 findings."
- "Run `sap_quality` action `syntax_check` on the current class source and tell me what to fix."

## Troubleshooting

### Tool calls return 401 / 403

The env vars are missing or wrong. MCP clients don't always surface `stderr`; run the server manually (`npx -y @abapify/adt-mcp`) to see errors.

### `spawn npx ENOENT`

The client can't find `npx` on `PATH`. Use the absolute path (`/usr/local/bin/npx`) or install the CLI globally and call `adt-mcp` directly.

### Tools list is empty

The client connected but hasn't initialized. Restart the client; ensure the server's stdout is not being intercepted by a wrapper script.

## Next steps

- Browse the [full MCP tool reference](../mcp/overview.md).
- Compare tool semantics with the [CLI overview](../cli/overview.md).
- [Take the 10-minute quick tour](./quick-tour.md) to see the end-to-end flow.
