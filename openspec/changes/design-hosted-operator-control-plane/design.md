# Design: hosted operator control-plane parity layer

## Scope and evidence posture

This is a target product/trust design for a hosted operator control plane. It is **not implemented** in this slice. The current repository baseline is intentionally narrower and must not be rewritten by implication:

- the shared write-policy evaluator and exact inventory model exist in `packages/adt-services`;
- MCP registration enforces write safety by default with a read-only-safe posture, validated exact deny-action rules, active-surface validation, and static startup/embedding-policy discovery projection;
- CLI write safety is opt-in and bounded, and explicit SDK/service enforcement is an opt-in trusted-caller boundary rather than ambient SDK protection;
- the local `write-safety-audit/v1` sink is optional, local, disabled by default, and not centralized or tamper-evident;
- the centralized tamper-evident audit pipeline is a design target, not a deployed collector;
- Streamable HTTP MCP has TLS/authentication/admission hardening, edge rate limiting, optional per-principal fixed-window tool-call quotas, and per-handler SAP concurrency semaphore control;
- the owned REST/OpenAPI surface currently exposes canonical reads and bounded operational endpoints, with no REST object write endpoints;
- compatibility evidence is repository evidence and explicitly not live SAP-system validation.

No live SAP, SAP BTP, XSUAA principal-propagation, multi-tenant SaaS, or production hosted-service evidence is available or claimed. Anything requiring those environments is future validation work and must remain labeled as such.

## Existing artifact references

This design intentionally reuses current repository artifacts rather than inventing parallel behavior:

- write-policy and enforcement lineage: `add-write-safety-policy-evaluator`, `enforce-mcp-write-safety-default`, `extend-write-policy-service-enforcement`, `add-write-safety-audit-log`, `prune-mcp-deny-actions-tools-list`, and `validate-mcp-deny-actions-active-surface`;
- audit lineage: `design-centralized-audit-pipeline` and `website/docs/security-audit-pipeline.md`;
- MCP HTTP hardening and capacity lineage: `harden-mcp-http-admission`, `add-mcp-http-edge-rate-limit`, `add-mcp-user-tool-rate-limit`, `add-mcp-sap-concurrency`, `fix-mcp-tls-operator-paths`, and `docs/deployment/mcp-http.md`;
- REST/OpenAPI boundary: `website/docs/rest-api.md` and `packages/adt-server/src/openapi.ts`, including the current absence of REST object write endpoints;
- security and compatibility evidence boundaries: `website/docs/security.md`, `generate-compatibility-evidence-matrix`, and `website/docs/compatibility.md`.

Those references constrain this design. If a future implementation changes one of those baselines, the corresponding evidence and documentation must be updated rather than allowing the control-plane design to become a stale overclaim.

## Architectural shape

The target architecture separates a **control plane** from local **data-plane runtimes**:

1. **Control plane** — operator-facing policy administration, identity/group mapping input, role-scope assignment, quota policy, server-ceiling policy, deployment enrollment, signed bundle publication, validation evidence intake, audit collection integration, and revocation/deletion lifecycle management.
2. **Deployment runtime** — CLI, MCP HTTP/stdio composition, explicit SDK/service boundary, future REST writes, and destination-aware sidecar components. These runtimes continue to enforce locally at the invocation boundary.
3. **Evidence plane** — the centralized audit pipeline defined by `design-centralized-audit-pipeline`, extended with control-plane event payload types and deployment-validation evidence. It is not a replacement audit model.
4. **SAP systems** — systems of record with their own authentication, authorization, session, locking, transport, and availability behavior. Control-plane authorization never substitutes for SAP authorization.

The control plane is primarily a **distribution, governance, evidence, and recovery plane**, not an inline write proxy. A hosted control plane must not become a confused-deputy write gateway through which SAP mutations flow merely because a caller is authenticated. Local runtimes still perform invocation admission using immutable context snapshots and fail-closed semantics.

## Authority algebra and enforcement boundaries

Effective authority is conjunctive:

```text
implementation hard safety limits
AND server/deployment ceilings
AND existing local write-safety policy and exact inventory
AND destination/scoped execution authorization where applicable
AND authenticated identity/session binding
AND control-plane role scope
AND applicable quota/capacity admission
AND SAP system authorization
```

No single layer can widen another layer. In particular:

