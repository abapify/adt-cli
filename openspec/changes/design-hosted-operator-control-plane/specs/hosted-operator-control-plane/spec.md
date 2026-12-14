## ADDED Requirements

### Requirement: Truthful hosted control-plane design boundary

The hosted operator control-plane architecture SHALL be represented as proposed future work until separately implemented and validated. Public documentation SHALL distinguish the existing merged local write-policy, audit, MCP admission, quota, concurrency, static pruning, REST/OpenAPI, deployment, and compatibility-evidence behavior from the proposed hosted control plane.

#### Scenario: Reader can distinguish current controls from future governance

- **WHEN** an operator reads the control-plane design or security documentation
- **THEN** the operator can identify that local write enforcement, static pruning, local audit, optional local quotas, and read-only REST behavior exist today while hosted governance remains proposed future work

#### Scenario: Design approval is not implementation evidence

- **WHEN** this design change is accepted
- **THEN** no reader can truthfully infer that a hosted service, enrollment server, distributed quota store, dynamic runtime pruning engine, central collector, SAP BTP deployment, or live validation environment exists

### Requirement: Conjunctive authority and fail-closed enforcement boundary

The target design SHALL define effective authority as the conjunction of implementation hard limits, server ceilings, existing write-safety policy, destination/scoped authorization, trusted identity binding, control-plane role scope, quota admission, and SAP authorization. A control-plane artifact SHALL NOT widen local runtime authority or bypass existing fail-closed enforcement.

#### Scenario: Role cannot widen read-only local policy

- **WHEN** local write-safety policy denies writes and a future control-plane role scope allows a write operation
- **THEN** the effective decision remains deny

#### Scenario: Quota cannot authorize a denied mutation

- **WHEN** a principal has remaining quota but write safety or scoped authorization denies a mutation
- **THEN** the mutation is denied before SAP dispatch

#### Scenario: Control-plane distribution failure cannot silently expand authority

- **WHEN** a signed bundle, role assignment, or quota artifact is missing, invalid, expired, revoked, or unverifiable
- **THEN** role-dependent authority narrows to the documented safe baseline or fails closed rather than falling back to a permissive default

### Requirement: Separate local, distribution, and hosted-service ownership

The design SHALL classify decisions as local fail-closed runtime decisions, control-plane distribution/recovery decisions, or future hosted-service work. It SHALL NOT collapse these ownership boundaries into an undefined central service.

#### Scenario: Local decisions remain available offline within explicit bounds

- **WHEN** a runtime has a valid unexpired cached policy bundle and the control plane becomes unavailable
- **THEN** local write-policy evaluation, direct-call enforcement, audit capture, and locally accountable admission continue according to the bundle's explicit offline semantics

#### Scenario: Hosted-service hardening is not preemptively claimed

- **WHEN** multi-tenant isolation, backup/restore, disaster recovery, support operations, or abuse resistance are discussed
- **THEN** they remain future hosted-service work until separately designed and validated

### Requirement: Control-plane operator authority is separated and audited

Control-plane administration SHALL distinguish enrollment, policy authoring, signing/publication, role assignment, quota/ceiling administration, validation/rollback operation, and audit review. Administrative authentication SHALL NOT be runtime write authorization, and administrative roles SHALL NOT be able to rewrite canonical audit evidence.

#### Scenario: Operator credential is not SAP authority

- **WHEN** a control-plane operator authenticates to administer policy
- **THEN** that authentication alone does not authorize any SAP object mutation or SAP connection use

#### Scenario: High-risk administration has approval lineage

- **WHEN** signing-key rotation, production bundle activation, broad write-role assignment, or compromise rollback occurs
- **THEN** audit evidence records the authenticated actor, artifact generation, and required approval/rejection lineage according to deployment policy

### Requirement: Versioned control-plane contract families

The target design SHALL define independently versioned contract families for signed policy bundles, identity/role scopes, quotas, dynamic pruning, validation evidence, and control-plane audit payloads. Consumers SHALL reject unknown major versions. Composite keys SHALL use structured tuples or canonical encoding rather than ambiguous bare string concatenation.

#### Scenario: Unknown contract version is rejected

- **WHEN** a runtime or validator receives a control-plane artifact whose major contract version it does not implement
- **THEN** it rejects the artifact loudly rather than partially interpreting it

