## Why

The benchmarked end-state write facade models object cloning as one explicit write intent, `sap_write(clone_object)`. The production facade previously left that action projection-only while fine-grained MCP `clone_object` inlined reusable clone mechanics in the transport adapter. The facade needs exactly the same behavior without forking normalization, source reads, shell creation, URI construction, lock/source-copy semantics, or output shape.

## What Changes

- Extract object-clone mechanics from the fine-grained MCP adapter into transport-agnostic `@abapify/adt-services` (`services/object-clone`): a static supported-type guard for exactly `PROG`, `CLAS`, `INTF`; typed source reads for exactly those types; clone-specific deterministic object URI construction for exactly those types; metadata-description fallback behavior; target shell creation through shared `createAdtObject`; and lock/PUT/unlock source-copy mechanics with unchanged `corrNr`/lock correlation. Dispatch remains static and data-driven, with no arbitrary dynamic dispatch and no process-global mutation. The deterministic resolver is clone-specific rather than moving the broader MCP URI resolver, because moving the general resolver would broaden this slice beyond clone behavior.
- Add a shared MCP operation helper (`executeCloneObjectOperation`) owning adapter normalization (uppercase source/target names and uppercase plus base-type normalization of `sourceObjectType`) and the exact fine-grained success projection. Fine-grained `clone_object` remains a thin adapter with unchanged output shape `{ status: 'cloned', sourceObject: { name, type }, targetObject: { name, type, description, uri } }`, unchanged unsupported-type text, unchanged `Clone object failed:` error prefix, unchanged no-activation behavior, and unchanged no-rollback behavior.
- Implement exactly `sap_write` action `clone_object` as one request-scoped operation: strict validation first, one client resolution, then the exact shared clone behavior. The action enum becomes exactly `create_object_with_source`, `update_source`, `edit_method`, `delete_object`, `clone_object`, `checkin_dry_run`, `checkin_apply` in that order. No extra activation, no rollback/delete of the shell if copy fails, and no fabricated confirmation behavior.
- Validate the action strictly before client resolution or SAP I/O: required unpadded nonblank `sourceObjectName`, `sourceObjectType`, and `targetObjectName`; optional string `targetDescription` with the exact existing empty/missing fallback behavior; optional unpadded nonblank `targetPackage` and `transport`; lowercase and qualified aliases accepted when their runtime base type is `PROG`, `CLAS`, or `INTF`; unsupported base types fail before client resolution with the exact fine-grained compatibility text. Generic object fields, source-write fields, creation fields, method-edit fields, deletion fields, checkin fields, activation fields, raw `dryRun`, raw object URI fields, unknown fields, and irrelevant fields are rejected. Dispatch remains explicit and static.
- Bind facade `clone_object` in the write-safety inventory to the existing canonical identity `sap.repository.object.clone` (risk class `write`) without duplicating it, with truthful service/helper/facade evidence. Default read-only denies before client resolution; explicit write opt-in permits absent other denies; normalized source type, exact qualified alias, target object, target package, and transport evidence remain exact; action-rejected control flags are omitted from effective input evidence.
- Classify facade `clone_object` as write in the destination operation-class catalogue, preserving fail-closed scoped/destination behavior and admission/write-safety ordering.
- Update benchmark canonical truth: clone object is now implemented in the partial facade, clone-specific input fields are represented truthfully in projection token-cost evidence, and `sap_admin` remains projection-only/unimplemented. Regenerate benchmark artifacts and generated MCP documentation through their owning generators.

## Non-goals

- No canonical CLI clone command exists and none is created. CLI parity is not claimed or fabricated; parity evidence is fine-grained MCP versus facade behavior plus mock/service/unit evidence.
- `sap_admin` and every other unimplemented facade action remain unimplemented and projection-only.
- No activation is added to cloning, and no rollback/delete of the target shell is added if the source copy fails.
- No live SAP/BTP validation is claimed. All evidence is mock, fixture, or unit coverage.

## Impact

- Affected spec: `adt-mcp-write-facade` (new delta)
- Affected code: `packages/adt-services` (new object-clone service, inventory binding/evidence), `packages/adt-mcp` (facade, shared clone operation helper, fine-grained adapter, scope catalogue, write-safety projection), benchmark/docs generators.
- Compatibility: fine-grained MCP `clone_object` output shape, normalization, unsupported-type text, error prefix, no-activation behavior, and no-rollback behavior are unchanged. Existing facade actions are unchanged.
