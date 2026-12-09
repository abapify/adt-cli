# Design: gCTS Branch Mutation Facade Actions

## Context

`sap_admin` is an opt-in partial facade. It validates a flat transport schema with a coarse `action` discriminator, then re-validates with an explicit per-action schema before resolving a client. Fine-grained `gcts_create_branch`, `gcts_checkout_branch`, and `gcts_switch_branch` already implement exact endpoint behavior. Their shared inventory identity is `sap.gcts.branch.write`, risk class `transport_mutation`, with canonical CLI bindings.

## Decisions

### Exact shared operation extraction

The existing fine-grained implementations are extracted unchanged into `executeGctsCreateBranch`, `executeGctsCheckoutBranch`, and `executeGctsSwitchBranch` in `gcts-operations.ts`. Fine-grained tool registrations and facade executors become thin adapters over those exact operations. No endpoint is constructed in the facade, and no success/error serialization is reimplemented.

`gcts_create_branch` preserves exact body construction: `branch` from `name`, `type` is `local` only when `localOnly` is true and otherwise `global`, boolean `isSymbolic` from `symbolic`, and boolean `isPeeled` from `peeled`; output remains `res.branch ?? res`. `gcts_checkout_branch` preserves exact use of `client.adt.gcts.repository.checkout(rid,current,branch)`. `gcts_switch_branch` preserves exact use of `client.adt.gcts.branches.switch(rid,current,target)`. The contract endpoints intentionally have the same HTTP shape, but the distinct exact call paths/adapters remain truthful.

Checkout/switch current-branch compatibility is preserved exactly: absent `currentBranch` causes `repository.get(rid)` first; `result.branch` is used when present; failure to read the repository or a missing branch falls back to `main`; explicit `currentBranch` avoids auto-detection. This slice does not fix or broaden that behavior.

### Static typed dispatch only

The structural gCTS dispatch seam remains a static switch with one branch per facade action. There is no action-to-function map, action-to-endpoint dispatch, coarse `gcts` dispatch, or generic `operation`/`parameters` dispatch. Unknown and unimplemented mutation names fail closed under write-safety and scope/destination classification.

### Facade-only strict validation hardening

`gcts_create_branch` accepts routing fields plus required non-empty `rid` and `name`, and optional booleans `localOnly`, `symbolic`, and `peeled`. `gcts_checkout_branch` accepts routing fields plus required non-empty `rid` and `branch`, and optional non-empty `currentBranch`. `gcts_switch_branch` accepts routing fields plus required non-empty `rid` and `target`, and optional non-empty `currentBranch`.

Each action rejects unknown fields, cross-action fields (`name` versus `branch` versus `target`), raw URI fields, unrelated gCTS/mutation fields, malformed or empty required strings, empty optional `currentBranch`, and generic control fields before client resolution or SAP I/O. This hardens only the facade contract; fine-grained compatibility schemas and behavior remain unchanged.

### Enforcement and evidence boundaries

All three actions bind exactly to existing inventory identity `sap.gcts.branch.write`, preserving fine-grained MCP and CLI bindings. The identity remains risk class `transport_mutation`; it is not weakened to generic write and no divergent identity is created. All three classify as `write` for destination/scope admission. Registration ordering remains write-safety, audit, destination admission, scoped execution, strict validation, then shared operation.

`rid`, `name`, `branch`, `target`, and `currentBranch` are ancillary-service invocation input rather than SAP repository object evidence. They are suppressed as object/package/transport selectors through the structural invocation override rather than bypassing policy machinery. Generic control fields rejected later by facade validation are omitted from write-safety input evidence. Audit recording remains active.

### Synthetic evidence boundary

Tests use existing mock gCTS routes/fixtures. Facade parity is transitive mock evidence because facade output exactly equals fine-grained output and canonical CLI commands already exercise the same mock-backed operations. Missing fine CLI/MCP parity coverage for checkout/switch is added without adding CLI commands. No live SAP validation is claimed.

## Alternatives considered

- Exposing coarse `gcts` through the facade: rejected because it would admit unknown mutations and is outside this slice.
- Creating a facade-specific write identity: rejected because it would diverge from the existing exact CLI/MCP operation identity.
- Implementing all gCTS mutations generically: rejected because branch delete, repository mutations, commit, and generic operation dispatch are explicitly out of scope.