#### Scenario: Composite identity key remains unambiguous

- **WHEN** two identity tuples differ only in tuple boundaries
- **THEN** their canonical encoded keys remain distinct before any hashing or storage indexing

### Requirement: Signed immutable policy bundles and compromise containment

Policy distribution SHALL use immutable signed bundles carrying identity, deployment selector, monotonic generation, activation/expiry times, optional safe-baseline overlay, rollback target metadata, policy generations, canonical digest, and signature metadata. Runtime verification SHALL fail loudly for malformed, contradictory, expired, superseded, or incorrectly targeted bundles.

#### Scenario: Invalid replacement bundle is not activated

- **WHEN** a newly distributed bundle has an invalid signature, non-monotonic generation, malformed ceiling, or wrong deployment selector
- **THEN** the runtime keeps the current valid bundle or enters safe baseline according to validated rollback policy and records the rejection

#### Scenario: Signature meaning remains bounded

- **WHEN** a bundle signature verifies
- **THEN** the evidence supports only that whoever controlled the signing key signed the unmodified artifact, not that the key was uncompromised or that the policy contents are operationally correct

#### Scenario: Local explicit deny remains effective

- **WHEN** a future control-plane bundle omits or contradicts a locally configured explicit deny rule
- **THEN** the bundle cannot remove that local deny or widen direct invocation authority

### Requirement: Signing trust is externally anchored

Signing-key trust SHALL be established through deployment enrollment, pinned trust-root material, or operator-approved key-rotation continuity outside the bundle being verified. Bundles SHALL NOT become trusted merely because they carry or name a key. Replacement keys SHALL fail closed when continuity cannot be verified.

#### Scenario: Self-carried key is not a trust anchor

- **WHEN** a bundle carries or names a signing key but no enrollment trust anchor or valid key-rotation continuity evidence exists
- **THEN** the runtime rejects the bundle rather than trusting the key merely because the bundle references it

#### Scenario: Unverifiable key rotation fails closed

- **WHEN** a replacement signing key appears without continuity evidence from a trusted key, pre-authorized next-key digest, or explicit operator re-enrollment
- **THEN** new bundles signed by that key are rejected and the current valid bundle or safe baseline remains in effect

### Requirement: Safe baseline is explicit and narrowing

Safe baseline SHALL be deterministic, independent of bundle validity, and no broader than the existing local/runtime policy result. A valid bundle overlay MAY narrow safe baseline further but SHALL NOT broaden it.

#### Scenario: Built-in floor applies after bundle expiry

- **WHEN** a bundle or its permitted offline window expires
- **THEN** control-plane-dependent privileges are removed and only operations that both local write policy allows and exact inventory either classifies with `riskClass: 'read'` or binds as the transport-control session lifecycle required to establish and release those read sessions remain available

#### Scenario: Non-sensitive is not an authorization category

- **WHEN** fallback behavior is implemented
- **THEN** it uses exact inventory and explicit policy rather than an undefined category of non-sensitive operations

#### Scenario: Expired bundle does not preserve stale privileges

- **WHEN** a bundle or its permitted offline window expires and stale material would allow a mutation requiring control-plane role evidence
- **THEN** the mutation is denied even if the expired bundle's overlay or role assignment previously allowed it

#### Scenario: Privileged role expiry does not create implicit local authority

- **WHEN** role-dependent authority expires and an operation is not independently allowed by both local write policy and the applicable safe baseline
- **THEN** the operation is denied even if it appears operationally harmless

### Requirement: Server ceiling dimensions and precedence

The target design SHALL define server ceilings for edge admission rate, cross-surface invocation dispatch, SAP concurrency, SAP request rate, session concurrency, queue occupancy/wait, and mutation admission. Precedence SHALL be implementation hard limits first, then operator server ceiling, destination/deployment ceiling, role ceiling, per-principal quota, and existing dynamic constraints. The most restrictive valid value SHALL win.

#### Scenario: Bundle cannot raise implementation hard maximum

- **WHEN** a distributed ceiling exceeds an implementation-validated hard maximum
- **THEN** validation or activation fails rather than silently clamping to a hidden value or accepting unlimited behavior

#### Scenario: Lower valid ceiling wins

- **WHEN** server, role, and user policies provide different valid values for the same dimension
- **THEN** the effective admission uses the most restrictive value

