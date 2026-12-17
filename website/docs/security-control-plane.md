---
title: Hosted operator control plane design
description: Proposed ARC-style hosted operator governance layer for server ceilings, identity-aware scopes, quotas, dynamic tool pruning, centralized audit integration, and validated deployment operation.
---

# Hosted operator control plane design

This page describes the hosted operator control-plane trust design and the
**local reference implementation now present in this repository**. The
implementation is evidence for narrow service contracts and operator flows; it
is not a production hosted service, production hardening validation, SAP BTP or
XSUAA integration, HA/DR proof, compliance evidence, or a multi-tenant SaaS
isolation claim.

The current repository already has meaningful local controls: a shared
write-policy evaluator, MCP read-only-safe write enforcement, exact static
deny-action validation and discovery projection, explicit opt-in SDK/service
enforcement, an optional local write-safety audit sink, hardened Streamable
HTTP MCP admission, edge rate limits, optional local per-principal tool-call
quotas, per-handler SAP concurrency bounds, and a read-only REST/OpenAPI object
surface. Those controls are documented in the [security posture](/security),
[centralized audit pipeline design](/security-audit-pipeline),
[REST API and OpenAPI](/rest-api), and
[compatibility evidence](/compatibility) pages.

What still does **not** exist is a production hosted ARC-style operator
governance plane that centrally manages all of those controls across live
deployments. The implemented reference service is deliberately narrower than
that target design.

## Implemented local reference behavior

`@abapify/adt-services` contains a transport-independent hosted control-plane
service core. It supports strict signed-bundle publication, artifact
inspection, activation assignment in control-plane reference state, runtime
enrollment, instance-credential-authenticated heartbeats and recovery
observations, recovery posture reconciliation, deterministic operator backup
export, restore rehearsal, explicit restore, redacted support/status evidence,
and additive best-effort audit evidence through the existing audit seam.
Authorization uses injected typed operator identity with tenant bindings and
separated roles; operation bodies are never accepted as operator identity,
role, tenant, credential, or permission evidence. Local persistence is the
bounded atomic single-process JSON reference store. Independently constructed
service instances sharing one store must be exposed through one serialized
logical writer; the reference HTTP adapter provides that serialization, while
distributed or multi-writer authority remains unclaimed.

`@abapify/adt-server` exposes those operations only when explicit
`controlPlane` server configuration is supplied. Without that configuration
control-plane paths return unavailable/not-found behavior rather than opening
an unauthenticated surface. The HTTP adapter is intentionally thin: deployment
configuration supplies a service-core factory and an operator authentication
hook, while validation, tenant/role authorization, mutation, recovery,
backup/restore, and audit semantics remain in the service core. Control-plane
operator authentication is independent of the existing boolean REST bearer
surface rather than implicitly inherited from it. The adapter
adds a bounded JSON body cap, a process-local fixed-window admission limit,
and serialized bounded execution for this reference API.

Implemented versioned HTTP routes are:

- `GET /v1/control-plane/status` — redacted support/status evidence for a
  `support_reader` operator;
- `POST /v1/control-plane/bundles` — publication by a `bundle_publisher`;
- `GET /v1/control-plane/bundles/{artifactDigest}` — redacted artifact
  inspection by a `support_reader`;
- `POST /v1/control-plane/activation-assignments` — reference-state
  activation assignment by an `activation_manager`;
- `POST /v1/control-plane/enrollments` — enrollment administration by an
  `enrollment_admin`;
- `POST /v1/control-plane/heartbeats` and
  `POST /v1/control-plane/recovery-observations` — runtime-instance evidence
  authenticated by the enrolled instance credential in the service core;
- `GET /v1/control-plane/recovery-posture` — posture reads by a
  `recovery_observer`;
- `POST /v1/control-plane/backups:export` and
  `POST /v1/control-plane/restore-rehearsals` — backup-operator export and
  validation-only rehearsal;
- `POST /v1/control-plane/restores` — explicit restore by an `operator_admin`
  because restore replaces cross-domain enrollment and activation evidence.

Recovery reconciliation distinguishes `matches-authority`,
`not-current-authority`, `unknown-higher-generation`, `digest-conflict`,
`generation-gap`, and `expired-lease`. A published but unassigned artifact is
never current authority; only the newest explicit activation assignment can
match authority. Expired activation evidence remains historical evidence but is
not exposed as current assignment and cannot match current authority.

