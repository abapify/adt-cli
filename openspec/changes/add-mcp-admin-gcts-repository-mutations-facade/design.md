# Design

## Decisions

### Shared exact operations

Fine-grained create/clone/pull implementations are extracted into `gcts-operations.ts`. The fine-grained tools and the `sap_admin` facade executors call those same operations. There is no copied endpoint implementation or behavior fork.

Create constructs exactly the documented compatibility body: `repository: rid`; `data.rid/data.name: rid`; `vsid: input.vsid ?? '6IT'`; `url`; `role` default `SOURCE`; `type` default `GITHUB`; `connection: ssl`; config entries only for truthy `startingFolder` and `vcsToken`, in `VCS_TARGET_DIR` then `CLIENT_VCS_AUTH_TOKEN` order. Create output remains `res.repository ?? res.result ?? res`. Clone and pull return full contract responses. All three preserve exact error prefixes.

### Static typed dispatch only

The structural gCTS dispatch seam remains a static switch with one branch per facade action. There is no action-to-function map, action-to-endpoint dispatch, coarse `gcts` dispatch, or generic `operation`/`parameters` dispatch. Unknown and unimplemented mutation names fail closed under write-safety and scope/destination classification.

### Facade-only strict validation hardening

`gcts_create_repo` accepts routing fields plus required non-empty `rid` and `url`; optional non-empty `vsid`, `startingFolder`, and `vcsToken`; optional `role` enum `SOURCE|TARGET`; and optional `type` enum `GITHUB|GIT`. `gcts_clone_repo` and `gcts_pull` accept routing fields plus required non-empty `rid` only.

Each action rejects unknown fields, cross-action fields, raw URI fields, unrelated branch/config/commit/mutation fields, malformed or empty required strings, empty optional strings, invalid enums, and generic control fields before client resolution or SAP I/O. This hardens only the facade contract; fine-grained compatibility schemas remain unchanged.

### Enforcement and evidence boundaries

The actions bind exactly to existing inventory identities `sap.gcts.repository.create`, `sap.gcts.repository.clone`, and `sap.gcts.repository.pull`, preserving fine-grained MCP and CLI bindings. The identities remain risk class `transport_mutation`; they are not weakened to generic write and no divergent identities are created. All three classify as `write` for destination/scope admission. When destination mode is active, destination admission remains authoritative first; write-safety and audit then run before scoped counters, grant consumption, facade strict validation, or shared-operation I/O. In non-destination mode the write-safety registration wrapper enforces the same pre-validation gate.

`rid`, `url`, `vsid`, `role`, `type`, `startingFolder`, and `vcsToken` are ancillary-service invocation input rather than SAP repository object evidence. They are suppressed as object/package/transport selectors through the structural invocation override rather than bypassing policy machinery. `vcsToken` is secret-sensitive and never enters write-safety input evidence or audit serialization. Generic control fields rejected later by facade validation are omitted from write-safety input evidence. Audit recording remains active.

### Synthetic evidence boundary

Tests use existing mock gCTS routes/fixtures. Facade parity is transitive mock evidence because facade output exactly equals fine-grained output and canonical CLI commands already exercise the same mock-backed operations. Missing fine CLI/MCP clone coverage is added without adding CLI commands. Clone/pull compare exact public output shapes where both transports expose the same full response. Create truthfully documents the intentional boundary that CLI exposes the full create envelope while fine-grained MCP preserves its compatibility projection; no public behavior is changed to fabricate equality. No live SAP validation is claimed.

## Alternatives considered

- Exposing coarse `gcts` through the facade: rejected because it would admit unknown mutations and is outside this slice.
- Creating facade-specific write identities: rejected because they would diverge from the existing exact CLI/MCP operation identities.
- Implementing all gCTS mutations generically: rejected because repository delete/push, branch delete, commit, other mutating actions, and generic operation dispatch are explicitly out of scope.
