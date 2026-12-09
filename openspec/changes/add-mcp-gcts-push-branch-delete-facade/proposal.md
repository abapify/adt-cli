# Add gCTS Push and Branch Delete Facade Actions

## Why

The remaining fine-grained gCTS repository-push and branch-delete capabilities are available through canonical CLI commands but not through the typed MCP surface or the opt-in `sap_admin` administration facade. Completing this narrow surface gives agents exact typed access without opening a coarse generic gCTS dispatch surface or weakening the distinct external-side-effects and destructive-delete gates.

## What changes

- Add fine-grained MCP tools `gcts_push` and `gcts_delete_branch` plus exact `sap_admin` facade actions of the same names.
- Add shared exact operations in `packages/adt-mcp/src/lib/tools/gcts-operations.ts`; both fine-grained tools and facade executors are thin adapters over those operations and do not fork endpoint behavior.
- `gcts_push` resolves through normal session/connection resolution, calls exactly `client.adt.gcts.repository.push(rid)`, returns full `res`, and preserves exact prefix `gcts_push failed:`.
- `gcts_delete_branch` resolves through normal session/connection resolution, calls exactly `client.adt.gcts.branches.delete(rid, name)`, returns full `res`, and preserves exact prefix `gcts_delete_branch failed:`.
- Use only typed contracts: GET `/sap/bc/cts_abapvcs/repository/<rid>/push` and DELETE `/sap/bc/cts_abapvcs/repository/<rid>/branches/<name>`; no URLs are hand-constructed and no contract is bypassed.
- Keep explicit static facade dispatch. Coarse `gcts`, unlisted mutating gCTS actions, and generic `operation`/`parameters` service dispatch remain unimplemented and fail closed.
- Require facade-only non-empty `rid` for push and non-empty `rid`/`name` for branch delete. This hardens only the facade; fine-grained compatibility schemas require strings. Unknown fields, cross-action fields, raw URI fields, unrelated mutation fields, empty required strings, and generic control fields are rejected before client resolution or SAP I/O.
- Bind fine-grained tools and facade aliases exactly to existing inventory identities `sap.gcts.repository.push` (risk class `external_side_effects`) and `sap.gcts.branch.delete` (risk class `destructive_delete`) alongside existing canonical CLI bindings. Evidence truthfully records shared operations, facade executors, and removal of CLI-only wording.
- Classify both tools/actions as write in scope and destination/write-authority projections. Read-only authority does not admit them.
- Enforce distinct granular gates: ordinary write enablement is insufficient; push additionally requires `allowExternalSideEffects` while branch delete additionally requires `allowDestructiveDelete`. The wrong granular opt-in does not admit the other operation.
- Treat `rid` and branch `name` as ancillary-service invocation input only; they are never projected as object/package/transport/write-safety policy evidence. Rejected generic control fields do not become effective evidence first.
- Extend synthetic/mock test and CLI/MCP parity evidence only. No live SAP validation or stateful git behavior is claimed and no CLI command is added.

## Impact

- Affected specs: `adt-mcp`, `write-safety`
- Affected code: `packages/adt-mcp/src/lib/tools/gcts-operations.ts`, `gcts-tools.ts`, `sap-admin.ts`, `write-safety.ts`, `scope-catalogue.ts`; `packages/adt-services/src/write-safety/inventory-gcts.ts`; focused MCP/CLI tests.
- Generated evidence: benchmark projections and MCP documentation are regenerated through owning generators. No coarse gCTS surface or additional mutation action is added.