The reference abuse bounds are independent ceilings, not a capacity guarantee:
contract input is limited to 16 retained bundle artifacts, 256 items per
operational collection, 12 JSON levels, 4096 JSON nodes, and 256-byte strings.
Persisted operational state reserves 135 of those nodes for the deterministic
backup envelope and worst-case artifact metadata duplication so every accepted
valid state can also be rehearsed as its exported backup. The JSON store
defaults to 1 MiB and is hard-capped at 16 MiB; HTTP JSON bodies default to 1
MiB and are hard-capped at 4 MiB. At most four request bodies are read
concurrently by default (hard-capped at 32), so incomplete body uploads cannot
consume either unbounded memory or the serialized service-operation runner.
Automatic heartbeat recovery telemetry is retained only within its collection
bound, so an accepted lease renewal does not depend on evidence-ledger capacity
and never evicts existing recovery evidence. At the bound the heartbeat response
returns the observation explicitly labeled `not-retained-capacity-bound`.
Direct recovery-observation recording fails closed at that collection bound
rather than overwriting evidence. Operational heartbeat and activation ledgers
retain bounded newest entries. Heartbeat replay rejection is therefore
bounded best-effort idempotency evidence within the retained ledger, not
indefinite anti-replay protection. The JSON store and backup digests are
deterministic corruption/consistency evidence, not cryptographic
authentication of the file or backup at rest. Operators must protect store and
backup confidentiality and integrity through deployment custody. Instance and
operator credentials must be independent cryptographically random high-entropy
machine secrets; verifier digests are not password hashing and must not be
used to protect reused or low-entropy passwords.

The reference listener is plaintext HTTP like the rest of the local sidecar.
Bind it to a trusted loopback/interface or place it behind a deployment-owned
TLS-terminating authenticated proxy; direct remote plaintext exposure of
operator bearer credentials or instance credentials is outside the validated
boundary.

Transport responses redact ordinary artifact inspection and publication output
by omitting retained signed-bundle payloads. Enrollment transport receipts omit
credential verifier digests. Backup export is different because the backup
contract itself is an operator-confidential document that must retain signed
bundle artifacts so restore can revalidate them; custody and confidentiality of
that exported document remain operator-owned. Restore rehearsal revalidates
artifact signatures with externally configured trust anchors. Active authority
must also validate at rehearsal time; expired unassigned artifacts can remain
anti-downgrade evidence without becoming authority. Restore also fails closed
rather than replacing a newer enrolled instance credential with an older
rotated-out credential, erasing current enrollment anti-resurrection evidence,
rolling back a heartbeat lease, reactivating the same expired lease, or moving
the newest activation assignment backward. No interface intentionally
returns raw private keys, signing secrets, bearer tokens, operator credentials,
raw instance credentials, mounted file paths, or credential values in responses
or errors. Authentication and tenant/role failures use bounded uniform HTTP
failures and do not reveal unrelated resource existence.

These are exact non-claims for the implemented reference behavior:

- no production hardening or production hosted-service validation;
- no validated multi-tenant SaaS isolation, including identical-anchor
  operator misconfiguration;
- no HA/DR, disaster-recovery, compliance, or certification evidence;
- no live SAP, SAP BTP, XSUAA, or live-deployment evidence;
- no KMS/HSM, signing-key custody, or production backup execution;
- no distributed exact quota, distributed exact control-plane authority, or
  cross-process persistence safety;
- activation assignment is control-plane reference-state administration, not
  proof of direct runtime mutation.

## Current state versus proposed state