#### Scenario: Multi-instance exposure is truthful

- **WHEN** several independent runtime instances enforce only local ceilings before distributed enforcement exists
- **THEN** documentation and validation evidence identify aggregate exposure as the sum of independent local ceilings rather than a global exact ceiling

### Requirement: Identity classes remain distinct

The target design SHALL distinguish authenticated principal, agent/client identity, workload/deployment identity, SAP connection identity, and role assignment. None SHALL be promoted into another class without trusted evidence. Canonical principal identity SHALL be a structured tuple keyed by identity kind plus issuer/authority or trusted proxy/deployment namespace and subject; mutable display names SHALL NOT be identity keys.

#### Scenario: Same subject under different issuers remains distinct

- **WHEN** two authenticated principals have the same subject or display value under different issuers or trusted proxy namespaces
- **THEN** role, quota, and audit correlation treat them as distinct canonical identities

#### Scenario: Proxy username requires trusted namespace evidence

- **WHEN** a deployment accepts a forwarded username without the correctly authenticated proxy/deployment namespace required to interpret it
- **THEN** the invocation uses the explicit anonymous/credential bucket rather than an invented person identity

#### Scenario: Connection username is not end-user proof

- **WHEN** an invocation uses a SAP connection username but no trusted end-user identity boundary exists
- **THEN** control-plane policy and audit preserve it only as connection metadata rather than treating it as a verified authenticated principal

#### Scenario: Agent identity is not self-asserted tool input

- **WHEN** a caller supplies an agent or user field inside MCP tool input
- **THEN** that input is not used as the authenticated principal or attested agent identity for role or quota decisions

#### Scenario: Shared bearer does not create per-person identity

- **WHEN** two callers share a bearer credential without distinct trusted identity evidence
- **THEN** they share the explicit anonymous/credential identity bucket rather than receiving distinct person scopes

#### Scenario: CLI operating-system user is not person proof

- **WHEN** a local CLI or stdio MCP execution has only an operating-system user, self-declared client metadata, or SAP connection username but no trusted principal-identity flow
- **THEN** person- or group-dependent role scopes are unavailable or fail closed while workload enrollment, local policy, ceilings, audit, and anonymous/credential quota accounting may still apply

### Requirement: Role mapping provenance and bundle minimization

Group and role mappings SHALL carry trusted source and mapping-generation evidence. Distributed bundles SHALL contain only the decision data required for their target runtime and SHALL NOT contain credentials, signing private keys, source code, arbitrary tool input, or SAP passwords. Keyed pseudonyms MAY reduce direct identifier exposure but SHALL NOT be represented as anonymity.

#### Scenario: Self-asserted group membership is not evidence

- **WHEN** a caller supplies a group or role claim inside tool input rather than through trusted identity/control-plane evidence
- **THEN** role evaluation ignores that self-asserted claim

#### Scenario: Pseudonymized bundle remains linkable evidence

- **WHEN** a deployment uses keyed pseudonyms in distributed role-decision data
- **THEN** documentation and validation still treat them as linkable identifiers while the key exists rather than anonymous data

### Requirement: Immutable authorization snapshot and confused-deputy protection

The target design SHALL bind principal, agent/workload, role generation, and policy generation into an immutable session or invocation authorization snapshot. Role and quota decisions SHALL use trusted authentication evidence rather than self-asserted input, and control-plane authorization SHALL NOT cause a runtime to use server-owned SAP authority outside existing destination/scoped controls.

#### Scenario: Later credentials do not rewrite session authority

- **WHEN** an authenticated session is initialized under one principal and later request credentials differ
- **THEN** role and quota accounting continue using the initialization-time snapshot without weakening identity-mismatch protections

#### Scenario: Missing required scope context fails closed

- **WHEN** a positive object, package, transport, destination, or environment scope is required but the invocation lacks the exact context needed to evaluate it
- **THEN** the role-scope decision is deny rather than bypassing the restriction

#### Scenario: SAP authorization remains independent

- **WHEN** control-plane role scope and local policy both allow an operation
- **THEN** the SAP system can still deny it and the control-plane decision is not represented as SAP authorization

### Requirement: Revocation and deletion windows are explicit