- a role scope cannot enable writes when the local write policy is read-only;
- a positive quota result cannot allow a denied mutation;
- dynamic tool visibility cannot authorize direct calls;
- REST/MCP authentication cannot be write authorization;
- a control-plane operator role cannot override SAP authorizations;
- a signed bundle cannot raise implementation hard ceilings or remove locally configured explicit deny rules;
- audit success is evidence of a decision path, not permission for the operation.

### Local fail-closed runtime decisions

These decisions must remain local, deterministic, and fail-closed even if the control plane is unavailable:

- validation of signed policy bundle schema, signature, generation monotonicity, expiry, deployment identity, and activation preconditions;
- construction of the immutable identity/policy snapshot for a session or invocation;
- write-safety evaluation, exact inventory lookup, effective-transport re-evaluation, audit selection, and local audit failure behavior;
- quota admission when a validated cached quota policy and required local counter state are available;
- admission ordering, concurrency semaphore acquisition/queueing, cancellation, and release;
- rejection of direct calls to hidden tools/actions;
- bounded denial responses that do not echo secrets, object names, package names, transport numbers, source, URLs, or raw input;
- transition to safe baseline when cached role/scoped authority is expired, revoked, unverifiable, or ambiguous.

### Control-plane distribution and recovery decisions

These belong to the control plane but produce artifacts that runtimes verify independently:

- enrollment and rotation of deployment/workload credentials;
- publication, versioning, signing, activation, rollback, and retention of policy bundles;
- identity-to-role or group-to-role mappings and role assignment lifecycle;
- per-user/per-role quota policy and server-ceiling policy publication;
- revocation and deletion generation propagation within a stated maximum propagation window;
- collection of signed runtime receipts, validation reports, and audit export health;
- recovery after control-plane or collector outages through monotonic generation reconciliation, not silent permissive fallback.

### Future hosted-service work

The following are not solved by this design slice and require later implementation/deployment validation:

- multi-tenant hosted service hardening, isolation, backup/restore, disaster recovery, and abuse resistance;
- control-plane user interface and operator workflow implementation;
- exact distributed quota store technology and global consensus/lease implementation;
- key-management service custody, HSM/KMS integration, and signing-key rotation operations;
- SAP BTP Destination Service, Cloud Connector, XSUAA principal propagation, and live tenant validation;
- production SIEM/WORM/object-lock deployment proof;
- high-availability multi-region operation and support processes.

## Operator administration and separation of duties

Control-plane operator authority is distinct from runtime caller authority. The design separates at least enrollment administration, policy authoring, signing/publication, role assignment, quota/ceiling administration, validation/rollback operation, and audit review. These are not one implicit owner permission. High-risk changes such as signing-key rotation, production bundle activation, broad write-role assignment, or rollback of a compromised bundle require explicit operator authentication and may require multi-person approval according to deployment policy. Break-glass operation is a separately audited emergency path, not a silent shared-key shortcut.

Administrative authentication proves control over an operator credential only; it does not make that operator a SAP end user and does not widen runtime write authority. Every administrative authentication/authorization decision, policy mutation, publication, activation, rollback, revocation, and approval/rejection emits control-plane audit evidence with actor, action, artifact generation, approval lineage, and bounded reason metadata. Audit reviewers must not need signing or policy-administration keys, and policy administrators must not be able to rewrite canonical audit evidence through their control-plane role.

## Versioned control-plane contracts

The design introduces contract families, each independently versioned. These are proposed contracts only:

| Contract family               | Purpose                                                                                   | Initial design version |
| ----------------------------- | ----------------------------------------------------------------------------------------- | ---------------------- |
| `control-plane-bundle/v1`     | Signed immutable policy bundle distributed to one deployment or deployment class          | Proposed               |
| `control-plane-identity/v1`   | Canonical identity, agent, workload, role, assignment, revocation, and deletion semantics | Proposed               |
| `control-plane-quota/v1`      | Quota dimensions, accounting operations, precedence, failure classes, and reconciliation  | Proposed               |
| `control-plane-pruning/v1`    | Discovery projection inputs and deterministic tool/action pruning output                  | Proposed               |
| `control-plane-validation/v1` | Operator-visible validation evidence, activation gates, rollback evidence, and non-claims | Proposed               |
| `control-plane-audit/v1`      | Audit payload types carried inside the centralized audit envelope lineage                 | Proposed               |

Unknown major versions are rejected. Contracts use structured tuple keys or canonical JSON encoding for composite keys; implementations must not use ambiguous bare string concatenation. Canonical serialization is required before digests or signatures.