| Concern                        | Current repository state                                                                                                                                                           | Proposed control-plane behavior                                                                                                                                                              |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server ceilings                | Implementation-validated local ceilings exist for HTTP admission, optional user dispatch quota, and per-handler SAP concurrency. Independent instances do not coordinate globally. | Signed, versioned server-ceiling profiles distributed to enrolled runtimes, with explicit precedence, hard implementation maxima, rollback, and truthful multi-instance exposure.            |
| Identity-aware role scopes     | Write policy supports object/package/transport scopes and exact operation inventory. MCP authentication modes exist, but there is no central role governance plane.                | Centrally authored role scopes bound to trusted authenticated principal, agent/workload, destination, environment, and generation metadata. Scopes narrow local policy; they never widen it. |
| Per-user quota policy          | Streamable HTTP MCP has an optional local fixed-window per-principal tool-call quota, disabled by default. It is per HTTP handler and not hosted governance.                       | Versioned central quota policy with strict or explicitly bounded approximate accounting, retry/cancellation semantics, reconciliation evidence, and failure-mode selection.                  |
| Dynamic tool pruning           | Static startup/embedding `denyActions` rules prune MCP `tools/list`; direct calls still fail closed. There is no per-principal dynamic pruning.                                    | Per-session/per-principal discovery projection derived from verified policy bundles and role scopes. Pruning remains non-authoritative; direct calls still reach enforcement.                |
| Centralized audit              | A local JSONL write-safety sink exists when configured. A centralized tamper-evident pipeline is designed, not implemented.                                                        | Control-plane administrative, distribution, quota, pruning, validation, and rollback events extend the same audit-envelope lineage rather than creating a conflicting audit model.           |
| Validated deployment operation | Deployment documentation covers TLS, reverse proxies, authentication, local smoke checks, and container examples. No validated hosted BTP operation exists.                        | Signed bundle activation with preflight/canary/postflight evidence, operator-visible validation reports, rollback to last-known-good configuration, and explicit evidence classes.           |

## Trust and enforcement boundaries

The target architecture separates the control plane from local data-plane
runtimes. The control plane distributes signed policy, gathers evidence, and
coordinates recovery. Local runtimes still enforce invocation admission.

Effective authority is conjunctive:

```text
implementation hard safety limits
AND server/deployment ceilings
AND existing local write-safety policy and exact inventory
AND destination/scoped execution authorization where applicable
AND trusted identity/session binding
AND control-plane role scope
AND applicable quota/capacity admission
AND SAP system authorization
```

No layer can widen another layer. A role cannot enable a write while local
write safety is read-only. A positive quota cannot authorize a denied mutation.
A hidden tool is not authorized merely because it is hidden or shown. REST/MCP
authentication is not write authorization. Control-plane approval is not SAP
authorization.

### Local fail-closed decisions

The runtime must continue to own:

- signature, schema, generation, expiry, and deployment-selector verification
  for policy bundles;
- immutable identity/policy snapshots for sessions and invocations;
- write-safety evaluation, exact inventory lookup, effective-transport
  re-evaluation, audit selection, and local audit failure handling;
- quota admission when validated cached policy and required accounting state
  are available;
- SAP concurrency queueing, cancellation, and slot release;
- direct-call denial for tools/actions hidden from discovery;
- fallback to safe baseline when role-dependent authority is expired, revoked,
  unverifiable, or ambiguous.

### Control-plane distribution and recovery decisions

The future control plane may own:

- deployment enrollment and workload credential rotation;
- publication, versioning, signing, activation, rollback, and retention of
  policy bundles;
- role assignment, quota policy, ceiling policy, and revocation generation;
- collection of runtime receipts, validation reports, and audit export health;
- monotonic generation reconciliation after outages.

Control-plane compromise must not silently bypass local enforcement. Signed
artifacts are verified locally, local explicit deny rules remain effective,
and invalid or missing governance material narrows authority or fails closed.
Signing-key trust is anchored through deployment enrollment or operator-approved
rotation continuity; a bundle cannot become trusted merely because it carries
or names a key. A signing-key compromise is still a real incident; signatures
are evidence of key-controlled artifact integrity, not proof that the key was
uncompromised or that policy contents are correct.

Control-plane operator authority is separate from runtime caller authority.
Enrollment, policy authoring, signing/publication, role assignment, quota and
ceiling administration, validation/rollback operation, and audit review are
distinct capabilities rather than one implicit owner permission. High-risk
administration records actor, artifact generation, and approval lineage;
operator authentication is not SAP authority, and administrative access cannot
rewrite canonical audit evidence.

## Identity, roles, revocation, and confused-deputy limits

The design distinguishes these identity classes:

- **authenticated principal** — established by trusted transport
  authentication such as OIDC/JWT or a correctly deployed trusted proxy;
- **agent identity** — the MCP client or automation workload, attested only
  when a trusted client/deployment boundary exists;
- **workload/deployment identity** — the enrolled runtime instance, not an end
  user;
- **SAP connection identity** — the credential actually used to establish the
  SAP connection, retained as connection metadata rather than promoted to
  end-user proof;