Role assignments and policy artifacts SHALL carry monotonic generation, expiry, revocation, and permitted offline-use metadata. The design SHALL state a maximum propagation window and SHALL remove role-dependent authority after expiry, revocation visibility, or offline-window exhaustion. Deletion SHALL NOT rewrite canonical audit evidence.

#### Scenario: Expired privileged role falls back safely

- **WHEN** a role assignment required for a privileged operation exceeds its permitted offline-use or expiry window
- **THEN** the runtime removes that role-dependent authority and applies safe baseline or denies the operation

#### Scenario: No instantaneous global revocation claim

- **WHEN** an operator revokes a role assignment centrally
- **THEN** documentation and validation reports identify the bounded propagation window rather than claiming immediate universal enforcement

#### Scenario: Deletion does not alter retained evidence

- **WHEN** a principal or role mapping is deleted while canonical audit evidence is retained under operator policy
- **THEN** future grants and derived lookup copies are removed according to policy without silently editing integrity-protected historical evidence

### Requirement: Anti-enumeration and bounded error behavior

Control-plane APIs and runtime denial responses SHALL use stable bounded classifications that do not reveal resource existence, raw identity values, secrets, object names, package names, transport numbers, source, URLs, or arbitrary tool input. Detailed evidence MAY be visible only through authorized audit/operator channels.

#### Scenario: Unauthorized lookup does not enumerate resources

- **WHEN** an unauthorized caller queries for an existing principal, deployment, bundle, or role and for a nonexistent one
- **THEN** externally visible authorization failure behavior does not distinguish existence from lack of visibility

#### Scenario: Caller-facing denial remains bounded

- **WHEN** a role or write-policy denial occurs
- **THEN** the caller receives stable machine-readable reason metadata without echoing sensitive subject or input values

### Requirement: Identity-aware role scopes compose with write safety

Role scopes SHALL use exact surface/operation/action inventory identities, exact normalized object-type and transport constraints, exact-or-single-trailing-prefix package constraints, and deterministic risk/destination/environment constraints compatible with the shared write-policy model. Role scopes SHALL be additional narrowing constraints and SHALL NOT introduce an unrestricted allow-unknown mode.

#### Scenario: Exact action identity is preserved

- **WHEN** facade and fine-grained operations have distinct canonical identities
- **THEN** role-scope evaluation and pruning preserve that distinction rather than treating similarly named operations as interchangeable

#### Scenario: Role cannot override unknown-operation semantics

- **WHEN** an operation is outside exact inventory bindings or is mutation-shaped/ambiguous
- **THEN** it remains governed by write-safety unknown-operation handling rather than becoming allowed merely because a role scope names it in an allow rule

### Requirement: Privileged operations require positive role evidence

When control-plane role enforcement is active, operations whose exact inventory risk is `write`, `activation`, `transport_mutation`, `destructive_delete`, or `external_side_effects` SHALL require a positive matching role scope. Operations classified as `read` SHALL NOT require positive role evidence by default, while explicit role denies and narrower constraints still apply.

#### Scenario: Missing privileged role evidence denies

- **WHEN** role enforcement is active and a mutation-risk operation has no positive matching unexpired role scope
- **THEN** the operation is denied even if local write policy otherwise allows it

#### Scenario: Reads remain locally governed by default

- **WHEN** role enforcement is active and an exact inventory read operation has no positive role scope but no explicit role deny or narrower restriction applies
- **THEN** its effective decision remains governed by the existing local/runtime policy rather than being denied solely for missing positive role evidence

### Requirement: Centrally governed quota dimensions and costs

The target design SHALL define quota accounting for cross-surface invocation admissions, SAP network starts, mutation dispatch attempts, concurrent SAP work, concurrent sessions, and control-plane API operations. Costs SHALL be explicit inventory-backed integers where weighted. Byte metering, model-token metering, and SAP dialog-work-process proof SHALL remain outside the first quota contract.

#### Scenario: Dispatch quota counts downstream denial exactly once

- **WHEN** an admitted tool-call dispatch is later denied by write safety or scoped authorization
- **THEN** it consumes one dispatch unit and does not consume additional dispatch units inside downstream evaluation

#### Scenario: SAP-start quota is not consumed before network start

- **WHEN** a call is denied before client resolution or SAP network work
- **THEN** it does not consume SAP network-start quota

#### Scenario: Mutation quota uses explicit reservation outcome

