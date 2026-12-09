# Design

## Decisions

### Shared exact operations

`executeGctsPush` and `executeGctsDeleteBranch` live in `gcts-operations.ts` and use the existing typed gCTS operation seam. Fine-grained tools and facade executors call those same operations. There is no copied endpoint implementation or behavior fork.

Push calls exactly `client.adt.gcts.repository.push(rid)` and returns the full response. Branch delete calls exactly `client.adt.gcts.branches.delete(rid, name)` and returns the full response. Exact error prefixes remain `gcts_push failed:` and `gcts_delete_branch failed:`.

### Static typed dispatch only

The facade remains an explicit static switch with one branch per action. There is no action-to-function map, action-to-endpoint dispatch, coarse `gcts` dispatch, or generic `operation`/`parameters` dispatch. Unknown and unimplemented mutation names fail closed under write-safety and scope/destination classification.

### gCTS path segment safety

Repository ids are exactly one URL path segment. Branch names may contain slash hierarchy, but each segment must be non-empty and must not be a raw or case-insensitive `%2e` dot segment; backslash is rejected because URL parsing treats it as a separator for HTTPS URLs. Shared MCP push/branch-delete operations validate before client resolution, while typed contracts use the same validators at path construction so CLI and other callers cannot bypass the boundary. Valid single-segment values are URI-encoded; branch hierarchy slashes are preserved while each branch segment is encoded. This keeps canonical branch names such as `feature/x` intact without allowing `.`/`..` input to redirect repository or branch endpoints.

### Facade-only strict validation hardening

`gcts_push` accepts connection/session routing fields plus required non-empty `rid` only. `gcts_delete_branch` accepts connection/session routing fields plus required non-empty `rid` and `name` only.

Each action rejects unknown fields, cross-action fields, raw URI fields, unrelated branch/config/repository/commit fields, malformed or empty required strings, and generic control fields before client resolution or SAP I/O. Fine-grained compatibility schemas still require strings; no fine-grained public output or error prefix is weakened.

### Exact write-safety identities and granular gates

The new fine-grained tools and facade aliases bind exactly to existing identities `sap.gcts.repository.push` and `sap.gcts.branch.delete` alongside existing CLI bindings. Push remains `external_side_effects`; branch delete remains `destructive_delete`. Ordinary `allowWrites` is insufficient, and the wrong granular opt-in does not admit the other operation.

### Invocation input evidence boundary

`rid` and branch `name` are ancillary-service invocation inputs, not SAP repository object/package/transport evidence. Structural invocation evidence projection excludes them from object/package/transport selectors, write-safety input evidence, and audit input evidence. Rejected generic facade fields do not become evidence first. Policy evaluation, destination admission, audit recording, and scoped execution are not bypassed.

## Mock and validation boundary

Tests use existing static mock gCTS routes/fixtures. They prove typed endpoint/method/output parity through contracts and the mock server only. They do not prove live SAP validation, stateful git push behavior, or actual branch removal. The mock is static/idempotent for these routes.

## Alternatives considered

- Exposing coarse `gcts` through the facade: rejected because it would admit unknown mutations and is outside this slice.
- Creating facade-specific write identities: rejected because they would diverge from the exact CLI/MCP operation identities.
- Implementing generic operation dispatch: rejected because exact typed actions are the required narrow surface and generic dispatch must fail closed.
