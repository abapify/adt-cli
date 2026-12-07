## Why

The shared write-safety inventory and evaluator are now available, but the MCP server still exposes mutating tools without a transport-level default deny boundary. MCP is commonly embedded in agents and remote servers, so the safe posture must be enforced before a tool handler can create an ADT client or issue a SAP request.

## What Changes

- Wrap MCP tool registration with a narrow write-safety invocation adapter using exact `(surface, operation, action)` inventory bindings.
- Deny inventoried mutating MCP invocations before the registered handler runs when the safe default policy does not allow them.
- Preserve catalogued read-only MCP tools even when the intentionally sparse write-safety inventory has no read control row for them.
- Add environment-based MCP operator configuration using existing `MCP_*` conventions. `MCP_WRITE_SAFETY_ALLOW_WRITES=1` is the explicit general write opt-in; separate high-risk gates remain explicit.
- Return structured MCP error content with a stable write-safety reason code and no tool argument or credential echo.
- Keep this slice MCP-only; CLI, REST, SDK, and TUI runtime enforcement remain unchanged.

## Impact

- Affected specs: `write-safety`
- Affected code: `packages/adt-mcp`; no shared evaluator contract change.
- Default behavior changes for MCP callers: mutating tools are denied unless writes are explicitly enabled. Read tools continue to run.
- `sap_connect`/`sap_disconnect` remain available as explicit HTTP transport control-plane operations so read-only sessions can be established and cleaned up. Changeset lifecycle tools remain inventoried state mutations and are write-gated; operators that intentionally use stateful mutation batching must opt in.
