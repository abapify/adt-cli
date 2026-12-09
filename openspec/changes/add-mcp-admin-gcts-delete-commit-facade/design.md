# Design: gCTS Delete and Commit Facade Actions

## Shared exact operations

The exact fine-grained implementations move to shared operations in `gcts-operations.ts`. Fine-grained `gcts_delete_repo`/`gcts_commit` and facade executors are thin adapters over those operations. The facade performs exact argument mapping and explicit static dispatch; there is no dynamic action-to-function or action-to-endpoint dispatch.

Delete uses exactly `client.adt.gcts.repository.delete(rid)` and returns full `res`. Commit preserves the exact body construction and uses exactly `client.adt.gcts.commits.commit(rid, body)` before returning full `res`. Compatibility error prefixes remain exact.

## Strict facade validation

Delete accepts routing fields plus required non-empty `rid` only. Commit accepts routing fields plus required non-empty `rid` and optional non-empty `message`, `description`, `corrnr`, and `devc`. `corrnr` and `devc` are mutually exclusive and are rejected together before client resolution or SAP I/O. The stricter non-empty and exclusivity behavior is facade-only validation hardening; fine-grained compatibility schemas are unchanged.

Unknown fields, cross-action fields, raw URI fields, unrelated branch/config/repository-create/pull fields, and generic control fields are rejected before client resolution or SAP I/O. Write-safety policy still runs at the registration/destination boundary before scoped execution and validation; validation remains the first input-shape gate before client resolution.

## Enforcement and evidence boundaries

The actions bind exactly to `sap.gcts.repository.delete` and `sap.gcts.commit`, preserving fine-grained MCP and CLI bindings. Delete remains `destructive_delete`; commit remains `external_side_effects`. Both classify as `write` in scope and destination projections. Destination admission, when active, remains authoritative before write-safety. Read-only authority does not project/admit either action. Default read-only write-safety denies before client resolution, ordinary write enablement remains insufficient, and each action requires its own granular opt-in. Cross-granular opt-ins do not admit the other action.

Delete `rid` is ancillary-service input and is suppressed from object/package/transport selectors through the structural invocation override. Commit uses an exact invocation override rather than heuristic copying: object evidence is absent; `corrnr` is exact transport evidence; with no `corrnr`, package evidence is exactly `devc ?? rid`; with `corrnr`, package evidence remains absent even when irrelevant fields are present. `message` and `description` are metadata and never enter write-safety or audit input evidence. Branch/config/create/pull fields and rejected generic control fields are never evidence. Audit recording remains active.

## Synthetic evidence boundary

Tests use existing static/idempotent mock gCTS routes and fixtures. Facade parity is transitive mock evidence because facade output exactly equals fine-grained output and canonical CLI commands already exercise the same mock-backed operations. Delete parity proves endpoint and output equality only; it does not prove real repository state removal. Commit parity proves typed endpoint/body/output compatibility only; it does not prove live SAP or real git validation.