- **role assignment** — control-plane metadata linking trusted identity to a
  role under generation, expiry, revocation, and offline-window semantics.

Canonical principal identity is a structured tuple such as identity kind,
issuer/authority, subject, and trusted proxy/deployment namespace where
applicable. Mutable display names are not identity keys, and the same subject
under different issuers or proxy namespaces is a different principal.
Principal or agent names inside tool input are self-asserted input and are not
authorization identity. Shared bearer credentials and identity-less sessions
map only to explicit anonymous/credential buckets. A local CLI or stdio MCP
execution does not gain person identity merely from an operating-system user,
self-declared client metadata, or SAP connection username; person- or
group-dependent scopes fail closed there unless a future trusted identity
flow exists. Role and quota decisions use the immutable authentication
snapshot established at session or request admission; later credentials do not
silently rewrite that snapshot.

Group and role mappings need trusted source and generation evidence; group
names in tool input are self-asserted input. Distributed bundles carry only
the decision data required by the target runtime and must not contain SAP
passwords, bearer tokens, signing private keys, source code, arbitrary tool
input, or credentials. Keyed pseudonyms can reduce direct identifier exposure
but remain linkable while key material exists; they are not anonymity.

Confused-deputy protection means the control plane cannot instruct a runtime
to use server-owned SAP authority merely because a caller asks it to. Existing
destination/scoped credential, lease, grant, and outcome machinery remains a
separate boundary, and SAP authorization remains independent.

When role enforcement is active, mutation-risk operations — writes,
activation, transport mutation, destructive delete, and external side effects —
require positive matching role evidence. Reads do not require positive role
evidence by default, but explicit role denies and narrower object, package,
transport, destination, or environment constraints still apply.

Revocation is bounded rather than instantaneous. Assignments carry monotonic
generations, expiry, revocation state, and maximum offline-use windows. After
those windows, privileged role-dependent authority is removed and the runtime
uses safe baseline or denies. Safe baseline is narrower, not broader: its
built-in floor exists independently of bundle validity and keeps only
operations that both local write policy allows and exact inventory either
classifies with `riskClass: 'read'` or binds as the transport-control
session lifecycle required to establish and release those read sessions. A valid bundle may narrow that floor further but cannot
broaden it; after expiry or offline-window exhaustion, stale bundle material
does not preserve privileged authority. Deletion removes
future grants and derived lookup copies according to policy; it does not
rewrite integrity-protected historical audit evidence.

Caller-facing errors use stable bounded classifications. They must not reveal
whether hidden principals, deployments, roles, or bundles exist, and must not
echo secrets, object names, package names, transport numbers, source, URLs, or
raw tool input. Detailed diagnostics belong in authorized operator/audit
channels.

## Server ceilings and centrally governed quotas

Server ceilings and user quotas are related but distinct:

- ceilings bound deployment capacity and blast radius;
- quotas allocate admission among authenticated principals, roles, or explicit
  anonymous buckets;
- SAP concurrency is instantaneous capacity control, not a windowed fairness
  quota.

Proposed accounting dimensions include edge admission rate, cross-surface
command/tool/operation invocation admissions, SAP network starts, mutation dispatch attempts, concurrent SAP work,
concurrent sessions, queue occupancy/wait, and control-plane API operations.
Dimensions declare surface applicability: HTTP edge/session limits do not
become evidence for CLI, stdio MCP has no HTTP session registry, and an
unsupported dimension must be reported as unenforced rather than green. The
first contract does not claim byte metering, model-token metering, or SAP
dialog-work-process proof.

Precedence is deterministic: implementation hard limits first, then operator
server ceiling, destination/deployment ceiling, role ceiling, per-principal
quota, and existing dynamic constraints. The most restrictive valid value
wins. A distributed bundle cannot raise implementation maxima. Before
distributed enforcement exists, independent instances are documented as
independent local ceilings rather than exact global enforcement.

The proposed admission order is:

1. transport syntax, TLS, Host/CORS, authentication, and edge admission;
2. immutable principal/session authorization snapshot;
3. dispatch-quota admission;
4. write-safety evaluation and required local audit;
5. exact role-scope checks;
6. mutation-quota reservation where applicable;
7. destination/scoped admission, grants, and counters after role denial has
   been excluded;