- **WHEN** mutation quota uses reservation semantics and a mutation is denied or cancelled before dispatch
- **THEN** the reservation is voided or expires according to contract rather than being silently committed as completed SAP work

### Requirement: Ceiling and quota dimensions declare surface applicability

Every ceiling or quota dimension SHALL declare the surfaces to which it applies. Policies referencing unknown surface/dimension pairs SHALL fail validation, and a dimension unsupported by the implementing runtime phase SHALL be reported as unenforced evidence rather than a green control.

#### Scenario: Inapplicable HTTP dimension is not implied for CLI

- **WHEN** a policy contains HTTP edge or MCP HTTP session dimensions for a CLI-only runtime
- **THEN** validation treats those dimensions as inapplicable rather than evidence that CLI invocations are bounded by them

#### Scenario: Unsupported dimension is visibly unenforced

- **WHEN** an early runtime phase cannot enforce a distributed or surface-specific dimension required by policy
- **THEN** the validation report marks that control unenforced or failed rather than green

### Requirement: Deterministic quota ordering and retry interaction

Quota admission SHALL occur in the documented order after trusted identity binding and before write-safety/scoped evaluation for dispatch quota, with exact role-scope evaluation before destination grant/counter consumption, voidable mutation reservation before one-shot grant consumption where applicable, and SAP-start consumption only when network work starts. Client retries SHALL be separate invocations unless a versioned idempotency boundary explicitly states otherwise.

#### Scenario: Retry consumes dispatch allowance again

- **WHEN** a client retries the same logical business operation as a new MCP invocation and no idempotency contract exists
- **THEN** each admitted dispatch consumes dispatch quota independently

#### Scenario: Internal network retry does not hide SAP cost

- **WHEN** one invocation makes an automatic internal retry that starts another SAP network request
- **THEN** the additional start consumes SAP-start quota or is explicitly included in the reservation cost rather than disappearing inside retry classification

#### Scenario: Queued cancellation does not rewrite admission history

- **WHEN** a dispatch-admitted operation is cancelled while waiting for SAP concurrency
- **THEN** the concurrency waiter is removed, no SAP network starts, and dispatch admission evidence is not retroactively erased

#### Scenario: Role denial does not consume scoped authorization

- **WHEN** exact role-scope evaluation denies an invocation before destination/scoped admission
- **THEN** no destination lease, one-shot grant, scoped counter, mutation reservation, or SAP network work is consumed for that invocation

#### Scenario: One-shot scoped authorization is not silently refunded

- **WHEN** scoped admission consumed a deployment-owned one-shot authorization and work later cancels before SAP dispatch
- **THEN** the design does not invent a refund and leaves outcome reconciliation to the existing deployment-owned hooks

### Requirement: Multi-constraint quota admission is atomic

Windowed ceilings and quotas covering the same admission event SHALL be evaluated as one atomic admission decision. Implementations SHALL use a local mutex/transaction, a single distributed reservation envelope, or explicit compensating void/reconciliation semantics so partial commits do not leak allowance or make denied invocations appear admitted. Instantaneous concurrency and session slots SHALL remain acquire/release leases rather than windowed quota refunds.

#### Scenario: Denied invocation does not leak ceiling allowance

- **WHEN** a dispatch passes one accounting dimension but fails another applicable ceiling or quota before admission
- **THEN** the invocation is denied without a durable partial consumption in the dimension that passed

#### Scenario: Crash during reservation is reconciled

- **WHEN** a runtime crashes or loses connectivity after partially submitting a distributed admission reservation
- **THEN** expiry, void, or reconciliation evidence prevents the partial reservation from becoming silent permanent consumption or silent free allowance

### Requirement: Bounded quota failure behavior

Each quota dimension SHALL declare strict governed, bounded local approximation, or intentionally disabled behavior. Ambiguous accounting failure SHALL fail closed for mutation-relevant operations. Cached policy use SHALL be bounded by explicit offline windows and SHALL NOT treat unknown global usage as zero after those windows expire.

#### Scenario: Strict governed mutation fails closed after accounting evidence expires

- **WHEN** strict global mutation quota accounting cannot be determined and the permitted offline/cache window has expired
- **THEN** governed mutation operations fail closed rather than assuming unused allowance

#### Scenario: Approximate mode is visibly bounded

