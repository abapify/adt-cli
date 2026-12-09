# Tasks

## 1. Validation boundary

- [x] 1.1 Add exact per-action key allowlists for `update_source` and `edit_method` in `sap-write.ts`, factoring shared routing keys into one constant.
- [x] 1.2 Wire the allowlists into the shared `validateFacadeActionInput` `allowedFields` seam so every non-action-specific key is rejected before client resolution with the canonical error format.
- [x] 1.3 Retire the now-subsumed irrelevant-fields entries for both source-write actions.

## 2. Tests

- [x] 2.1 Add regression coverage proving deterministic pre-client rejection and zero client-factory calls for representative cross-action fields (creation-only, clone source/target, checkin-only, activation, raw `dryRun`), raw object URI fields, and truly unknown keys on both `update_source` and `edit_method`.
- [x] 2.2 Prove `update_source` still rejects `methodName` and the exact valid action-specific key sets are accepted.
- [x] 2.3 Preserve existing parity and valid-input tests without weakening assertions.

## 3. Documentation

- [x] 3.1 Update the hand-written action-boundary section of `website/docs/mcp/tools/sap_write.md` to describe the strict exact-key boundary truthfully.

## 4. Verification

- [x] 4.1 Run focused write facade tests, `adt-mcp` test/typecheck/lint through Nx without cache.
- [x] 4.2 Run the docs freshness check for MCP docs.
- [x] 4.3 Run `bunx nx format:write` and `git diff --check`.
