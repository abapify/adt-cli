# Extend write-policy enforcement beyond CLI/MCP adapters

## Why

The shared write-safety evaluator, audit contract, and effective-transport runtime are implemented, but direct TypeScript SDK/service callers do not automatically pass through the CLI Commander or MCP tool-registration boundaries. The security posture correctly says those callers are outside enforcement today. Programmatic consumers need an explicit opt-in boundary they can compose around trusted service/plugin operations without pretending that merely importing `@abapify/adt-services` creates a universal sandbox. Future REST writes also need their control contract fixed before endpoints are added.

## What Changes

- Add a small public SDK/service enforcement helper in `@abapify/adt-services` that accepts exact operation invocation metadata and a write-safety policy, evaluates and audits the initial decision through existing shared seams, denies before the operation callback is invoked, and activates the existing async effective-transport runtime scope for allowed work.
- Preserve trusted-caller truthfulness: the helper is explicit opt-in enforcement for code executing inside its callback, not automatic protection for arbitrary direct SDK, embedding-supplied client, non-HTTP, or plugin-internal behavior.
- Cover the feasible plugin seam: first-party/config-loaded plugin commands entering CLI/MCP remain adapter-enforced, and direct programmatic plugin or embedding code may wrap exact SDK/service operations in the same helper; unwrapped direct plugin internals remain honestly outside enforcement.
- Define the future REST write contract in advance: any REST mutation endpoint must be explicitly catalogued as a `rest` surface operation, must pass an authenticated server-owned enforcement boundary using shared policy/audit/runtime semantics before dispatch, and must never claim that bearer authentication alone is write authorization. No REST write endpoint or server implementation is added in this change.
- Update the security posture evidence so `sdk` is no longer described as a merely future audit surface when the explicit helper is used, while keeping the outside-enforcement boundary explicit.

## Impact

- Affected package: `adt-services` for the public enforcement helper and tests; website security documentation for posture/evidence.
- No weakening of CLI/MCP behavior and no change to their default policy loading.
- No universal sandbox claim: callers that do not opt into the helper, bypass shared HTTP dispatch, mutate process/local state directly, or execute arbitrary plugin internals remain outside this enforcement boundary.

## Rollback considerations

The helper is additive public API. Rolling back the implementation removes the opt-in SDK/service boundary and restores the previous honest gap; it does not alter existing CLI or MCP enforcement.
