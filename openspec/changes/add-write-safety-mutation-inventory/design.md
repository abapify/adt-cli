## Decision

Put the versioned inventory in `@abapify/adt-services` because that is the highest shared layer already consumed by both transport surfaces (`adt-cli` and `adt-mcp`) without creating a dependency cycle. The artifact is TypeScript data exported through the package index, not generated build output and not a runtime policy engine.

Use a checked source-backed manifest rather than pretending that reflection alone is complete:

- MCP mutation coverage is checked against actual `server.tool(...)` registration and the existing `MCP_TOOL_SCOPE_CATALOGUE` (`write`, `safe_execute`, and dynamic write actions).
- CLI coverage is checked against the actual Commander command tree for built-in commands. Heuristic terminal-command inspection catches new create/write/delete/activate/transport/execution-shaped commands that lack inventory coverage.
- Each entry carries evidence file and symbol references. Tests assert those files and symbols still exist.
- Read entries are sparse controls/baselines only; the inventory is not an exhaustive read catalogue.

## Risks / Trade-offs

- The manifest is manually curated but mechanically guarded. Exact closure is impossible in this slice because CLI command plugins are configuration-driven and low-level SDK/ADT callers can invoke arbitrary endpoints.
- Some operations are input-dependent (`checkin --dry-run`, `cts tree config --edit`, generic `fetch`, mixed-action `gcts_config`). The inventory records that fact but does not evaluate inputs; policy evaluation is a later phase.
- Risk class is the primary class for policy triage. `mutationKind`, relevance, side effects, and notes preserve detail that a single class cannot express.
- No runtime enforcement is added or altered in this slice.
