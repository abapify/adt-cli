## Context

Fine-grained MCP `clone_object` already implements the desired product behavior, but the mechanics are embedded in the MCP adapter. The facade needs exactly the same behavior as one request-scoped write intent without duplicating logic. No canonical CLI clone command exists, so this slice cannot claim CLI parity and must not create a CLI command.

## Decisions

### Layering

- `@abapify/adt-services` `services/object-clone` owns transport-agnostic clone mechanics: the static `PROG`/`CLAS`/`INTF` guard, typed source reads, clone-specific deterministic URI construction, metadata description fallback, shell creation through shared `createAdtObject`, and lock/PUT/unlock source copy. The URI mapping is intentionally clone-specific; moving the general MCP object URI resolver would broaden scope beyond this slice.
- `packages/adt-mcp` `clone-object-operations.ts` owns the MCP-shaped operation: adapter normalization, unsupported-type compatibility projection, and exact success JSON. Client resolution and adapter error prefixes remain in the transport adapters.
- Fine-grained `clone_object` and facade `sap_write`/`clone_object` are thin adapters over the shared operation. This keeps output parity exact and prevents behavior forks.

### Validation and unsupported types

Facade validation is strict before client resolution. Shape validation catches missing, blank, padded, cross-action, unknown, raw URI, raw `dryRun`, and activation/control fields. The normalized base type is checked before client resolution; unsupported input returns the exact fine-grained compatibility text rather than a generic validation wrapper. Lowercase and qualified aliases remain accepted because uppercase plus base-type normalization is adapter behavior.

### No activation and no rollback

The existing fine-grained adapter does not activate clones and does not delete the target shell when source copy fails. The service preserves that behavior exactly. Documentation comments that once implied activation are corrected rather than changing runtime behavior.

### Write-safety evidence

The facade binds to existing canonical identity `sap.repository.object.clone` and does not duplicate it. Because facade clone input uses clone-specific fields, action-specific invocation evidence maps normalized `sourceObjectType` to type evidence, `targetObjectName` to object evidence, `targetPackage` to package evidence, and `transport` to transport evidence. Runtime alias evaluation keeps both exact qualified input and normalized runtime base type fail-closed, matching the existing fine-grained policy behavior. Control flags rejected by validation are omitted from input evidence for this action.

## Risks

- No live SAP/BTP validation exists; all evidence is mock/fixture/unit/static.
- Mock metadata responses may not represent every real SAP JSON metadata shape, so description fallback is covered with structural unit doubles rather than claimed live behavior.