8. SAP rate/concurrency queue admission;
9. SAP network start.

Windowed ceilings and quotas covering the same event are one atomic admission
decision, not independent partial consumes. Evidence freshness, fixed-window
currency, deterministic authority expiry, and capacity are evaluated at
serialized transaction execution time rather than merely caller submission
time. Distributed strict modes need a single reservation envelope or
compensating void/reconciliation evidence; a partial commit must not leak
allowance or make a denied invocation look admitted. Concurrency and session
slots are acquire/release leases captured immutably at acquisition, not
windowed quota refunds.

A client retry is a new invocation unless a future versioned idempotency
contract says otherwise. Dispatch quota therefore counts ordinary retries.
Calls denied before client resolution do not consume SAP-start quota. An
automatic internal retry that starts another SAP request must consume or be
explicitly reserved as another SAP-start unit; retry classification cannot
hide backend load. Cancellation while waiting for concurrency removes the
waiter but does not rewrite dispatch admission history. Mutation reservations
must be committed,
voided, or expired explicitly; no silent refund is invented for
deployment-owned one-shot scoped authorization.

Every quota dimension must declare one of three behaviors:

- **strict governed** — fail closed when authoritative accounting is unavailable
  after the permitted cache/lease window;
- **bounded local approximation** — enforce documented per-instance allocations
  and reconcile overage afterward without calling the result exact;
- **disabled** — an intentional operator choice visible in validation evidence,
  never a silent fallback.

### Reference accounting adapter evidence boundary

The repository now contains bounded local quota-accounting adapters and a
mock distributed-store adapter as implementation evidence for these semantics.
They are not a hosted control-plane service, production distributed quota
system, enrollment flow, or live SAP/BTP validation. Exact in-memory accounting
is local to one runtime instance. If several independent instances use the
same nominal limit, aggregate exposure is approximately the number of instances
multiplied by each instance's configured `localAllocation` or local ceiling,
plus explicitly labeled reconciliation lag; it must never be presented as exact
global usage. The mock distributed store and its failure controls are exposed
only through the explicit `@abapify/adt-services/testing` test surface, not the
production root API. It proves transaction semantics only in an emulator.
Unknown global usage after an offline evidence window expires is unknown, not
zero.

The in-memory ledger is exact only while that process remains alive. A process
restart or crash loses local window and reservation state; that restart is an
operator-visible exposure boundary, not durable crash recovery or proof that
prior consumption did not exist. Production strict distributed accounting must
therefore use a real durable consistent store in a later hosted-service phase.

Production MCP wiring in this slice is deliberately narrow: non-destination
MCP invocation-dispatch quota can run as an additional pre-write-safety
narrowing layer only after trusted outer admission has passed, so an
unauthenticated or edge-denied caller cannot burn a victim principal's quota.
Mutation-reservation finalization and SAP network-start production transport
wiring are not claimed there. The explicit network-start adapter is tested at a
mock transport seam and must be composed once per real network attempt by any
future production transport integration. It enforces deterministic authority
expiry inside the serialized accounting transaction and performs a final
post-admission authority check before invoking caller-owned network work. If
authority expires in that final gap, dispatch is denied; already committed
accounting is conservative exposure evidence, not proof that network work
started, and rollback is not fabricated.

## Dynamic tool pruning

Dynamic pruning is a reduction of what a particular authenticated session sees
in `tools/list`. It is not authorization by obscurity.

The future mechanism builds on the existing static projection:

1. static active-surface validation and explicit deny rules continue to define
   the maximum served surface;
2. dynamic pruning then applies verified bundle generation, canonical
   principal identity, role assignment generation, destination/scope state,
   and environment constraints; cache keys use an identity-bound effective-role
   fingerprint rather than raw principal identifiers;
3. privileged tools/actions are hidden when required scope evidence is expired,
   unverifiable, or ambiguous;
4. direct calls to hidden operations still reach write-safety and scope
   enforcement and fail closed when not allowed;
5. pruning never makes an unserved or statically denied operation callable.

Transient quota exhaustion is an invocation denial, not a pruning input.
Hiding tools because a time-windowed counter is temporarily exhausted would
make discovery depend on volatile accounting state without improving
authorization.

## Centralized audit integration