### Signed policy bundle

A `control-plane-bundle/v1` is immutable once published. It contains at minimum:

- bundle id, monotonic generation, issuing control-plane identity, deployment/deployment-class selector, issue time, activation time, expiry time, and optional supersedes reference;
- server ceilings, role definitions, identity assignment generations, quota policy generation, pruning policy generation, audit/export configuration generation, and validation policy generation;
- an optional safe-baseline overlay that may further narrow, but never broaden, the built-in safe baseline while the bundle is valid;
- rollback target metadata pinning at least one last-known-good policy payload digest/generation when available; rollback activation still requires a newly issued higher-generation bundle rather than reactivating a superseded bundle;
- canonical digest and signature metadata whose trust depends on key custody, not on signature presence alone.

A runtime verifies the signature, deployment selector, schema, expiry, and monotonic generation before activation. Invalid or contradictory bundles fail validation and are never activated. A control-plane compromise that produces forged, malformed, or missing signature material cannot silently expand runtime authority; missing/invalid control-plane material causes narrowing, revocation, or availability failure according to the documented failure mode. Key compromise remains a real security incident and requires rotation/revocation evidence rather than being hidden by this design.

Signing-key trust must be anchored outside the bundle being verified. Deployment enrollment establishes the initial control-plane trust anchor through an operator-approved enrollment flow, pinned trust-root material, or another explicitly authenticated channel; a bundle must never become trusted merely because it carries a key or key identifier. Key rotation requires continuity evidence such as transition metadata signed by a currently trusted key, pre-authorized next-key digests, or explicit operator re-enrollment. If continuity cannot be verified, activation fails closed rather than silently trusting the replacement key. HSM/KMS custody and production rotation operations remain future implementation work, but the trust-chain boundary is part of this design.

## Server ceilings

Server ceilings are upper bounds for a deployment/runtime. They are capacity and blast-radius controls, not fairness quotas and not SAP dialog-work-process guarantees.

Proposed ceiling dimensions:

| Dimension            | Accounting unit                                                                  | Scope                                 | Failure/ordering behavior                                                                           |
| -------------------- | -------------------------------------------------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------- |
| HTTP edge admission  | Requests per fixed window per normalized client key                              | Edge/proxy/runtime                    | Reject before MCP method dispatch; existing multi-instance coordination limitations remain explicit |
| Surface invocation   | CLI command, MCP tool-call, or future REST operation admissions per fixed window | Runtime/principal or anonymous bucket | Admit once before downstream evaluation; downstream denial still consumes dispatch quota            |
| SAP concurrency      | Instantaneous in-flight SAP-bound requests                                       | Runtime/handler, later deployment     | Queue FIFO where supported; cancellation removes waiter; slots release exactly once                 |
| SAP request rate     | SAP network starts per fixed window                                              | Runtime/principal/deployment          | Consume only when network work starts; retry classification must not hide cost                      |
| Session concurrency  | Active MCP sessions                                                              | Runtime/principal/deployment          | Excess session initialization is denied before credential/session material is established           |
| Queue occupancy/wait | Queued operations and maximum wait                                               | Runtime/handler                       | Bounded queues fail loudly when full; cancellation does not become a silent success                 |
| Mutation admission   | Mutation dispatch attempts per window                                            | Principal/role/deployment             | Two-phase reserve/commit or explicitly documented simpler counting; never bypass write safety       |

Precedence is deterministic:

1. implementation hard limits and syntax maxima;
2. operator server ceiling for the runtime/deployment;
3. destination/deployment-specific ceiling;
4. role ceiling;
5. per-principal quota;
6. existing local dynamic constraints such as scoped grants or counters.

The effective value is the most restrictive valid value. A bundle cannot raise hard-coded safety maxima such as the existing validated configuration ceilings; it can only lower or equal them. If two valid sources conflict, the lower value wins. If a ceiling value is malformed, ambiguous, or outside implementation bounds, startup or bundle activation fails loudly. Runtime reload never falls back to an unlimited value.

Multi-instance truthfulness is required. Until distributed enforcement exists, each runtime can enforce only local instances of a ceiling. Documentation must show aggregate exposure as approximately `N × local ceiling` and must not call it a global ceiling. A later distributed ceiling requires leases or centralized accounting with bounded staleness and explicitly labeled failure behavior.

## Identity and trust boundaries

### Identity classes

The design distinguishes these identities and never treats them as interchangeable:

