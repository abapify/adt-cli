# Design: MCP deny-action discovery projection

## Projection boundary

`tools/list` is a discovery projection of the static write-safety policy resolved when the MCP server/embedding composition is constructed. It is not enforcement and never mutates the registered handler, runtime policy, or direct-call input validation semantics. A direct call to a hidden tool or a call using a pruned action still reaches the existing write-safety interception path and returns `WRITE_SAFETY_ACTION_DENIED` when the exact deny rule matches.

The projection is deterministic and side-effect free. It parses each configured rule once with the existing exported `parseWriteSafetyDenyAction` grammar from `@abapify/adt-services`; MCP does not duplicate the grammar or introduce regular-expression matching. Rules that cannot apply to a registered/served tool are defensive projection no-ops only in low-level custom composition. Normal MCP startup catalogue validation remains the fail-fast authority for typo-shaped configuration, and supported production composition additionally fails closed for catalogued operations unserved by the active surface; this defensive no-op only prevents malformed or partially composed embedded registries from crashing discovery.

## Generic deny projection helper

Add a small pure MCP adapter helper that, given a tool name, serialized JSON input schema, and parsed deny matchers, returns either the original entry, an entry with a filtered `properties.action.enum`, or omission. Ordering of surviving enum entries is exactly the original schema/catalogue order.

Semantics are identity-exact:

- an operation-only rule for a static fine-grained operation omits that fine-grained tool when registered;
- an operation-only rule for a dynamic tool omits the whole dynamic tool because it denies every action form;
- an exact action rule removes only that action;
- an action-prefix rule removes matching actions only;
- action-qualified rules are no-ops for static tools and unknown/unregistered names;
- facade and fine-grained identities remain distinct (`sap_write.delete_object` does not hide fine-grained `delete_object`; `delete_object` hides only fine-grained `delete_object`);
- `gcts_config` uses the same dynamic-action path as facade tools, with no special casing.

Empty `denyActions` is a structural identity case: projected entries remain equivalent to the pre-existing serialized discovery entries, including property ordering in the projected schema object.

## Composition

Destination mode already records registration-time tool-list entries and projects dynamic action enums for access classes and signed safe-execute policies. Extract/reuse that schema inspection seam rather than implementing a second parser of action enums. The write-safety projection composes after the existing access/class/safe-execute filtering and does not replace any destination admission, counters, one-shot grants, frozen-source behavior, or safe-execute filtering. In particular a hidden direct call remains registered even when omitted from list output.

Non-destination mode currently relies on the SDK's default list handling. The write-safety server wrapper tracks registered-tool references as a fallback, while the installed list handler mirrors the SDK's live registered-tool inventory when available. Because the MCP SDK exposes no public read-side inventory, that compatibility seam is isolated in one adapter function rather than distributed through policy logic. This preserves embedding-owned tools registered outside the ADT wrapper in direct composition; they remain visible and unchanged because they were never part of ADT write-safety enforcement. Deny projection is applied only when the live `RegisteredTool` object is identical to the object observed through the ADT wrapper, so even a same-named embedding-owned tool remains outside discovery pruning and enforcement. Nested or repeated write-safety wrapper composition fails fast instead of silently forking policy/discovery behavior. Canonical `createMcpServer` and direct `registerTools` composition install the projection explicitly after registration; as a defense for direct embeddings that compose `writeSafetyServer` themselves, the wrapper also installs it at the normal `connect` serving boundary if it was not already installed. The wrapper composition order is explicit: tracking must observe the registered tool after the handler wrap, while enforcement wrapping must remain unchanged. Public registration order is preserved by iterating the same insertion-ordered inventory shape used by the SDK list handler.

If install order is wrong or a projection is installed without its inventory, construction fails loudly for that composition error. This is distinct from unknown policy rules, which are startup validation failures before serving in the supported production composition. The deny rules are copied and parsed once when the projection is installed, so later mutation of an embedding-owned array cannot become per-request policy pruning.

## Evidence

All evidence is in-memory/mock-only. Unit tests cover the pure helper semantics. Integration tests use real MCP `Client`/`InMemoryTransport` or existing harnesses to assert actual `tools/list` output in facade, explicit full/both, and destination-mode compositions. Direct-call regression tests prove hidden invocations still return `WRITE_SAFETY_ACTION_DENIED`.
