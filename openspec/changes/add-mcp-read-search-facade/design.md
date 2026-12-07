## Context

`adt-mcp` is a thin MCP adapter over shared services and typed clients. Its
registration path already composes destination admission, write-safety
interception, and scoped execution wrappers. The benchmark currently measures
the real default surface and compares it with benchmark-only facade descriptors.

The design must preserve those wrappers exactly. Facade registration therefore
uses the same `server.tool` registration pipeline as every existing tool; no
SDK private registry internals are used.

## Decisions

### Partial facade scope

Only `sap_read` and `sap_search` are production tools in this change. Their
actions are:

- `sap_read`: `source`, `object`, `object_structure`, `package_overview`,
  `system_info`
- `sap_search`: `objects`, `object_source`, `packages`

The remaining projected facade tools are benchmark/projections only.

### Shared operation implementations

The facade does not fork business logic. Existing fine-grained handlers are
refactored into reusable operation functions that return the established MCP
result shape. Fine-grained registrations and facade dispatch are thin adapters
around those same operations.

### Deterministic input validation

Each facade declares an exact action enum. Shared broad input fields are zod
schemas, and dispatch applies action-specific zod validation before resolving a
client or performing SAP I/O. Raw `objectUri`/`objectUris` public escape
hatches are explicit `never` fields and are rejected. Unknown actions fail zod
enum validation.

### Tool surface selection

The server resolves a `full | facade | both` surface at construction:

- `full` is the default and registers the existing fine-grained tools only.
- `facade` registers only the implemented facade tools.
- `both` registers the existing fine-grained tools plus facade tools.

Server options win over `MCP_TOOL_SURFACE`; invalid values throw during startup
or server construction. The HTTP CLI accepts `--tool-surface` because its
argument architecture already supports explicit string flags.

### Authorization and write safety

The facade action enums are mirrored exactly in `MCP_TOOL_SCOPE_CATALOGUE` as
`actionClasses` whose values are all `read`. Destination-mode tools/list
projection therefore validates the enum exactly and dispatches each action
through existing class, destination, and resource checks. Scoped-read execution
remains fail-closed for these mixed-action tools unless the existing scoped
machinery is deliberately extended in a later change.

Write-safety invocation metadata includes the facade action. Exact inventory
bindings classify these actions as read-only. This prevents strict MCP default
policy evaluation from failing closed merely because the public operation name
changed, without weakening write enforcement.

### Benchmark honesty

The benchmark measures:

1. the default production surface through `createMcpServer()`;
2. the implemented partial facade surface through
   `createMcpServer({ toolSurface: 'facade' })` and real `tools/list`; and
3. the remaining full facade as projection-only descriptor data.

The artifacts state that the full 8-tool facade is not implemented and that no
live SAP validation was performed.

## Risks / Trade-offs

- Broad facade input schemas are necessarily larger than one action's minimum
  input schema. Action-specific runtime validation keeps behavior deterministic,
  while the exact action enum remains machine-checkable in destination mode.
- `facade` mode is intentionally sparse because lifecycle and write tools are
  outside this slice. Documentation must not present it as a complete
  production replacement.
- Keeping default `full` mode unchanged means existing clients see no new tools
  unless operators opt in.