- **Authenticated principal** — a person or service identity established by trusted transport authentication such as OIDC/JWT or a correctly deployed trusted proxy. Shared bearer and identity-less credentials map only to an explicit anonymous/credential bucket, not a person.
- **Agent identity** — the MCP client/agent or automation workload making the call. Self-asserted user-agent or tool input is not proof. Agent identity may be attested only by deployment enrollment, OAuth client authentication, or another trusted boundary when implemented.
- **Workload/deployment identity** — the runtime instance enrolled with the control plane. It signs or authenticates receipts/exports only to the extent its credential is protected; it is not end-user identity.
- **SAP connection identity** — the username/credential actually used to establish the SAP connection. It remains connection metadata and is not automatically the end-user principal.
- **Role assignment** — control-plane metadata linking an authenticated principal, group, or workload to a role scope under issuer/generation/expiry/revocation semantics.

Canonical principal identity is a structured tuple, not a mutable display name. At minimum it must preserve identity kind plus issuer/authority and subject or an explicitly deployment-owned proxy identity namespace. Tenant/directory, client/agent attestation, and credential-assurance metadata are included when genuinely available. The same subject value under different issuers or proxy namespaces is a different principal. Trusted-proxy usernames are meaningful only inside the correctly authenticated proxy/deployment namespace; if that namespace or trusted evidence is missing, the runtime must use the explicit anonymous/credential bucket rather than inventing a person identity.

CLI and stdio MCP execution need an explicit participation boundary. A local CLI run has no trusted end-user identity merely because it runs under an operating-system user or uses a SAP connection username. It may still enroll as a workload/deployment, consume server ceilings and local write policy, emit audit evidence, and use explicit anonymous/credential quota buckets. Person- or group-dependent role scopes are unavailable and fail closed for that execution unless a future trusted CLI identity flow provides verifiable principal evidence. Stdio MCP inherits the local client trust boundary; self-declared MCP client metadata is not principal proof. This preserves truthful coverage without pretending that every runtime can support identity-aware user governance on day one.

Group and role mapping input also requires provenance. A group membership or role mapping is usable only when it comes from a trusted identity/control-plane source with source and mapping generation metadata; self-asserted group names in tool input are not evidence. Distributed bundles should carry the least decision data necessary for the target runtime and must never contain SAP passwords, bearer tokens, signing private keys, source code, arbitrary tool input, or credentials. Where deployment-specific keyed pseudonyms are used instead of direct principal identifiers, they remain linkable while key material exists and are not anonymity; canonical identity mapping, deletion, retention, and audit-access policy remain operator-owned evidence-plane concerns.

### Principal binding and confused-deputy protection

A runtime binds identity once at session or request authentication time into an immutable authorization snapshot. Later credentials on the same session cannot silently rewrite quota identity or role authority. Role-dependent decisions must carry evidence of the exact authenticated identity kind/value generation used; they must not accept principal names supplied in tool arguments.

The control plane must never instruct a runtime to use server-owned SAP credentials merely because a caller asked for an operation. Destination/scoped access remains bounded by its own deployment-owned credential, lease, grant, and outcome machinery. Confused-deputy protections require:

- role scopes evaluated against authenticated principal or attested workload, not self-asserted input;
- operation, object/package/transport scope, destination, and agent/workload context included in authorization evidence where genuinely known;
- explicit distinction between authentication, authorization, SAP connection identity, and SAP authorization;
- failure when required scope context is missing, matching existing write-policy missing-context fail-closed semantics;
- no cross-tenant or cross-destination cache reuse keyed only by mutable display names.

### Revocation and deletion windows

Revocation is monotonic and evidence-bearing, not magical. Each role assignment and bundle carries generation and expiry. The control plane publishes revocation/deletion generations and runtime receipts. The design requires an explicit maximum propagation window per deployment class. Within that window, cached but unexpired assignments may continue only where the bundle permits offline use; after the window or assignment expiry, role-dependent authority is removed and the runtime falls back to safe baseline.

