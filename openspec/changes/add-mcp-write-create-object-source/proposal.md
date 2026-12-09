## Why

The benchmarked end-state write facade models object creation with initial source as one explicit write intent, `sap_write(create_object_with_source)`, while activation remains a separate explicit step. The production facade previously implemented only source replacement and checkin actions. The typed-contract creation dispatch lived inside the MCP adapter even though it is reusable transport-agnostic behavior, and the shared source-write helper resolved its own client, so a composite create+write operation would have resolved two clients inside one request-scoped operation.

## What Changes

- Extract the typed-contract object creation dispatch from the MCP adapter into transport-agnostic `@abapify/adt-services` (`services/object-creation`) without changing creation semantics, supported type sets, or the success/error compatibility shape. Fine-grained `create_object` and `clone_object` now use the shared implementation; canonical CLI ADK object commands are not rewritten.
- Add a shared MCP operation helper (`executeCreateObjectOperation`) that owns the exact fine-grained creation success projection. Fine-grained `create_object` remains a thin adapter with unchanged output; the facade composite uses the same creation path.
- Refactor source-write execution minimally so a caller with an already resolved request client can execute the exact same full-source write behavior (`executeSourceWriteWithClient`) without resolving a second client. Fine-grained `update_source` and facade `update_source`/`edit_method` behavior is preserved exactly, including lock correlation, lint gates, object URI resolution, unlock-on-error, and error/result compatibility.
- Implement exactly `sap_write` action `create_object_with_source` as one request-scoped composite: strict validation first, one client resolution, shell creation through the exact shared creation behavior, then the complete initial source write through the exact full-source write behavior on the same client/request context. The action enum becomes exactly `create_object_with_source`, `update_source`, `edit_method`, `checkin_dry_run`, `checkin_apply` in that order.
- Validate the action strictly before client resolution or SAP I/O: required unpadded nonblank `objectName`/`objectType`, `objectType` limited to the source-backed creation types `PROG`, `INCL`, `CLAS`, `INTF`, `DDLS`, `DCLS`, `BDEF`, `SRVD`, required `description` and `sourceCode` strings, optional unpadded nonblank `packageName`/`transport`, optional `lintBeforeWrite`/`lintPreset` with full-source update semantics, and rejection of activation fields, method-edit fields, checkin fields, raw `dryRun`, raw object URI fields, unknown fields, and irrelevant fields.
- Return truthful structured results: success is `status: created_with_source` with nested exact `create` and `write` success projections. A source-write failure after successful shell creation is `isError=true` with status `shell_created_write_failed`, the nested exact create payload, the write error text, and an explicit partial-outcome note that the shell may already exist. Creation failure does not attempt the source write. The composite never activates and never rolls back or deletes the shell.
- Bind the facade action in the write-safety inventory to both existing canonical identities `sap.repository.object.create` and `sap.repository.object.write` without duplicating those identities, with truthful service/helper/facade evidence. Policy evaluation is conjunctive: any deny in either identity denies the composite; allow requires both.
- Classify the facade action as write in the destination operation-class catalogue, preserving fail-closed scoped/destination behavior.
- Update benchmark canonical truth: create-object-with-source is now implemented while delete/clone object actions remain projection-only; regenerate benchmark artifacts and generated documentation through their owning generators.
- Add opt-in strict class metadata state to the mock/CLI parity harness. Class creation POSTs are represented as metadata views derived from the real class GET fixture so the canonical ADK CLI create/write sequence can truthfully observe the created object under its requested name; the legacy permissive class metadata fallback remains the default for unrelated mocks.

## Non-goals

- `delete_object`, `clone_object`, `sap_admin`, and every other unimplemented facade action remain unimplemented and projection-only.
- Activation intentionally remains a separate explicit facade step; activation fields are rejected.
- No silent rollback/delete of the created shell on write failure.
- The documented full ADK creation migration (AdkClass.create etc.) remains blocked by mock coverage and is not claimed or attempted. Canonical CLI ADK object commands (`adt class create/write` etc.) are not rewritten.
- No live SAP/BTP validation is claimed. All evidence is mock, fixture, or unit coverage. Positive composite evidence is mock-backed for CLAS plus BDEF/SRVD type-based URI resolution paths; DDLS/DCLS positive composite evidence is not fabricated because those types lack type-based source URI mapping, so the write falls back to quickSearch visibility, which the mock cannot evidence for a newly created shell.
- The pre-existing shared lint gate names lint input `<objectName>.abap`, which abaplint artifact resolution does not parse, so blocking keys cannot fire today. That behavior is inherited verbatim by fine-grained `update_source`, facade `update_source`, and this composite; it is preserved exactly rather than repaired in this slice.

## Impact

- Affected spec: `adt-mcp-write-facade` (new delta)
- Affected code: `packages/adt-services` (new object-creation service, inventory metadata), `packages/adt-mcp` (facade, shared operation helpers, scope catalogue), `packages/adt-fixtures` (opt-in strict class metadata state), `packages/adt-cli` parity harness/tests.
- Compatibility: fine-grained MCP `create_object` and `update_source` outputs are unchanged. Facade `update_source`, `edit_method`, `checkin_dry_run`, `checkin_apply` behavior is unchanged.
