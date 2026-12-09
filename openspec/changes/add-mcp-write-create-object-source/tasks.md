## Implementation

- [x] Extract the typed-contract object creation dispatch into transport-agnostic `@abapify/adt-services` (`services/object-creation`) with unchanged semantics, supported type sets, and type guards; MCP `object-creation.ts` re-exports the shared implementation.
- [x] Add shared MCP operation helper `executeCreateObjectOperation` owning the exact creation success projection; fine-grained `create_object` uses it with unchanged output.
- [x] Refactor source-write execution into `executeSourceWriteWithClient` so a caller with an already resolved client executes the exact same full-source write behavior without resolving a second client; `executeSourceWrite` remains the thin resolving wrapper.
- [x] Extend `SAP_WRITE_ACTIONS` exactly to `create_object_with_source`, `update_source`, `edit_method`, `checkin_dry_run`, `checkin_apply` in that order.
- [x] Add strict static-dispatch validation for `create_object_with_source`: required unpadded nonblank `objectName`/`objectType`, source-backed type boundary, required `description`/`sourceCode`, optional unpadded nonblank `packageName`/`transport`, optional lint gate inputs, and rejection of activation, method-edit, checkin, raw `dryRun`, raw object URI, unknown, and irrelevant fields before client resolution.
- [x] Implement the request-scoped composite: one client resolution, shared shell creation, then exact full-source write on the same client; no activation; no rollback/delete of the shell on write failure; creation failure does not attempt the write.
- [x] Return structured results: `created_with_source` with nested exact create/write success projections; `shell_created_write_failed` as `isError=true` with the partial-outcome note.
- [x] Bind facade `create_object_with_source` to both canonical identities `sap.repository.object.create` and `sap.repository.object.write` with truthful evidence; cover conjunctive policy behavior and exact object/package/transport input evidence.
- [x] Classify the facade action as write in the destination operation-class catalogue; cover fail-closed behavior for unimplemented actions.
- [x] Cover fine-grained create parity, validation ordering, composite success against reset mock state, single client resolution, creation-failure ordering, partial write-failure outcome, lint passthrough, and real CLI create+write sequence parity in the adt-cli harness.
- [x] Add opt-in strict class metadata mock state for the parity harness: created class shells are represented through metadata derived from the real class GET fixture while the legacy permissive fallback remains the default.
- [x] Update benchmark canonical truth and regenerate benchmark/generated documentation artifacts through their owning generators.
- [x] Run strict spec validation, focused tests, package verification, formatting, and diff whitespace checks; record mock-only evidence boundaries.