The control plane must use the
[centralized audit pipeline design](/security-audit-pipeline). It does not get
a parallel ordering, retry, identity, or tamper-evidence model. A local phase-4
implementation slice can emit reference control-plane audit envelopes when an
optional capture hook is configured at real `adt-services` seams for bundle activation/rejection/rollback rehearsal,
validation-report evidence, dynamic-pruning projection generation, and quota
admission/reservation/commit/void/reconciliation. This is best-effort local
runtime evidence with explicit capture-failure health, not centralized audit
coverage. Role administration and operator administration remain contract-only
or explicitly unwired evidence in this slice because no production runtime
operations exist for them.

Existing mutation decisions remain write-safety producer events in the future
envelope lineage. New control-plane payload families can cover:

- bundle publication, verification, activation, rejection, expiry, rollback,
  and recovery gaps;
- role assignment creation, use, revocation, deletion, and offline-window
  expiry;
- quota admission, reservation, commit/void, strict failure, approximate-mode
  use, reconciliation, and overage;
- deterministic pruning inputs and generations without copying sensitive tool
  input;
- preflight, canary, activation gate, postflight, rollback, and deployment
  health evidence;
- control-plane administrative authentication, authorization, and operator
  changes.

Audit correlation uses the established invocation correlation, activation,
event identity, producer stream/sequence, deployment identity, and collector
receipt model. Control-plane fields add bundle, role, quota, validation, and
receipt generations. They do not turn producer or workload identity into
end-user identity. The implemented reference collector is in-memory mock
evidence only; receipts prove acceptance into that adapter and nothing about
production persistence, WORM retention, central availability, SIEM export, or
compliance.

The implemented local mutation-audit boundary remains unchanged: required
mutation evidence is captured before dispatch in the default fail-closed mode;
failure to audit a deny never converts it into an allow; central collection
failure does not retroactively rewrite an already admitted mutation. Recovery
markers can prove that capture or export gaps occurred, but cannot reconstruct
events that were never captured.

## Validated deployment operation

Validated operation means an operator can inspect evidence for exactly what
was checked. It does not mean live SAP/BTP evidence exists today.

A local phase-5 workflow implementation now exists in
`@abapify/adt-services` through
`runControlPlaneDeploymentValidationWorkflow` and
`runControlPlaneRollbackValidationWorkflow`. It composes the existing strict
bundle validator and atomic `ControlPlaneBundleRuntime.activateBundle` path;
it does not introduce a hosted control-plane service or operator console.
Preflight validation is non-mutating. Canary/rollback rehearsal uses an
isolated in-memory runtime clone and is explicitly mock/deployment-rehearsal
evidence. Production mutation occurs only after the fail-closed activation
gate and only through the existing atomic runtime activation behavior. Signed
required validation gates are operation-aware: a gate the selected deployment
or rollback operation cannot truthfully produce fails closed, and rollback
metadata cannot enter the deployment canary path. Activation remains bound to
the immutable candidate/evidence snapshot that passed rehearsal; evidence that
cannot be represented consistently as cloneable contract data fails before
rehearsal rather than passing preflight and failing only at commit. One
runtime reference captured at workflow entry serves rehearsal, activation,
postflight, and audit evidence. Activation
and postflight stages are explicitly `local_runtime` evidence, not
static offline proof or live-service health. Postflight receipts expose actual
process-local artifact, authority or safe-baseline, audit-capture, and
rollback-availability evidence; authority evidence is refreshed after
postflight hooks and carries its process-local `authorityObservedAt`
observation boundary, missing core evidence is explicit, and authority-read
failure after mutation preserves the real no-undo boundary rather than becoming
green. Typed rehearsal hooks
can inject
canary, postflight, and rollback-rehearsal failures for local testing. Their
registrations are copied into frozen validated entries before callbacks run;
callers do not need to freeze registration objects themselves. Hook results
must be closed synchronous data shapes; malformed or asynchronous results are
invalid evidence, never pass evidence. Their
failure evidence is classified and bounded, and it is never production health
or live SAP evidence.