- **WHEN** a dimension intentionally uses bounded local approximation across multiple instances
- **THEN** validation evidence states the approximation, maximum aggregate exposure, and reconciliation mechanism rather than calling it exact global enforcement

### Requirement: Dynamic tool pruning is non-authoritative discovery reduction

Dynamic pruning SHALL reduce `tools/list` visibility per authenticated session/principal according to verified policy, role scope, destination/scope state, and environment constraints. It SHALL NOT mutate registered handlers, weaken direct-call write-safety enforcement, broaden the statically served surface, or act as authorization by obscurity.

#### Scenario: Hidden direct call remains denied

- **WHEN** dynamic pruning hides a privileged tool or action for one principal
- **AND** that principal directly invokes the hidden operation
- **THEN** runtime enforcement evaluates the invocation and returns a fail-closed denial when effective authority does not permit it

#### Scenario: Ambiguous scope state hides privileged surface

- **WHEN** role or scope state required for privileged visibility is expired, unverifiable, or ambiguous
- **THEN** role-dependent privileged tools or actions are omitted rather than optimistically displayed

#### Scenario: Pruning cannot broaden static surface

- **WHEN** static active-surface or explicit deny policy does not serve an operation
- **THEN** dynamic control-plane pruning cannot make that operation visible or callable

### Requirement: Deterministic dynamic pruning inputs and compromise containment

Dynamic pruning output SHALL be deterministic for canonical inputs consisting of runtime surface, static policy, validated bundle generation, canonical principal identity, role assignment generation, destination/scope state, environment class, and pruning contract version. Transient quota exhaustion SHALL NOT be a dynamic-pruning input; it produces invocation quota denial instead. Control-plane compromise SHALL NOT silently bypass local enforcement through pruning artifacts.

#### Scenario: Same canonical inputs produce same projection

- **WHEN** two evaluations use identical canonical pruning inputs
- **THEN** visible tool and action projections are identical and preserve surviving action order

#### Scenario: Maliciously broad projection has no authority effect

- **WHEN** a compromised or malformed artifact attempts to expose operations outside local/static/destination authority
- **THEN** direct invocation enforcement remains conjunctive and the artifact cannot authorize the operation

### Requirement: Dynamic pruning cache keys are canonical and identity-bound

Dynamic pruning cache keys SHALL use canonical tuple encoding keyed by an identity-bound effective-role fingerprint rather than raw principal identifiers.

#### Scenario: Distinct principals with the same generation do not share a projection

- **WHEN** two principals have the same authenticated identity kind and role assignment generation but different effective role scopes
- **THEN** their cache keys differ because the identity-bound effective-role fingerprint differs

### Requirement: Centralized audit integration preserves existing audit lineage

Control-plane audit integration SHALL extend the centralized tamper-evident audit pipeline design rather than inventing conflicting event identity, ordering, retry, principal-provenance, or tamper-evidence semantics. Existing write-safety mutation events SHALL retain their producer payload lineage and local fail-closed admission boundary.

#### Scenario: Mutation audit semantics are not weakened

- **WHEN** control-plane audit integration is later implemented
- **THEN** required mutation evidence is still locally captured before dispatch in the default mode and deny audit failure never converts a deny into an allow

#### Scenario: Control-plane events use existing envelope concepts

- **WHEN** bundle activation, role revocation, quota reconciliation, or validation evidence is exported
- **THEN** it uses the established event identity, invocation/activation separation, producer stream/sequence, deployment identity, ingest metadata, and at-least-once redelivery semantics rather than redefining them

#### Scenario: Missing evidence is not reconstructed

- **WHEN** control-plane or audit export outage creates sequence gaps
- **THEN** recovery markers record bounded observed failure metadata and do not fabricate the contents of uncaptured events

### Requirement: Control-plane audit correlation and payload minimization

Control-plane audit events SHALL correlate bundle generation, policy generation, role assignment generation, quota policy generation, validation report identity/digest, deployment identity, and runtime receipt identity where applicable. They SHALL remain bounded and SHALL NOT copy credentials, signing keys, source payloads, URLs, arbitrary tool input, or unverified principal claims.

#### Scenario: Decision can be traced to artifact generations

- **WHEN** an operator reviews a future quota denial or role-scope denial
- **THEN** authorized audit evidence can correlate it with the exact validated bundle, role assignment, and quota policy generations used

