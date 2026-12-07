# Design: effective-correlation transport enforcement

## Runtime evidence first

The inspected write paths use `resolveLockCorrelation` or equivalent ADK logic after LOCK and then place that value in the mutation request as `corrNr`. Examples include CLI `source put`, CLI object writes/deletes, MCP `update_source`, MCP `clone_object`, MCP `run_abap`, `ChangesetService.add`, and ADK `AdkObject.save`. Some ADK create/update flows hide the correlation transition inside `AdkObject.save`, so editing each command would leave gaps and duplicate policy glue.

## Chosen seam

The narrowest seam that covers all of those paths is the shared ADT HTTP adapter boundary after contract/fetch query parameters have been materialized into request options and before CSRF/session mutation or network dispatch. At that point the pending request options contain the exact correlation value or values the mutation will use. The runtime registers one process-local pre-dispatch hook with the shared ADT adapter; the hook lookup is dynamic at request time, so clients constructed before or by an embedding-supplied factory are still covered when they use the shared client or adapter factory. The guard:

1. runs only while a CLI/MCP write-safety runtime scope is active;
2. considers only mutation-shaped HTTP methods carrying a `corrNr` query parameter, evaluating every distinct duplicate/mixed-case serialized value conjunctively;
3. copies the exact pre-dispatch invocation and replaces only `transportRequest` with the wire correlation;
4. evaluates that invocation through the existing shared `evaluateWriteSafetyPolicy` evaluator in materialized-mutation mode, so dry-run behavior is unchanged when no mutation is sent, but the dry-run flag cannot suppress evaluation of a mutation request that actually exists; and
5. throws a bounded denial error before any mutation request bytes are dispatched when the decision is deny.

This is not a copy of policy logic in commands. Matching, normalization, deny precedence, positive allow behavior, missing-context behavior, risk gates, mutation suppression, and inventory lookup remain in the shared evaluator.

## Runtime context propagation

CLI and MCP already know the exact surface operation and parsed invocation at their pre-dispatch boundaries. They place only the resolved policy and invocation descriptors into an AsyncLocalStorage-backed execution scope:

- CLI creates one scope around root `parseAsync` execution and populates it in the existing Commander pre-action boundary after the initial decision.
- MCP creates one scope around each wrapped tool handler invocation. Destination/scoped execution composition must preserve the same async execution context rather than bypass it.

The scope contains no credentials, source content, or response data. It is runtime enforcement metadata only.

## Hierarchy semantics

Transport tasks and parent requests are not flattened. The input selector is still evaluated before dispatch because it is the correlation sent to LOCK or other pre-dispatch operations. If SAP returns a different parent CORRNR, the effective parent is evaluated again before the repository mutation. When both are relevant and differ, both must be acceptable to the configured exact transport scopes. This intentionally preserves hierarchy identity and fail-closed behavior: an explicitly denied child task cannot be laundered through an allowed parent, and an explicitly denied parent cannot be smuggled through an allowed child task.

## Boundaries

- Acquiring LOCK is sometimes the only SAP-provided way to learn the authoritative parent correlation. The enforcement therefore happens after LOCK but before the subsequent mutation request. Existing cleanup paths release the still-held lock on denial. No claim is made that LOCK itself is side-effect-free; the security property enforced here is that the repository mutation is not dispatched with an unevaluated correlation.
- Correlations transported outside a `corrNr` query parameter, non-HTTP in-process mutations, and arbitrary plugin code outside the shared ADT adapter remain outside this slice.
- The guard does not audit writes, authenticate operators, prove SAP authorization, or create new write endpoints/tools.