Safe baseline is deliberately narrower, not broader. Its built-in floor exists independently of bundle validity: control-plane-dependent privileges are removed, and only operations that both local write policy allows and exact inventory either classifies with `riskClass: 'read'` or binds as the transport-control session lifecycle required to establish and release those read sessions remain available. Unknown operations do not become safe merely because they are read-shaped under the legacy unknown-operation default. A valid bundle may further narrow that floor through an explicit deterministic overlay, but it cannot broaden it. Once the bundle or permitted offline window expires, the built-in floor applies rather than privileges embedded in stale material. Mutations requiring centrally governed role scopes fail closed when their scope evidence is stale or unavailable. Locally configured explicit deny rules remain active during rollback, outage, and recovery. Deletion of principals or role mappings removes future grants and derived lookup copies according to retention policy, but canonical audit evidence is governed by the audit pipeline retention/legal-hold design; deletion never silently rewrites integrity-protected evidence.

### Anti-enumeration and error behavior

Control-plane APIs and runtime errors use stable classifications rather than resource-existence oracles:

- unauthenticated callers receive uniform authentication failure behavior;
- unauthorized callers receive uniform authorization failure behavior whether the principal, role, bundle, or deployment does not exist or is not visible to them;
- runtime denials expose stable reason codes such as scope denial or quota exhaustion without echoing object names, package names, transport numbers, raw principal values, credentials, or tool input;
- detailed operator diagnostics may be audit-visible inside the authorized evidence plane, but public caller responses remain bounded;
- discovery pruning reduces exposed surface but is not relied on as the enforcement mechanism.

## Identity-aware role scopes

Role scopes are a typed narrowing layer over the existing write-policy scopes. A proposed role scope can express:

- surface and operation/action allow/deny identities using the same exact inventory vocabulary as write safety;
- object type and transport constraints using the exact normalized matching already established by write safety, plus package constraints using write safety's exact-or-single-trailing-prefix matching;
- risk-class constraints such as write, activation, destructive delete, transport mutation, and external side effects;
- destination/deployment constraints and environment classes;
- time validity, assignment generation, maximum offline use, and revocation generation;
- quota profile references and server-ceiling profile references.

Role scopes do not introduce an allow-unknown escape. Unknown operations remain governed by write-safety unknown-operation semantics. Missing positive-scope context fails closed. Deny beats allow within every dimension. When control-plane role enforcement is active, operations whose exact inventory risk is `write`, `activation`, `transport_mutation`, `destructive_delete`, or `external_side_effects` require a positive matching role scope; absence of that evidence is deny rather than neutral. Operations classified as `read` do not require positive role evidence by default, but explicit role denies and object/package/transport/destination/environment narrowing still apply, and a bundle may choose a stricter read-governance posture. A role scope is effective only when its bundle verifies, is active, is unrevoked within its permitted offline window, and both local/runtime policy and the role scope independently allow the invocation; if either denies or cannot establish required context, the effective decision is deny.

## Centrally governed quota policy

Quota policy is centrally authored and versioned but locally admitted whenever possible. Central governance means the control plane owns the intended policy and reconciliation evidence; it does not mean every invocation must synchronously call the hosted service.

### Accounting dimensions and costs

`control-plane-quota/v1` distinguishes these dimensions:

1. **Surface invocation admissions** — one unit per admitted CLI command invocation, MCP `tools/call` dispatch, or future authenticated REST operation invocation, including calls later denied by write safety or scope. This generalizes the existing optional local MCP per-principal quota and protects control-plane/runtime CPU from retry floods. Early implementation phases may implement the MCP instance first, but the contract vocabulary is cross-surface rather than MCP-only.
2. **SAP network starts** — cost consumed when SAP-bound network work actually starts. `tools/list`, initialization, health, validation failures, and pre-client denials do not consume this dimension.
3. **Mutation dispatch attempts** — reserved after write-safety and role-scope evaluation establish a mutation-relevant dispatch boundary but before consuming destination/scoped one-shot grants, then committed when SAP mutation network work starts and voided when downstream denial/cancellation prevents dispatch. This is stricter than simple dispatch quota and must not weaken write safety.
4. **Concurrent SAP work** — instantaneous semaphore slots, not windowed quota. Slots queue and release; they are not refunded because they were never consumed as window quota.
5. **Concurrent sessions** — instantaneous admissions at session establishment.
6. **Control-plane API operations** — administrative/policy read-write operations at the hosted boundary, separate from SAP tool quotas.

Every ceiling/quota dimension carries explicit surface applicability. HTTP edge and MCP session dimensions do not apply to CLI, stdio MCP has no HTTP session registry, and control-plane API quotas do not apply before that service exists. A policy that references an unknown surface/dimension pair or relies on a silently inapplicable limit fails validation rather than pretending enforcement exists. A dimension unsupported by an earlier runtime phase must be reported as unenforced validation evidence, not as a green control.