#### Scenario: Public error and audit detail remain separate

- **WHEN** detailed operator diagnostics exist for a denial
- **THEN** caller-facing responses remain bounded while sensitive operational detail is exposed only through authorized audit/review channels

### Requirement: Validated deployment operation and rollback evidence

Deployment operation SHALL define preflight offline validation, bounded canary/rehearsal activation, activation gates, postflight receipts, rollback, and outage recovery. Rollback SHALL activate a newly issued higher-generation bundle whose payload is verified against pinned last-known-good digests/generations rather than reactivating a superseded generation. Validation reports SHALL be operator-visible, machine-checkable, artifact-linked, evidence-class-labeled, and explicit about non-claims.

#### Scenario: Failed preflight prevents activation

- **WHEN** bundle validation, ceiling validation, audit configuration validation, or rollback-reference validation fails
- **THEN** the new control-plane configuration is not activated and the current valid state or safe baseline remains in effect

#### Scenario: Rollback cannot bypass monotonic anti-downgrade validation

- **WHEN** an operator requests rollback to a last-known-good bundle whose generation is older than the active bundle
- **THEN** the runtime does not reactivate the superseded bundle directly; it accepts only a newly issued higher-generation rollback bundle validated against the pinned last-known-good payload digests or falls back according to documented safe-baseline policy

#### Scenario: Rollback does not claim SAP undo

- **WHEN** an operator rolls back a control-plane bundle
- **THEN** validation evidence states that rollback affects future control-plane admissions only and does not undo SAP mutations, transport changes, object writes, or external side effects already performed

#### Scenario: Expired last-known-good bundle is not resurrected as privileged authority

- **WHEN** rollback references a bundle whose validity window has expired
- **THEN** rollback validation rejects it or applies safe baseline rather than restoring expired privilege silently

### Requirement: Evidence classes and live validation boundaries

Validation evidence SHALL distinguish static, unit, mock, emulator, integration, deployment-rehearsal, and live-service evidence. No control-plane documentation or report SHALL generalize local/mock evidence into live SAP, SAP BTP, XSUAA principal-propagation, high-availability, disaster-recovery, compliance, certification, or enterprise-readiness proof.

#### Scenario: Mock validation remains labeled

- **WHEN** a canary uses mock SAP or mock control-plane dependencies
- **THEN** the report labels the evidence as mock or rehearsal evidence and lists live-service validation as an unmet separate gate

#### Scenario: No SAP/BTP evidence is invented

- **WHEN** the current repository state is documented
- **THEN** SAP BTP operation, principal propagation, Destination Service, Cloud Connector, and XSUAA validation are absent or explicitly future rather than implied

### Requirement: Phased implementation slices are independently verifiable

The design SHALL define phases for current baseline preservation, offline contracts/validators, runtime bundle consumption and pruning, quota adapters, audit integration, deployment validation workflow, reference hosted service, and later SAP/BTP validation. Each phase SHALL preserve existing fail-closed write policy, direct-call enforcement, local audit semantics, and truthful validation boundaries.

#### Scenario: Offline contracts can be verified without credentials

- **WHEN** the offline-contract phase is later implemented
- **THEN** schema validation, canonicalization, signature verification, monotonic generation checks, policy resolution, and malformed input rejection can be tested without SAP, cloud, or hosted-service credentials

#### Scenario: Later runtime slice does not bypass baseline

- **WHEN** dynamic pruning or bundle consumption is later implemented
- **THEN** regression evidence shows direct calls to hidden operations remain enforcement-denied and required local mutation audit behavior remains fail-closed

### Requirement: Explicit non-goals remain visible

The control-plane design and public documentation SHALL state that the slice does not implement a universal write gateway, inline SAP mutation proxy, ambient SDK/plugin sandbox, exact global quota, distributed ceiling, high-availability service, multi-tenant SaaS isolation, instantaneous revocation, SAP/BTP validation, principal propagation, or compliance/certification outcome.

#### Scenario: Reader sees residual ownership

- **WHEN** an operator evaluates the design for deployment planning
- **THEN** the operator can distinguish repository-controlled contracts from deployment-owned identity, key custody, quota infrastructure, SAP authorization, network, audit retention, and live validation responsibilities
