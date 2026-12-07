## Why

The write-safety mutation inventory is now shared evidence, but each future CLI, MCP, REST, SDK, or TUI enforcement point still needs one consistent way to decide whether a concrete invocation may proceed. Implementing independent policy logic per transport would diverge quickly, especially for mixed-action operations, input-dependent activation/dry-run behavior, and fail-closed treatment of unknown operations.

## What Changes

- Add a versioned `write-safety-policy/v1` configuration contract in `@abapify/adt-services` with explicit safe defaults.
- Add a pure, transport-neutral evaluator that combines the policy, exact inventory binding, invocation identity, object/package/transport context, and relevant input flags into a structured allow/deny decision.
- Support read-only mode, a general write opt-in, independent activation/transport-mutation/destructive-delete/external-side-effects controls, exact object-type restrictions, deterministic package prefix wildcards, exact transport restrictions, and configurable unknown-operation strictness.
- Encode only the small set of inventory-documented input effects needed for the current inventory: source-write activation opt-in, checkin activation opt-out, and checkin dry-run non-mutation.
- This slice is policy evaluation only: it does not authenticate callers, prove SAP permissions, intercept operations, or change CLI/MCP/REST/TUI runtime behavior.

## Impact

- Affected specs: `write-safety`
- Affected code: `packages/adt-services` only.
- Existing runtime behavior is unchanged. Later enforcement slices can consume the exported evaluator from CLI, MCP, REST, SDK, or TUI surfaces without those surfaces depending on one another.
- Dynamic plugin operations, generic REST escape hatches, and low-level callers cannot be fully classified beyond inventory metadata; the evaluator makes that boundary explicit through unknown-operation and input-dependent decision metadata.