The workflow report contract is
`control-plane-deployment-validation-workflow/v1`. It is strict,
machine-checkable canonical JSON evidence with artifact generations, digests,
schema versions, per-stage status/failure classifications, evidence classes,
expiry/non-repeatability caveats, optional operator environment fingerprint,
and fixed non-claims. Strict validation rejects accessor/non-data properties
and keeps hostile nested input within an explicit traversal budget before
canonicalization. It omits raw bundle payloads, source, credentials,
URLs, arbitrary tool input, unverified principal claims, and hook exception
text. When the runtime audit capture hook is configured, the workflow uses
the existing deployment-validation audit actions `preflight`, `canary`,
`postflight`, and `rollback_rehearsal`; capture failure remains explicit
best-effort local evidence and never changes activation or rollback authority
decisions.

Rollback remains rehearsal-first and monotonic: only a newly issued
higher-generation rollback bundle validated against external unexpired
last-known-good pins may activate. The public rollback runtime entry itself
also rejects bundles without rollback target metadata before mutation. A
superseded generation is never
reactivated directly, expired last-known-good privilege is never resurrected,
and rollback affects future control-plane admissions only. It does not undo
SAP mutations, transport changes, object writes, or external side effects.

The target deployment flow remains:

1. **Preflight** — validate schemas, signatures, monotonic generations,
   expiry, ceiling bounds, role/quota references, active-surface membership,
   audit configuration, TLS/authentication posture, enrollment identity, and
   rollback references.
2. **Bounded rehearsal or canary** — activate on one bounded runtime, verify
   health/readiness, deterministic discovery projection, representative offline
   or mock decisions, and local audit capture. Mock evidence remains mock
   evidence.
3. **Activation gate** — failed validation prevents activation; partial policy
   mutation is not a success state.
4. **Postflight receipts** — record bundle digest/generation, activation time,
   validation report digest, safe-baseline state, audit export state, and
   rollback availability.
5. **Rollback** — validate and activate a newly issued higher-generation
   rollback bundle whose payload is pinned to last-known-good digests or
   generations. Superseded bundle generations are not reactivated directly.
   Rollback affects future control-plane admissions only; it does not undo SAP
   writes, transport changes, object mutations, or external side effects
   already made.
6. **Outage recovery** — reconcile monotonic generations, emit gap evidence,
   and retain the previous valid or safe-baseline posture instead of silently
   widening authority.

A validation report must identify artifact digests, contract versions,
pass/fail/skipped checks, failure classes, environment fingerprint, expiry or
non-repeatability caveats, and evidence class: static, unit, mock, emulator,
integration, deployment rehearsal, or live service. Local and mock evidence
cannot be represented as live SAP, SAP BTP, XSUAA principal-propagation,
high-availability, disaster-recovery, compliance, certification, or enterprise
proof.

## Implementation phases

The design is intentionally split into independently verifiable slices. Early
local/runtime contract slices now exist, but the hosted-service and live SAP/BTP
phases remain future work:

1. Preserve and inventory the current merged baseline.
2. Build offline contract schemas, canonical serialization, signed-bundle
   verification, deterministic policy resolution, validation-report models,
   and golden/compromise tests.
3. Implement runtime bundle consumption, safe baseline, rollback rehearsal,
   immutable authorization snapshots, and dynamic per-session discovery
   projection.
4. Implement governed quota accounting adapters with strict and bounded
   approximation modes, reconciliation, retry/cancellation tests, and
   multi-instance exposure evidence.
5. Integrate control-plane audit payloads at real local runtime seams; the
   current implementation remains best-effort local evidence, not centralized
   production audit.
6. Implement deployment preflight/canary/postflight/rollback tooling and
   operator-visible reports; the current implementation is the local/mock
   workflow described above, without a hosted operator surface.
7. Implement a narrow reference hosted control-plane service and prove its
   deployment operations before considering multi-tenant SaaS hardening. This
   remains future work.
8. Validate SAP BTP/XSUAA/Destination Service/Cloud Connector/principal
   propagation only when official documentation, credentials, security review,
   and a live validation environment exist.

## Explicit non-goals

This design does not implement or claim:

- a hosted multi-tenant control-plane service;
- a universal write gateway, inline SAP mutation proxy, or ambient SDK/plugin
  sandbox;
- exact global quota or distributed server ceilings in early phases;
- instantaneous global revocation;
- SAP BTP operation, XSUAA principal propagation, or live SAP validation;
- high availability, disaster recovery, enterprise readiness, certification,
  legal compliance, or audit sufficiency;
- any weakening of the existing fail-closed write-policy or local audit
  behavior.

The full normative design is maintained in the repository under
`openspec/changes/design-hosted-operator-control-plane/`.