Weighted operation costs are possible only for exact inventory-backed operations and must be explicit integers. Unknown/input-dependent operations receive the conservative configured cost or are denied when cost cannot be determined. Byte-metering, model-token metering, and SAP dialog-work-process proof are non-goals for the first contract.

### Ordering, precedence, retries, and concurrency

The deterministic admission order is:

1. transport syntax, TLS, Host/CORS, authentication, and edge admission;
2. immutable principal/session authorization snapshot;
3. dispatch-quota admission;
4. write-safety evaluation and required local audit for selected decisions;
5. exact role-scope checks;
6. mutation-quota reservation where applicable;
7. destination/scoped admission, grants, and counters after role denial has been excluded;
8. SAP rate/concurrency queue admission;
9. SAP network start, at which point SAP-start quota and concurrency ownership become real;
10. terminal outcome recording/reconciliation.

Windowed ceilings and quotas that cover the same admission event must be evaluated as one atomic admission decision, not as independent partial consumes. A dispatch admitted under both a deployment ceiling and a per-principal quota consumes one unit in each applicable accounting dimension only after every applicable constraint has passed. Local single-process implementations should use one mutex/transaction or equivalent compare-and-commit boundary. Distributed strict modes need a single reservation envelope or compensating void/reconciliation semantics; a partial commit must not leak allowance or make a denied invocation appear admitted. Instantaneous concurrency/session slots are separate acquire/release leases rather than windowed counters and are not retroactively refunded as quota.

A client retry is a new invocation unless the calling surface explicitly implements a versioned idempotency boundary; current MCP tool semantics do not provide automatic cross-request idempotency. Therefore ordinary retries consume dispatch quota again. Retries that never start SAP network work do not consume SAP-start units. An internal transport retry that does start another SAP request consumes another SAP-start unit or must be explicitly included in the reservation cost; retry classification must not hide backend load. Cancellation while queued removes the concurrency waiter but does not rewrite the fact that dispatch admission occurred. Reservation expiry, voiding, and reconciliation must be monotonic and auditable; no automatic refund is invented for scoped one-shot authorizations, which remain deployment-owned.

Central quotas take precedence only as additional narrowing constraints. The most restrictive valid rule wins. Server ceilings cannot be raised by per-user quota configuration. If quota policy conflicts with implementation hard limits or fails validation, activation fails and the previous bundle remains active or safe baseline applies.

### Bounded failure behavior

Quota enforcement modes must be explicit per dimension:

- **strict governed** — when current global accounting cannot be determined after cache/lease expiry, governed operations fail closed;
- **bounded local approximation** — only for dimensions explicitly marked approximate by policy; each instance enforces a lower local allocation whose aggregate bound is documented, and reconciliation detects overage afterward;
- **disabled** — only when the operator intentionally configures no quota; this is visible in validation evidence and never inferred silently.

Control-plane unavailability does not erase existing validated local policy. Runtimes may continue using unexpired cached quota policy and local counters within the bundle's stated offline window. They must not silently treat unknown global usage as zero after that window. Quota-store failure is classified as strict fail-closed, bounded approximate, or operator-disabled according to the dimension; ambiguous failure is fail-closed for mutation-relevant operations.

## Dynamic tool pruning

Dynamic tool pruning is a policy-driven reduction of the exposed discovery surface per authenticated session/principal. It extends rather than replaces the existing merged static MCP deny-action projection:

- static startup/embedding deny rules still validate the active tool surface fail-fast and project deterministic omissions;
- dynamic pruning additionally evaluates verified bundle role scopes, destination/scoped admission, and environment constraints when constructing `tools/list` for a session;
- hidden tools/actions remain registered and direct calls still reach enforcement, returning fail-closed denials;
- pruning never broadens visibility beyond the statically served surface;
- if role/scope state is expired, unverifiable, or ambiguous, role-dependent privileged tools/actions are hidden rather than optimistically shown;
- transient quota exhaustion produces quota denial on invocation and is not a pruning input; hiding tools because a time-windowed counter is temporarily exhausted would make discovery depend on volatile accounting state without improving authorization.

Pruning output is deterministic for a canonical tuple of runtime surface, static policy, validated bundle generation, canonical principal identity, role assignment generation, destination/scope state, environment class, and pruning contract version. Hyperfocused/facade/fine-grained surfaces use the existing exact operation identity distinctions. Composite cache keys use canonical tuple encoding keyed by an identity-bound effective-role fingerprint rather than the raw principal identifier.

