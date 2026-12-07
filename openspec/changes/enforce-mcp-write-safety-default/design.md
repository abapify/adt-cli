## Decision

Enforcement lives at MCP tool registration/dispatch composition, not inside individual tool handlers. In non-destination mode a small proxy around `McpServer.tool` wraps every registered handler once. In destination mode the destination wrapper first performs trusted scope admission, then invokes the write-safety interception before scoped counters, one-shot grant consumption, or handler I/O. Either way a denied mutation cannot emit a SAP request, and write safety does not bypass the existing trusted access/scoped execution checks.

### Invocation adapter

The adapter is deliberately narrow and data-driven:

- surface is always `mcp`;
- operation is the exact registered MCP tool name;
- canonical action is supplied only for tools with action-specific inventory bindings (currently `gcts_config`); tool-local mode flags such as `update_source` `action=editMethod` are not mistaken for inventory actions;
- object, package, transport, `activate`, and `dryRun` context are copied only from exact public argument names — either the tool-specific adapter table (including the canonical nested ATC scope) or generic `objectType`/`objectName`/`packageName`/transport fields when those are the tool's actual schema;
- `activate_object` batch mode evaluates every object in the exact `objects` array that the handler will activate, because reducing a batch to fallback single-object arguments would bypass object scope restrictions;
- `clone_object` policy evaluation uses the same source-type normalization as the runtime implementation (uppercase base type before any `/` qualifier), while also checking the exact qualified spelling fail-closed so explicit qualified denies are honored;
- `run_abap` exposes its real lifecycle risks: activation is unconditional, while destructive deletion is input-dependent on the exact `keepClass` flag and defaults to cleanup-enabled when omitted;
- multi-transport flow operations evaluate every exact `transports` array entry rather than dropping required transport context;
- no unknown-read heuristic is used for inventoried tools.

Inventory lookup is exact, with one explicit MCP transport control-plane carve-out: `sap_connect` and `sap_disconnect` remain available in read-only mode because they are required to establish and clean up read-only HTTP sessions. They do not write repository content; `sap_disconnect` cleanup can only release session resources. `changeset_*` remains write-gated because it exists only to batch mutations. Because the read inventory is intentionally sparse, a catalogued MCP `read` operation with no exact inventory row is allowed on the basis of the existing MCP scope catalogue in the default unknown-operation mode. Unknown non-read operations are still evaluated and fail closed. Strict `unknownOperations=deny` mode does not use that compatibility bypass and therefore may deny sparse uninventoryed reads as well. Dynamic/high-risk operations such as `run_abap`, `call_rfc`, `atc_run`, and `run_unit_tests` use their exact inventory entries and retain their inventoried external/input-dependent risk class. For `run_abap`, activation is an inherent binding-level capability and deletion is derived from `keepClass`: cleanup-enabled execution requires the destructive-delete gate, while `keepClass=true` does not.

### Configuration

`createMcpServer` accepts an optional `writeSafetyPolicy` for embeddings/tests; direct `registerTools` composition accepts the same optional policy. When omitted, policy is loaded once per server/registration from process environment using existing MCP configuration conventions:

- `MCP_WRITE_SAFETY_ALLOW_WRITES` — explicit general write opt-in, default false;
- `MCP_WRITE_SAFETY_READ_ONLY` — explicit read-only kill switch, default the inverse of the write opt-in;
- `MCP_WRITE_SAFETY_ALLOW_ACTIVATION`, `MCP_WRITE_SAFETY_ALLOW_TRANSPORT_MUTATION`, `MCP_WRITE_SAFETY_ALLOW_DESTRUCTIVE_DELETE`, `MCP_WRITE_SAFETY_ALLOW_EXTERNAL_SIDE_EFFECTS` — independent high-risk gates, default false;
- `MCP_WRITE_SAFETY_ALLOW_OBJECT_TYPES`, `MCP_WRITE_SAFETY_DENY_OBJECT_TYPES`, `MCP_WRITE_SAFETY_ALLOW_PACKAGE_PATTERNS`, `MCP_WRITE_SAFETY_DENY_PACKAGE_PATTERNS`, `MCP_WRITE_SAFETY_ALLOW_TRANSPORTS`, `MCP_WRITE_SAFETY_DENY_TRANSPORTS` — comma-separated exact/pattern scopes;
- `MCP_WRITE_SAFETY_UNKNOWN_OPERATIONS` — `deny-unless-read-shaped` or `deny`.

Boolean parsing is strict. Invalid booleans, invalid unknown-operation values, malformed policy data, and the contradictory combination `ALLOW_WRITES=true` with `READ_ONLY=true` fail server startup loudly. No parallel credential/configuration system is introduced.

`MCP_WRITE_SAFETY_ALLOW_WRITES=1` enables ordinary writes but does not imply activation, transport mutation, destructive delete, or external effects. Those controls remain additional evaluator gates. This intentionally means some workflows need multiple explicit opt-ins.

### Denial shape

Denied calls return MCP error content before the original handler. The JSON payload contains an `error.code` equal to the stable shared evaluator reason code, a human-readable message, and a small `writeSafety` object containing policy version, operation, decision, reason, effective risk classes, and unknown/input-dependent metadata. Tool arguments, object names, package names, transport numbers, connection values, and credentials are not echoed. The payload is JSON text because that is the established MCP tool result convention in this package.

## Deferred controls

No CLI/REST/TUI enforcement is wired in this slice. No new config-file schema is introduced; environment variables are sufficient for the current MCP deployment surface. Per-request/per-principal write policy remains deployment-owned authz machinery and is not replaced by this static server posture. More precise package derivation for batch operations remains bounded by the exact adapter table and fails closed when a configured positive scope cannot be evaluated.

## Risks / Trade-offs

- SAP session bind/release is explicitly treated as MCP transport control-plane infrastructure so read-only HTTP sessions remain usable. Changeset lifecycle tools are not included in that carve-out and remain write-gated.
- The existing scope catalogue is a classification of MCP tools, not proof of runtime behavior. It is used only to preserve sparse uninventoryed reads; every exact inventory row is evaluated.
- Legacy tests that exercise writes run with an explicit test write policy. They do not represent the new default posture.
