## Context

The fine-grained MCP `delete_object` adapter inlined its typed-contract DELETE dispatch and performed an unused `initializeAdk(client)` process-global mutation. The opt-in `sap_write` facade needs the same deletion behavior as one explicit destructive write intent without duplicating the implementation.

## Decisions

### Layering

- `@abapify/adt-services` `services/object-deletion` owns the transport-agnostic mechanics: the static `Map`-based whitelisted typed-contract dispatch (`deleteAdtObjectTyped`) and the direct-by-URI DELETE primitive (`deleteAdtObjectByUri`). Both preserve the exact pre-extraction endpoint, casing (lowercase object names except DEVC verbatim), and `corrNr` behavior. Unsupported types are a no-op exactly as the pre-extraction dispatch behaved when no operation matched; type validation is the caller's responsibility through `isDeleteObjectType`.
- `packages/adt-mcp` `object-deletion-operations.ts` owns the MCP-shaped operation: uppercase normalization (adapter behavior), typed-vs-fallback dispatch, MCP-specific quickSearch URI resolution for the fallback, and the exact success projection. Keeping quickSearch resolution here avoids broadening the service scope with MCP-specific search semantics.
- Fine-grained `delete_object` and facade `sap_write`/`delete_object` are thin adapters over the shared operation. Client resolution, error prefixing, and result envelope stay adapter-owned so each surface keeps its established compatibility shape.

### Removed `initializeAdk` side effect

The legacy adapter called `initializeAdk(client)` even though no code in the delete path consults the ADK global context (the typed dispatch calls contract endpoints directly and the fallback calls `client.fetch`). The mutation is removed rather than carried into the shared service, where a process-global write would be unacceptable for a transport-agnostic library. Typed/direct DELETE behavior is provably unchanged because the mock-backed fine-grained integration and parity tests exercise the same endpoints before and after extraction.

### Explicit objectType on the facade

Fine-grained `delete_object` accepts an optional type hint and falls back to quickSearch resolution. The facade requires an explicit unpadded nonblank `objectType` because destructive object evidence must be explicit at the policy boundary; uppercase normalization remains adapter behavior so lowercase input stays accepted. The fallback path is preserved for types outside the typed whitelist (including unknown types), which is where quickSearch resolution still applies. Qualified subtype identifiers such as `FUGR/FF` are destructive-identity evidence, not merely hints: they bypass base-type zero-network resolution and must match both object name and exact subtype in quickSearch before any DELETE is issued. This closes the same-named base-object retargeting edge without changing ordinary unqualified fallback semantics.

### Write-safety binding

The facade action binds to the existing canonical identity `sap.repository.object.delete` (risk class `destructive_delete`) — the same identity the fine-grained delete tools and CLI object deletes bind to. No new identity is created. Because facade validation rejects every control flag (`activate`, `dryRun`, `releaseAll`, `recursive`) as irrelevant input, the input projection omits them for this action so rejected flags are never treated as effective operation input evidence.

### CLI parity honesty

Canonical CLI object delete (`adt class delete` etc.) uses the ADK lock/delete/unlock lifecycle with lock-handle correlation. The facade — exactly like fine-grained MCP `delete_object` — issues one typed DELETE with optional `corrNr` and no editor lock lifecycle. This pre-existing semantic difference is documented in the parity test evidence instead of being forced into a false equivalence; parity claims are limited to observable deletion outcome and lifecycle evidence actually visible in the mock.

## Risks

- No live SAP/BTP validation exists; all evidence is mock/fixture/unit. Typed DELETE endpoint coverage beyond CLAS relies on the pre-existing fine-grained integration tests, which the shared implementation passes unchanged.
