## ADDED Requirements

### Requirement: Runtime bundle activation consumes validated artifacts fail-closed

The runtime SHALL activate control-plane bundles only after the phase 1 strict offline validators succeed with externally supplied trust anchors, deployment context, implementation maxima, rollback evidence, and explicit synchronization evidence. Bundle-carried keys SHALL NOT become trust anchors. Activation state SHALL be in-memory and process-local in this phase.

#### Scenario: Valid targeted bundle activates

- **GIVEN** a signed bundle passes strict offline validation for the runtime deployment context
- **WHEN** runtime activation is requested with explicit synchronization evidence
- **THEN** the validated typed artifact becomes the current authority atomically
- **THEN** activation records the canonical bundle digest, payload digests, generation, activation time, and synchronization evidence

#### Scenario: Invalid replacement does not displace current authority

- **GIVEN** a current valid bundle is active
- **WHEN** a malformed, expired, wrongly targeted, downgrade, conflicting-generation, or otherwise invalid candidate is offered
- **THEN** activation rejects the candidate
- **THEN** the current valid bundle and highest-observed chain evidence remain unchanged

#### Scenario: Missing synchronization evidence gains no role-dependent privilege

- **GIVEN** runtime activation or invocation evaluation lacks explicit last-successful-synchronization evidence
- **WHEN** a privileged operation requires control-plane role evidence
- **THEN** the runtime does not treat missing evidence as fresh synchronization
- **THEN** role-dependent privilege is unavailable or denied according to safe-baseline behavior

### Requirement: Runtime expiry and offline windows use injectable deterministic time

Bundle and role-assignment expiry plus permitted offline-use windows SHALL be evaluated using an injected clock and explicit synchronization evidence. Core runtime logic SHALL NOT depend on hidden wall-clock reads.

#### Scenario: Expired bundle authority falls back safely

- **GIVEN** a previously valid activated bundle reaches its expiry time
- **WHEN** an invocation is evaluated at the injected current time
- **THEN** the bundle no longer supplies role-dependent authority
- **THEN** only operations permitted by both local enforcement and safe baseline remain available

#### Scenario: Exhausted offline window removes privileged authority

- **GIVEN** an activated bundle and a role assignment each declare maximum offline-use windows
- **WHEN** injected current time exceeds the last successful synchronization time by more than either applicable window
- **THEN** the affected bundle or assignment no longer supplies privileged authority
- **THEN** expired material is not resurrected by later invocation snapshots

### Requirement: Immutable authorization snapshots bind trusted evidence and generations

The runtime SHALL construct immutable authorization snapshots binding canonical principal identity, trusted evidence, assignment/policy generations, deployment context, and synchronization evidence. Tool arguments SHALL NOT be principal evidence. Local execution without trusted evidence SHALL use the anonymous credential bucket and gain no role-dependent privilege.

#### Scenario: Trusted transport evidence produces a bound snapshot

- **GIVEN** a transport-owned resolver returns trusted principal evidence for an authenticated principal
- **WHEN** an authorization snapshot is constructed
- **THEN** the snapshot contains the canonical principal tuple, evidence fingerprint, matched assignment generations, bundle generation, and policy generations
- **THEN** the snapshot object and nested role/evidence data are immutable

#### Scenario: Tool arguments cannot invent role identity

- **GIVEN** invocation input contains a username, group, role, agent, or principal-looking field
- **WHEN** no transport-owned trusted principal evidence exists
- **THEN** snapshot construction ignores that input for control-plane identity
- **THEN** role-dependent privilege is unavailable

#### Scenario: Snapshot evidence mismatch cannot rewrite authority

- **GIVEN** an immutable snapshot was created for one canonical principal and evidence fingerprint
- **WHEN** later invocation credentials or resolver output describe a different principal or evidence fingerprint
- **THEN** the existing snapshot is not mutated or reinterpreted as the later identity
- **THEN** a new explicit snapshot is required for the later identity

#### Scenario: One invocation binds one authorization snapshot

- **GIVEN** control-plane admission contains checks before and after an awaited write-safety or effective-transport evaluation
- **WHEN** bundle activation state changes between those checks
- **THEN** every control-plane check for that invocation still evaluates the same immutable authorization snapshot
- **THEN** a later invocation may use the newer activated authority

#### Scenario: Invocation-time checks do not freeze temporal authority

- **GIVEN** an immutable authorization snapshot was created while bundle authority was valid
- **WHEN** bundle expiry or the offline window has elapsed before a direct post-admission or effective pre-dispatch check runs
- **THEN** that check evaluates temporal authority at its own injected clock time
- **THEN** stale privileged authority is not admitted merely because the snapshot was created earlier

### Requirement: Control-plane authority is conjunctive and narrowing

Runtime authority evaluation SHALL consume the existing local write-safety/scope enforcement outcome as an input and SHALL only narrow it. Exact inventory operation/action identity SHALL be preserved. Control-plane logic SHALL NOT implement a parallel write-policy engine, bypass explicit deny rules, authorize unknown operations, or substitute for SAP authorization.

