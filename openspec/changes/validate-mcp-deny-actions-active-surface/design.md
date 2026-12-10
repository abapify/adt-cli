# Design: active-surface deny-action validation

## Boundary

Active-surface validation is a production composition/startup contract. It is evaluated after the shared deny-action grammar has parsed and after the MCP static catalogue validation has established that the operation identity is catalogued. It is independent of runtime write-safety enforcement and discovery projection: those mechanisms continue to use exact operation identity and unchanged action matching.

The validation must fail closed before an MCP server or listener can serve requests. The error is configuration-authoring feedback, not a dispatch decision, so it must identify the original rule, the parsed operation, the active surface, and how to correct the configuration.

## Central membership seam

Add one central helper in `adt-mcp` that answers whether a catalogued operation is served by a resolved `McpToolSurface`:

- `facade` serves exactly the canonical facade operations `sap_admin`, `sap_read`, `sap_search`, `sap_navigate`, `sap_quality`, `sap_activate`, `sap_write`, and `sap_transport`;
- `full` serves non-facade fine-grained catalogue operations only;
- `both` serves the union.

All startup paths use this seam. No facade-name checks are scattered through policy or registration logic.

`gcts_config` is a fine-grained dynamic-action operation for membership purposes: it is registered by the fine-grained surface and is not one of the canonical facade tools. Facade-qualified action rules remain exact against their facade operation only.

## Composition behavior

Canonical `createMcpServer` resolves policy and tool surface once, validates the deny rules against that surface, and only then registers tools. Direct `registerTools` does the same before mutating the target server. HTTP listener startup resolves the same policy/surface pair once and validates before constructing the listener handler; sessions continue to pass the already resolved pair into canonical server construction. Revalidation in canonical construction is deterministic and idempotent rather than a conflicting second policy interpretation.

The low-level `writeSafetyServer` wrapper has no surface input and cannot know whether an embedding will register facade, fine-grained, both, or embedding-owned tools. It therefore must not invent a fake surface or perform active-surface validation. Supported production composition boundaries (`createMcpServer`, direct `registerTools`, and HTTP startup) own this validation. Documentation must direct embedders to those boundaries or to perform equivalent validation against their actual registry when intentionally composing the low-level wrapper themselves.

## Interaction with discovery projection

The prior discovery projection remains non-authoritative and exact. Because supported production composition now rejects unserved catalogued operations at startup, the projection no longer needs to treat such rules as a valid production configuration. Defensive projection behavior for malformed/partially composed low-level embeddings remains an implementation detail and does not define a supported production configuration contract.

## Evidence

Use static catalogue evidence and in-memory MCP registration/listener tests only. Tests must cover the exact boundary examples: `delete_object` is rejected for `facade`, `sap_write.delete_object` is rejected for `full`, both exact forms are accepted for `both`, and a valid control starts successfully. Cover canonical construction, direct registration, and HTTP listener startup where practical. No live SAP system is required or claimed.
