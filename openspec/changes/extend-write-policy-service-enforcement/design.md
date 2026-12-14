# Design: explicit SDK/service write-policy enforcement

## Current seams

The repository already has three reusable pieces:

1. `evaluateWriteSafetyInvocationsWithAudit` evaluates exact invocations in order, emits initial audit events with the shared fail-closed allow/deny semantics, and stops at denial.
2. `runWithWriteSafetyRuntimeScope` plus `setCurrentWriteSafetyRuntimeContext` propagate policy and exact invocation metadata through one AsyncLocalStorage execution.
3. `writeSafetyEffectiveTransportRequestInterceptor` is registered with the shared ADT client pre-dispatch hook and re-evaluates materialized mutation requests that carry effective `corrNr` values while a scope is active.

The missing piece is not policy logic. It is a truthful public boundary that a programmatic trusted caller can explicitly invoke.

## Chosen boundary

Add `runWriteSafetySdkOperation` to `packages/adt-services/src/write-safety`. The helper accepts:

- a non-empty list of exact `sdk` surface operation invocations;
- the `WriteSafetyPolicy` selected by the embedding caller;
- optional audit runtime metadata and evaluator options; and
- the operation callback.

The helper:

1. validates that invocation metadata is non-empty and uses the `sdk` surface rather than silently accepting a mismatched adapter identity;
2. calls `evaluateWriteSafetyInvocationsWithAudit` at the `surface` evaluation point before invoking the callback;
3. throws a bounded operation-denial error carrying canonical operation and decision metadata when any invocation denies;
4. preserves the shared audit behavior unchanged: a failed audit append for a selected allow throws before the callback, while failure to audit a deny never converts the deny into an allow;
5. creates a fresh write-safety runtime scope, populates the exact policy/invocation/audit metadata, and invokes the callback inside that scope; and
6. returns the callback result without wrapping unrelated errors.

This is intentionally small. It does not construct clients, infer operation metadata from functions, inspect arbitrary input objects, intercept module imports, or scan plugin code. Exact invocation metadata is part of the trusted-caller contract. A caller that supplies false metadata can weaken its own boundary; the implementation cannot prove intent for arbitrary in-process TypeScript code.

## Nested boundary semantics

The helper must never silently replace an already active adapter policy. CLI and MCP populate write-safety runtime context before plugin/service code runs. If nested code then entered the helper with a more permissive embedding policy, a fresh AsyncLocalStorage scope could replace the operator-selected policy for effective `corrNr` decisions and become a sanctioned bypass.

A conjunctive automatic merge is not truthful in this slice: the two contexts may use different invocation metadata, audit principals/correlation ids, policy provenance, and surface identities, and the evaluator currently has no lattice or provenance model for merging them. Delegating silently to the outer context would also surprise a direct SDK caller who explicitly supplied a policy and would make behavior depend on invisible ambient state.

The chosen semantics are therefore fail-loud rejection: when a write-safety runtime context is already active, the helper throws a bounded activation error before evaluating or invoking work. The outer CLI/MCP boundary remains authoritative. Programmatic callers that compose operations inside an adapter-enforced callback must either rely on that outer boundary or move enforcement outside it; they must not use the helper as a nested policy override. This is restrictive but honest and prevents silent weakening.

## Effective correlation inside the SDK scope

Once the callback is allowed, the existing runtime hook remains active for mutation-shaped shared-ADT-HTTP requests carrying `corrNr`. This means selector-time and effective-transport-time evaluations are conjunctive inside the explicit SDK/service scope, exactly as in CLI/MCP. The helper does not duplicate correlation extraction, matching, or decision logic.

Runtime activation snapshots the exact enforcement metadata before the callback runs. Policy arrays are resolved into immutable normalized lists, invocation lists/records and scalar input flags are shallow-frozen, and audit correlation/principal metadata is copied without freezing the stateful sink. This closes the live-reference gap where post-admission mutation of a caller-owned array or object could change an effective `corrNr` decision. Effective audit de-duplication is keyed by the activation context rather than by a reusable audit object: repeated identical wire checks inside one activation remain de-duplicated, but a later activation using the same sink/correlation configuration still records and fail-closed-checks its own effective decision.

For `DEVC`, the repository object is itself a package. Generic object-create evidence shows that `objectName` is the created package while the optional `packageName` input is not the created package identity (and is ignored by the current DEVC creation payload). Package scope evaluation therefore uses `objectName` for DEVC invocations, falling back to `packageName` only when no object name exists; non-DEVC objects continue to use `packageName`.

## Plugin boundary semantics

There are three distinct cases:

1. **First-party or configured plugin operations reached through CLI/MCP adapters** already enter the central CLI/MCP write-safety boundaries. This slice does not weaken or duplicate those adapters.
2. **Direct programmatic plugin or embedding operations** can use the explicit SDK/service helper around the exact shared service operations they invoke. When those operations use the shared ADT client inside the callback, effective-transport enforcement also applies.
3. **Arbitrary plugin internals invoked directly** remain outside enforcement unless the plugin author or embedder explicitly wraps them. The helper is the feasible shared seam; a process-wide module hook would falsely imply a universal sandbox and is deliberately not added.

The security documentation must state all three cases rather than treating dynamic plugin loading as contained.

## Inventory/evidence corrections in scope

The explicit boundary is only useful when exact public SDK members have truthful inventory bindings. This slice verifies the object create/delete/clone evidence rather than inventing operations. The public root exports `createAdtObject`, `deleteAdtObjectTyped`, `deleteAdtObjectByUri`, and `cloneAdtObject` from their service modules, so the corresponding canonical repository entries gain exact `sdk` bindings for those real members. No binding is added for helper internals or names that are not public operations. Broader SDK inventory completeness remains future work; unbound public members continue to use unknown-operation semantics rather than pretend coverage.

## Future REST write contract

This slice adds no REST write endpoint. Before any future REST object/write/activation/transport mutation route is implemented, the design for that route must satisfy these contract points:

- every mutation route has an exact `surface: 'rest'` operation identity and inventory binding;
- the server boundary resolves a write-safety policy independently from REST authentication and evaluates/audits the exact invocation before any SAP mutation dispatch;
- a network-facing REST mutation surface fails closed unless writes are explicitly configured for it; bearer authentication proves caller authentication only and is not write authorization;
- the route activates the same runtime scope around downstream shared-service execution so effective `corrNr` re-evaluation applies; and
- 404/401/authentication behavior, scoped policy denial behavior, audit failure behavior, and denial response shapes are bounded and documented before implementation.

A future REST implementation may reuse the pure evaluator/audit/runtime pieces but must own HTTP-specific invocation extraction and response presentation. It must not silently reuse CLI opt-in environment variables as an accidental server posture.

## Non-goals and boundaries

- No universal sandbox, module loader hook, or claim that importing `@abapify/adt-services` protects arbitrary direct SDK use.
- No enforcement for embedding-supplied clients or transports that bypass the shared ADT client hook.
- No proof of SAP authorization, operator identity, or end-to-end principal propagation.
- No control of non-HTTP in-process mutations merely because they occur in the callback; only shared-HTTP mutation requests are covered by the existing pre-dispatch hook, and initial operation policy remains the caller-supplied exact metadata contract.
- No REST server or endpoint implementation in this slice.