#### Scenario: Local denial remains denial

- **GIVEN** existing write-safety or scoped enforcement denies an invocation
- **WHEN** control-plane authority evaluation is composed afterward
- **THEN** the effective authority remains denied even if a role scope names the operation

#### Scenario: Privileged operation requires positive current role evidence

- **GIVEN** bundle authority is currently valid and an exact inventory operation has mutation risk
- **WHEN** no positive unexpired unrevoked matching role scope exists for the canonical principal
- **THEN** effective authority is denied even if local write policy otherwise allows the operation

#### Scenario: Documented input effects shape invocation risk

- **GIVEN** exact inventory documents that an input flag suppresses mutation or changes effective risk
- **WHEN** control-plane authority evaluates that exact invocation input
- **THEN** the documented effective risk classes are used instead of only the static inventory risk class

#### Scenario: Discovery uses canonical fixed input without inventing caller input

- **GIVEN** a tool action has fixed canonical input effects, such as a dry-run-only action
- **WHEN** dynamic discovery evaluates that action without caller-supplied invocation arguments
- **THEN** the canonical fixed input is used for input-effect evaluation and the local write-safety discovery probe
- **THEN** caller-controlled input and caller-overridable defaults are not assumed merely to classify risk or keep the action visible

#### Scenario: Positive scope context fails closed when missing

- **GIVEN** a matching role scope requires exact object, package, transport, destination, deployment-class, environment-class, or risk-class context
- **WHEN** invocation evidence lacks the exact context needed to evaluate that positive constraint
- **THEN** the role scope does not count as positive evidence

#### Scenario: Effective SAP transport correlation is re-evaluated before mutation dispatch

- **GIVEN** a caller requests a transport that satisfies positive role scope
- **WHEN** SAP lock/correlation resolution causes the mutation request to carry a different effective `corrNr`
- **THEN** control-plane authority is evaluated again with that effective transport before mutation dispatch
- **THEN** a signed role transport deny or missing positive transport match prevents the mutation from dispatching

#### Scenario: Multi-object invocation targets are evaluated conjunctively

- **GIVEN** one invocation targets multiple exact objects
- **WHEN** any exact target object type, object name, package, or transport evidence violates an explicit role deny or required positive constraint
- **THEN** the invocation is denied even if another target in the same request would be permitted

#### Scenario: Reads do not require positive role evidence by default

- **GIVEN** bundle authority is currently valid and an exact inventory operation is classified as read
- **WHEN** no positive role scope exists and no explicit role deny or narrower restriction applies
- **THEN** control-plane evaluation does not deny solely for missing positive role evidence

### Requirement: Safe baseline is deterministic and narrowing-only

Safe baseline SHALL be independent of bundle validity and SHALL include only operations allowed by existing local/runtime enforcement that exact inventory either classifies as `read` or binds as the transport-control session lifecycle required to establish and release read sessions. A valid bundle overlay MAY remove operations from that floor but SHALL NOT broaden it.

#### Scenario: Unknown operation is not safe-baseline authority

- **GIVEN** no currently valid bundle authority exists
- **WHEN** an operation has no exact inventory binding even if local unknown-operation policy treats it as read-shaped
- **THEN** safe baseline does not make that operation available

#### Scenario: Valid overlay only narrows the floor

- **GIVEN** a currently valid bundle carries a safe-baseline overlay that omits an exact inventory read or session-lifecycle operation
- **WHEN** that operation is evaluated while the bundle remains valid
- **THEN** the overlay can remove that baseline availability
- **THEN** the overlay cannot add any operation outside the built-in floor

#### Scenario: Overlay cannot resurrect stale privilege

- **GIVEN** an expired bundle previously carried a safe-baseline overlay or privileged role assignment
- **WHEN** expiry or offline-window exhaustion is reached
- **THEN** stale overlay or assignment material does not preserve authority outside the deterministic safe-baseline floor

### Requirement: Dynamic discovery pruning is deterministic and non-authoritative

Dynamic tools/list pruning SHALL be an order-preserving narrowing projection of the already statically served/projected surface. It SHALL NOT add/reorder operations/actions, mutate handlers, broaden static visibility, use transient quota exhaustion, or authorize direct invocation. Rules SHALL apply only to declared payload surfaces. Cache fingerprints SHALL use canonical tuple/digest semantics with identity-bound effective-role evidence.

#### Scenario: Projection preserves order and only narrows

- **GIVEN** an ordered statically served tool list
- **WHEN** dynamic pruning projects it twice for the same canonical inputs
- **THEN** both outputs are identical
- **THEN** surviving entries retain their input order and no new tool or action appears

#### Scenario: Distinct principals do not collide in cache fingerprints

- **GIVEN** two canonical principals differ in kind, issuer, subject, proxy namespace, tenant, attestation, or assurance tuple fields
- **WHEN** effective-role or discovery cache fingerprints are computed at the same bundle generation
- **THEN** the canonical fingerprints are distinct

