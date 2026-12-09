## Design

### Shared operation ownership

`session-control-operations.ts` owns the complete MCP session lifecycle behavior currently embedded in the fine-grained tools. `sap-connect.ts` and `sap-disconnect.ts` become registration adapters only. `sap-admin.ts` calls the same helpers after strict action-specific validation. This keeps one implementation for destination prewarm/release, explicit endpoint and multi-system resolution, verification, registry mutation, rollback-on-close, idempotency, output JSON, and error text.

The facade does not copy endpoint or registry logic. Dispatch remains explicit static `switch` branches; action names are never used as dynamic function or endpoint keys.

### Validation ordering

The public schema is necessarily a union because MCP exposes one input schema per tool. Action-specific validation is therefore a second, stricter runtime layer and executes before connection resolution, destination lease creation, client construction, or SAP I/O. It is intentionally stricter than fine-grained compatibility input handling: irrelevant or unknown fields are rejected instead of stripped. This facade hardening does not change behavior for inputs valid under the documented action-specific contract.

For `connect`, `baseUrl`/`systemId` mutual-exclusion remains in the shared operation path so facade and fine-grained surfaces preserve byte-compatible error semantics. For `disconnect`, connection-selection fields are rejected because they cannot select which legacy MCP session to close; only `destination` has meaning in shared-service destination mode.

### Write-safety and scope posture

Session bind/release mutates MCP server-side routing state and can release SAP locks/security sessions during cleanup. The inventory therefore remains truthful `local_state` write evidence. It is not reclassified as a repository read or write.

At the same time, session lifecycle is required transport control-plane infrastructure for read-only HTTP operation. The existing fine-grained initial-denial bypass is preserved and extended only when `operation === 'sap_admin'` and the exact action is `connect` or `disconnect`. `system_info`, `discovery`, unknown actions, and future mutating admin actions still flow through normal initial evaluation. The carveout exempts those exact lifecycle operations from denial only: when audit logging is configured, the MCP adapter records a bounded allowed local-state mutation decision from the exact inventory binding and fails closed if that audit event cannot be written.

Session rebinding fails closed across target identities. The registry stores an internal exact connect-target key (`baseUrl:<exact input>` or `systemId:<id>`) that is never serialized; exact same-target reconnects remain idempotent, while cross-mode or different-target reconnects require disconnect first. Because verification awaits SAP I/O, connect re-checks the registry after verification and then synchronously creates the session. There is no await between that second check and registration, so concurrent same-session connects cannot overwrite the winning session or lose its cleanup handler in the Node.js event loop.

Destination/scope classification treats exactly these lifecycle actions as read-class, matching fine-grained `sap_connect`/`sap_disconnect`. This is access classification for scoped/destination admission, not a statement that no local state changes. Unknown/unimplemented actions fail closed as write.

### CLI boundary

`connect` and `disconnect` manage MCP transport session state. There is no CLI session registry or equivalent operation, so this slice creates no CLI command and claims no CLI parity. Mock-backed HTTP integration tests compare fine-grained and facade MCP behavior instead.

### Evidence boundary

No live SAP/BTP system is available. Tests use in-process MCP SDK transports, the fixture mock ADT server, unit-level policy evaluation, and deterministic registration inspection. Documentation and benchmark artifacts state this boundary rather than implying live validation.