Control-plane compromise cannot use pruning to bypass enforcement because pruning is not enforcement. A malicious or malformed projection can alter visibility or cause denial of useful work, but any artifact that attempts to expose operations outside local/static/destination authority cannot authorize them because direct invocation enforcement remains conjunctive and fail-closed.

## Centralized audit integration

This design adopts `design-centralized-audit-pipeline` as the audit substrate. It does not create a competing event ordering, identity, retry, or tamper-evidence model.

Existing write-safety mutation events remain `write-safety-audit/v1` producer payloads inside the future envelope lineage. Control-plane integration adds separately versioned payload families, for example:

- bundle publication, signature verification, activation, rejection, expiry, rollback, and recovery-gap events;
- role assignment creation, use decision metadata, revocation, deletion, and offline-window expiry events;
- quota admission, reservation, commit/void, strict failure, approximate-mode use, reconciliation, and overage events;
- dynamic pruning projection metadata sufficiently bounded to reproduce the effective policy generation without copying sensitive input;
- validation preflight/postflight, activation gate, rollback, deployment health, and non-claim evidence events;
- control-plane administrative authentication/authorization decisions and operator changes.

Correlation uses the existing invocation correlation, activation, event, producer instance/stream/sequence, deployment, and ingest metadata model. Control-plane events add bundle generation, policy generation, role assignment generation, quota policy generation, validation report id/digest, and runtime receipt ids as structured fields. They do not redefine invocation correlation or activation identity and do not turn deployment identity into end-user identity.

The implemented local fail-closed audit boundary remains unchanged: required mutation evidence is written before dispatch in the default mode, deny outcomes remain denied if deny audit fails, and central outages do not retroactively invalidate admitted mutations. Control-plane administrative availability must not become a hidden requirement for every local mutation unless a future strict central-admission mode is explicitly selected and documented with its availability cost. Control-plane audit events themselves are at-least-once export evidence with sequence gaps and recovery markers, never reconstructed missing truth.

## Validated deployment operation

Validated operation means the operator can see what was validated, what evidence class supports it, what failed, and what rollback did. It does not mean SAP/BTP proof exists.

A future deployment operation has these stages:

1. **Preflight offline validation** — parse and validate bundles, schemas, signatures, monotonic generations, expiry, ceiling bounds, role/quota references, active-surface membership, pruning determinism, audit sink/exporter configuration, TLS/authentication mode, enrollment identity, and rollback references.
2. **Runtime canary activation** — activate on one bounded runtime or rehearsal instance, verify health/readiness, deterministic discovery projection, representative offline/mock decision cases, and local audit capture. Mock evidence is labeled mock evidence.
3. **Activation gate** — activate broader traffic only when required validations pass. Failed validation prevents activation; it does not partially mutate policy.
4. **Postflight evidence** — runtime receipts record bundle digest/generation, activation time, validation report digest, safe-baseline state, audit export state, and rollback bundle availability.
5. **Rollback** — publish and validate a newly issued higher-generation rollback bundle whose payload is verified against pinned last-known-good digests/generations. Monotonic anti-downgrade validation must not be bypassed by reactivating a superseded bundle generation. Rollback affects control-plane configuration and future admissions only. It never claims to undo SAP mutations, transport changes, object writes, or external side effects that already occurred.
6. **Outage recovery** — reconcile monotonic bundle/revocation generations, publish gaps, retain previous safe policy until a valid newer bundle verifies, and emit recovery evidence rather than silently widening authority.

A `control-plane-validation/v1` report is operator-visible and machine-checkable. It includes artifact digests, contract versions, validation subject, pass/fail/skipped status, exact failure classification, evidence class (`static`, `unit`, `mock`, `emulator`, `integration`, `deployment rehearsal`, or `live service`), environment fingerprint, expiry/non-repeatability caveats, and explicit non-claims. A green local or mock report cannot be represented as live SAP, BTP, XSUAA, principal-propagation, high-availability, disaster-recovery, or compliance proof.

Rollback failure semantics are bounded: if rollback validation fails, the runtime does not invent an unverified intermediate state; it either remains on the current valid bundle or enters safe baseline according to the documented deployment policy. Every rollback decision emits audit/validation evidence. Expired last-known-good bundles are not resurrected as privileged authority merely because they were once valid.

## Phased implementation design