#### Scenario: Distinct effective role scopes do not collide at one generation

- **GIVEN** two otherwise identical assignment tuples have different role-scope content at the same assignment generation
- **WHEN** effective-role or discovery cache fingerprints are computed
- **THEN** the canonical fingerprints are distinct

#### Scenario: Transient quota exhaustion is not a pruning input

- **GIVEN** a principal temporarily exhausts a time-windowed quota counter
- **WHEN** dynamic discovery projection inputs are constructed
- **THEN** that transient exhaustion does not alter the fingerprint or hide discovery entries

#### Scenario: Destination-scoped discovery uses trusted granted keys existentially

- **GIVEN** a tools/list projection has no invocation destination argument
- **AND** validated destination access grants at least one trusted destination key matching positive role-scope evidence
- **WHEN** dynamic pruning projects a destination-scoped operation
- **THEN** the operation may remain visible for discovery
- **THEN** direct invocation without that exact destination remains denied

#### Scenario: Invocation-only local context is inconclusive for discovery

- **GIVEN** local write-safety denies a list-time probe solely because object, package, or transport context exists only in caller invocation arguments
- **WHEN** dynamic discovery projects that operation
- **THEN** the missing-context denial does not hide the operation
- **THEN** explicit denies and argument-independent write/risk denials still hide the operation
- **THEN** direct invocation still evaluates the caller's exact context authoritatively

#### Scenario: Canonical destination state is captured before projection use

- **GIVEN** a caller retains a mutable alias to arrays supplied as discovery canonical inputs
- **WHEN** those arrays are mutated after projection construction
- **THEN** visibility evaluation still uses the validated normalized state captured at construction
- **THEN** the fingerprint and visibility decision cannot diverge because of that later mutation

#### Scenario: Hidden direct call remains denied

- **GIVEN** dynamic pruning hides a privileged tool or action for a principal
- **WHEN** the principal directly invokes that tool or action
- **THEN** dispatch still passes through existing write-safety and scope enforcement
- **THEN** control-plane effective authority denies the invocation when positive authority does not permit it

#### Scenario: Pruning cannot broaden the static surface

- **GIVEN** an operation or action is absent from the statically served surface or removed by static write-safety projection
- **WHEN** dynamic pruning runs
- **THEN** the operation or action does not reappear and remains non-callable unless independently registered and authorized

### Requirement: Rollback rehearsal is non-mutating and generation-safe

Rollback rehearsal SHALL use mock bundles through the same strict validation and activation rules without mutating the rehearsed runtime. Superseded generations SHALL NOT be directly reactivated, and expired last-known-good material SHALL NOT be resurrected as privileged authority. Reports SHALL preserve pass/fail/unenforced evidence truthfully and label mock evidence as mock evidence.

#### Scenario: Superseded generation cannot be reactivated directly

- **GIVEN** a runtime has observed a higher bundle generation
- **WHEN** rollback rehearsal offers the older superseded bundle again
- **THEN** validation rejects the downgrade or immutable-generation conflict
- **THEN** the rehearsed runtime state remains unchanged

#### Scenario: Rollback requires a new valid generation

- **GIVEN** operator-supplied last-known-good payload pins
- **WHEN** a newly issued higher-generation rollback bundle exactly matches those pins and is otherwise valid
- **THEN** rehearsal may report activation success as mock evidence
- **THEN** success does not undo prior SAP mutations or claim live validation

#### Scenario: Expired rollback target is rejected

- **GIVEN** last-known-good material is expired at rehearsal time
- **WHEN** a rollback candidate pins that material
- **THEN** validation fails closed and expired privilege is not resurrected

#### Scenario: Ordinary activation does not report rollback resurrection

- **GIVEN** rollback validation evidence names expired last-known-good material
- **WHEN** the validated candidate contains no rollback pins and therefore did not activate that material
- **THEN** rehearsal does not report expired last-known-good resurrection

### Requirement: Runtime phase evidence remains truthful and bounded

Runtime validation and rehearsal reporting SHALL distinguish pass, fail, and unenforced evidence. Unsupported distributed quota accounting, central audit collection, enrollment serving, SAP/BTP validation, production operations, high availability, disaster recovery, key custody, and compliance SHALL remain unimplemented or unenforced rather than green evidence.

#### Scenario: Mock rehearsal is not live-service evidence

- **GIVEN** rollback or activation rehearsal succeeds with mock bundles
- **WHEN** its evidence is inspected
- **THEN** the evidence class remains mock/unit/deployment-rehearsal as applicable
- **THEN** no live SAP, SAP BTP, XSUAA, production, compliance, high-availability, or disaster-recovery claim is made

#### Scenario: Unsupported later-phase controls are not silently green

- **GIVEN** distributed quota accounting, central audit collection, or enrollment behavior is required for a claimed control
- **WHEN** this runtime phase is inspected
- **THEN** that behavior is reported as unimplemented or unenforced rather than passed
