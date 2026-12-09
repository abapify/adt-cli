# Design: gCTS Config Mutation Facade Actions

## Context

`sap_admin` is an opt-in partial facade. It validates a flat transport schema with a coarse `action` discriminator, then re-validates with an explicit per-action schema before resolving a client. Typed gCTS reads already alias `executeGctsConfig`; configuration set/unset share the same existing write identity `sap.gcts.config.write` with fine-grained MCP and canonical CLI surfaces.

## Decisions

### Exact shared operation reuse

The facade executors call only `executeGctsConfig` with `action: 'set'` or `action: 'unset'`. No new mutation operation is extracted, no endpoint is constructed in the facade, and no success/error serialization is reimplemented. Valid inputs therefore preserve exact fine-grained endpoint behavior, output JSON, and the exact `gcts_config failed:` compatibility error prefix.

### Static typed dispatch only

The existing structural gCTS dispatch seam remains a static switch with one branch per facade action. There is no action-to-function map, action-to-endpoint dispatch, coarse `gcts` dispatch, or generic `operation`/`parameters` dispatch. Unknown and unimplemented mutation names fail closed under write-safety and scope/destination classification.

### Facade-only strict validation hardening

`gcts_config_set` requires non-empty `rid`, `key`, and `value`; `gcts_config_unset` requires non-empty `rid` and `key` and rejects `value`. Both actions reject unknown fields, cross-action fields, raw URI fields, unrelated gCTS/mutation fields, malformed or empty required strings, and generic control flags before client resolution or SAP I/O. This hardens only the facade contract; the fine-grained compatibility schema and behavior remain unchanged.

### Enforcement and evidence boundaries

Both actions bind exactly to existing inventory identity `sap.gcts.config.write` and classify as `write`. Read-only destination authority does not admit them; write authority projects the exact action enum. Registration ordering remains write-safety, audit, destination admission, scoped execution, strict validation, then shared operation.

`rid`, `key`, and config `value` are ancillary-service invocation input rather than SAP repository object evidence. They are suppressed as object/package/transport selectors. Config values may be secrets, so facade gCTS config mutations project no write-safety input evidence and audit events must not contain `rid`, `key`, `value`, or the value payload. Fine-grained compatibility behavior is not weakened.

### Synthetic evidence boundary

Tests use the existing mock gCTS routes and CLI/MCP parity harness. Facade parity is transitive mock evidence because facade output exactly equals the fine-grained output and canonical CLI commands already exercise the same mock-backed operations. No live SAP validation is claimed.

## Alternatives considered

- Exposing the mixed `gcts_config` compatibility shape through the facade: rejected because the facade is typed and must not expose ambiguous action/value cross-validation.
- Creating a new facade-specific write identity: rejected because it would diverge from the existing exact CLI/MCP operation identity.
- Implementing coarse `gcts`: rejected because it is outside this slice and would admit unknown mutations.