Implementation should proceed in small independently verifiable slices. These are design phases only and are not implemented by this change:

1. **Phase 0 — current baseline inventory**: preserve and test the merged write-policy, static pruning, audit, admission, quota, concurrency, REST/OpenAPI, deployment, and compatibility-evidence boundaries. No hosted behavior is implied.
2. **Phase 1 — offline contracts and validators**: define JSON schemas/types, canonical serialization, signed bundle verification, deterministic effective-policy resolver, validation-report schema, golden vectors, malformed input tests, and compromise/downgrade tests. This phase requires no SAP, cloud, or hosted credentials.
3. **Phase 2 — runtime bundle consumption and dynamic pruning**: enrollment-free local bundle loading or reference enrollment, activation/cache/expiry behavior, immutable authorization snapshots, safe baseline, dynamic `tools/list` projection, direct-call enforcement regression, and rollback rehearsal using mock bundles.
4. **Phase 3 — quota accounting adapters**: implement local governed accounting first, then a reference distributed/mock store with strict and bounded-approximate failure modes, reservation reconciliation, cancellation tests, retry tests, and multi-instance exposure documentation.
5. **Phase 4 — control-plane audit integration**: after the centralized audit pipeline's offline verifier/exporter phases, add control-plane payload types, receipts, sequence-gap handling, and audit review queries. Emulator evidence remains emulator-only.
6. **Phase 5 — deployment validation operator workflow**: implement preflight/canary/postflight/rollback tooling and operator-visible reports using local/mock/deployment-rehearsal evidence. Validate failure injection and expired-bundle behavior.
7. **Phase 6 — reference hosted control-plane service**: implement the narrowest useful control-plane API, operator administration, signing/enrollment integration, and multi-instance recovery in a reference deployment. Multi-tenant SaaS hardening remains separate.
8. **Phase 7 — SAP/BTP validation boundary**: only after official environment, credentials, security review, and test plan exist, validate Destination Service/Cloud Connector/XSUAA/principal-propagation and label live evidence separately. No such evidence exists now.

Each phase must preserve existing fail-closed write policy, static pruning/direct-call enforcement, local audit semantics, REST write absence until separately designed, truthful compatibility evidence, and explicit validation boundaries.

## Risks and mitigations

- **Control-plane compromise** — mitigate with signed immutable bundles, monotonic generations, expiry, key rotation/revocation procedures, local verification, conjunctive authority, safe baseline, and audit evidence. Residual risk: signing-key compromise can still cause denial or attempt authority manipulation within operator envelope; it is never treated as impossible.
- **Availability coupling** — mitigate by offline windows and cached verified policy. Residual risk: strict governed modes intentionally reduce availability when evidence is stale; this must be operator-visible.
- **Distributed quota inaccuracy** — mitigate with explicit strict vs bounded-approximate modes and reconciliation. Residual risk: approximate modes can over-admit within documented bounds and must not be sold as exact global enforcement.
- **Revocation lag** — mitigate with short offline windows for privileged scopes, monotonic revocation generations, receipts, and safe baseline. Residual risk: no instantaneous global revocation is claimed.
- **Confused deputy** — mitigate by immutable trusted identity snapshots, no self-asserted principal input, destination scoping, and separation from SAP authorization. Residual risk: deployments that trust forged proxy headers or shared bearer credentials cannot manufacture trustworthy per-user identity.
- **Audit completeness** — mitigate by local fail-closed mutation capture, sequence gaps, receipts, and tamper-evidence layers. Residual risk: events never captured cannot be reconstructed; exactly-once global ordering is not claimed.
- **Operator overclaiming** — mitigate with evidence-class labels, non-claims in validation reports, website language, and strict validation. Residual risk: downstream deployments may still misrepresent evidence; repository documentation cannot prevent that.

## Non-goals

- No universal write gateway, inline SAP mutation proxy, or ambient SDK/plugin sandbox.
- No weakening of existing local write-safety fail-closed behavior.
- No claim that dynamic discovery pruning alone is authorization.
- No global exact quota, distributed ceiling, high-availability service, multi-tenant SaaS isolation, or instantaneous revocation claim in early phases.
- No SAP BTP service integration details, principal propagation, XSUAA validation, or live SAP evidence.
- No compliance/certification claim, including SOC 2, ISO/IEC 27001, GDPR, HIPAA, PCI, SAP certification, legal compliance, enterprise readiness, or production-grade validation.
- No implementation in this design slice.
