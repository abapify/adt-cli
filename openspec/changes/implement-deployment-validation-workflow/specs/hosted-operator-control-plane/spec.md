## ADDED Requirements

### Requirement: Deployment validation workflow reports are versioned machine-checkable evidence

The implementation SHALL provide a strict `control-plane-deployment-validation-workflow/v1` report contract. Reports SHALL be deterministic machine-checkable evidence identifying contract versions, validation subject, artifact digest metadata, per-stage outcomes, evidence classes, caveats, and fixed non-claims. Reports SHALL compose bundle validation reports by digest/reference rather than copying raw bundle content.

#### Scenario: Canonical workflow digest ignores hostile key insertion order

- **GIVEN** two semantically identical workflow report objects constructed with different object key insertion order
- **WHEN** canonical serialization and the exposed report digest helper run
- **THEN** the serialized bytes and SHA-256 digest are identical
- **WHEN** any report evidence field changes
- **THEN** the digest changes

#### Scenario: Malformed report contradictions are rejected

- **GIVEN** a report claiming successful activation without mutation evidence, activation without artifact metadata, a superseded-generation rollback reactivation without failed status, or an unknown stage/evidence value
- **WHEN** the strict workflow report validator runs
- **THEN** the report is rejected loudly with a machine-readable contract error

#### Scenario: Report consistency binds gates, postflight, pins, and absent optional fields

- **GIVEN** a report whose gate admits activation without passing preflight/rehearsal evidence, whose successful activation artifact starts at/after expiry or disagrees with prerequisite stage bundle artifacts, whose postflight digest or authority receipt disagrees with stage evidence, whose activated rollback lacks external pins, or whose optional field is explicitly `undefined`
- **WHEN** the strict workflow report validator runs
- **THEN** the report is rejected loudly rather than canonicalized as valid evidence

#### Scenario: Hostile report input remains bounded deterministic data

- **GIVEN** a report carrying accessor properties or deeply nested hostile input under recognized evidence fields
- **WHEN** strict validation runs
- **THEN** accessors are rejected as non-data input and traversal remains bounded before canonicalization

#### Scenario: Sensitive runtime input is absent by construction

- **WHEN** any workflow report or deployment-validation audit payload is produced
- **THEN** it contains no raw bundle payload, source code, credentials, URLs, arbitrary tool input, SAP response payload, unverified principal claims, runtime-controlled event identifiers/producer sequences, or copied hook exception text

### Requirement: Workflow evidence boundary is local rehearsal evidence only

This implementation SHALL produce only static offline validation, process-local runtime receipt, mock, or deployment-rehearsal evidence. Reports SHALL carry fixed non-claims for live SAP/BTP/XSUAA validation, hosted services, centralized production audit, immutable/WORM/SIEM compliance, production readiness, HA/DR, certification, and operator UI. Evidence SHALL never upgrade into live-service evidence; absent evidence SHALL be explicit rather than green.

#### Scenario: Mock canary remains mock evidence

- **WHEN** canary validation uses an isolated in-memory runtime clone
- **THEN** the canary stage is labeled mock or deployment-rehearsal evidence
- **THEN** live-service validation remains an explicit non-claim rather than an inferred pass

#### Scenario: Activation and postflight remain process-local runtime evidence

- **WHEN** production runtime activation or postflight receipt evidence is reported
- **THEN** the stage is labeled `local_runtime` evidence rather than static offline proof or live-service evidence
- **THEN** the report still carries the fixed hosted-service and SAP/BTP non-claims

#### Scenario: Missing audit capture is explicit rather than green

- **WHEN** no audit capture hook is configured or postflight evidence is unavailable
- **THEN** the workflow receipt states not-configured or unenforced evidence explicitly
- **THEN** the missing evidence is not represented as captured, verified, central, immutable, or live operational proof

### Requirement: Preflight and canary are non-mutating activation-gate inputs

Preflight SHALL use the same strict bundle validation semantics as runtime activation and SHALL never mutate production chain state. Canary SHALL activate only inside an isolated runtime clone or equivalent non-mutating rehearsal boundary. The activation gate SHALL admit production activation only when preflight, rehearsal, signed validation-policy evidence, required rollback metadata, and hook evidence all pass.

#### Scenario: Failed preflight leaves runtime state untouched

- **GIVEN** an invalid or expired candidate bundle and a runtime with current chain state
- **WHEN** the deployment workflow runs
- **THEN** preflight fails with the underlying exact validation classification
- **THEN** the activation gate denies activation
- **THEN** current and highest-observed runtime state are byte-for-byte equivalent to their pre-workflow state

#### Scenario: Injected canary failure leaves runtime state untouched

- **GIVEN** a valid candidate and a typed canary rehearsal hook that returns failure or throws
- **WHEN** the deployment workflow runs
- **THEN** the hook failure is classified as canary hook failure or exception without copying hook error text
- **THEN** the activation gate denies production activation
- **THEN** production runtime state remains untouched

#### Scenario: Unenforced canary evidence does not admit activation

- **GIVEN** a valid candidate and a typed canary rehearsal hook that returns unenforced evidence
- **WHEN** the deployment workflow runs
- **THEN** the canary stage is unenforced rather than passed
- **THEN** the activation gate denies production activation and runtime state remains unchanged

#### Scenario: Passing rehearsal does not mutate production state

- **GIVEN** a valid candidate and successful isolated clone rehearsal
- **WHEN** the activation gate has not yet admitted production activation
- **THEN** all rehearsal mutations exist only inside the clone
- **THEN** production current and highest-observed state remain unchanged by rehearsal itself

#### Scenario: Canary authority-read failure is classified evidence

- **GIVEN** isolated clone activation succeeds but reading clone authority evidence throws
- **WHEN** canary evidence is evaluated
- **THEN** the canary stage fails closed with unavailable authority classification rather than escaping as an uncaught workflow exception

#### Scenario: Signed required gates fail closed per operation

- **GIVEN** signed validation policy requiring a gate that the selected deployment or rollback operation cannot produce
- **WHEN** preflight evidence is evaluated
- **THEN** preflight fails with unsupported-required-gate classification
- **THEN** production activation is denied before mutation

#### Scenario: Rollback metadata is rejected by the deployment operation

- **GIVEN** a bundle carrying rollback-target pins
- **WHEN** the deployment activation workflow runs
- **THEN** preflight rejects the routing mismatch explicitly
- **THEN** the candidate cannot enter the deployment canary path or production activation

### Requirement: Production activation and postflight receipts are truthful

Production activation SHALL delegate to existing atomic `ControlPlaneBundleRuntime.activateBundle` behavior after the gate passes. Postflight receipts SHALL record actual activation, validation, authority/safe-baseline, audit, and rollback-availability evidence. Unenforced core postflight evidence SHALL prevent an overall passing report. Postflight failure or missing core evidence after atomic activation SHALL preserve the real mutated-state boundary and SHALL NOT fabricate undo or restoration.

#### Scenario: Valid candidate produces an actual postflight receipt

- **GIVEN** preflight and canary pass and the activation gate admits the candidate
- **WHEN** production activation succeeds
- **THEN** the postflight receipt reports the actual activated generation, digest, activation time, validation report digest, authority state, audit capture state, and rollback availability evidence

#### Scenario: Candidate expiry after rehearsal still rejects production activation

- **GIVEN** preflight and canary pass and the activation gate admits the candidate
- **WHEN** the candidate expiry instant arrives before production activation
- **THEN** existing runtime activation validation rejects the candidate atomically
- **THEN** the report shows gate admission, activation rejection, no runtime mutation, and no fabricated postflight receipt

#### Scenario: Postflight failure does not fabricate undo

- **GIVEN** production activation has already succeeded atomically
- **WHEN** a postflight rehearsal hook fails or throws
- **THEN** the report is failed or explicitly unenforced as appropriate
- **THEN** activation evidence still states that runtime state mutated
- **THEN** the failure boundary states that no undo, SAP rollback, or restoration is fabricated

#### Scenario: Activation uses the exact rehearsed candidate and evidence snapshot

- **GIVEN** rehearsal passed for a validated candidate and activation evidence
- **WHEN** a hook mutates the caller-owned candidate or evidence objects before production activation
- **THEN** production activation remains bound to the immutable snapshot that passed rehearsal
- **THEN** evidence that cannot be represented consistently as cloneable contract data fails before rehearsal rather than passing preflight and failing only at commit

#### Scenario: One captured runtime serves every workflow stage

- **GIVEN** a mutable workflow input object whose runtime property is reassigned during audit or hook execution
- **WHEN** the workflow runs
- **THEN** preflight, rehearsal, activation, postflight, and audit capture remain bound to the single runtime captured at workflow entry

#### Scenario: Authority evidence is refreshed after postflight hooks

- **GIVEN** production activation succeeds and a postflight hook completes
- **WHEN** authority availability changes during hook execution or authority reading fails
- **THEN** final postflight evidence is refreshed or classified unavailable without losing the true activation mutation boundary

#### Scenario: Postflight authority evidence carries its observation boundary

- **WHEN** postflight authority evidence is available
- **THEN** the receipt carries the process-local observation time used for that authority check
- **THEN** later audit-capture delay is not represented as proof of authority at report return time

### Requirement: Rollback is rehearsal-first monotonic and non-resurrecting

Rollback SHALL first use non-mutating rehearsal evidence. Only a rehearsed, newly issued higher-generation rollback bundle validated against external unexpired last-known-good pins may activate. Rollback SHALL NOT reactivate superseded generations, bypass monotonic validation, or resurrect expired privilege. Reports SHALL carry explicit future-admissions-only and no-SAP-undo non-claims.

#### Scenario: Superseded rollback generation is rejected

- **GIVEN** a runtime whose highest observed generation is newer than a rollback candidate generation
- **WHEN** rollback workflow runs
- **THEN** generation validation rejects the candidate
- **THEN** no superseded generation is reactivated and production runtime state remains unchanged

#### Scenario: Rollback runtime entry requires rollback metadata

- **GIVEN** a caller invokes the public rollback activation entry point directly with a bundle lacking rollback target metadata
- **WHEN** rollback commit validation runs
- **THEN** the candidate is rejected before mutation even if its generation is forward-moving

#### Scenario: Rollback replay is not forward progress

- **GIVEN** a rollback bundle generation already activated or observed as current rollback authority
- **WHEN** the same generation is submitted again as a rollback commit
- **THEN** the commit is rejected as not forward-moving even if rehearsal evidence passed
- **THEN** runtime state remains unchanged

#### Scenario: Expired last-known-good material is not resurrected

- **GIVEN** rollback evidence whose pinned last-known-good bundle expiry has passed
- **WHEN** rollback workflow runs
- **THEN** rollback validation rejects the candidate with expired-target classification
- **THEN** the expired material does not become privileged authority and safe-baseline behavior remains explicit

#### Scenario: Rollback report carries no-SAP-undo non-claims

- **WHEN** rollback rehearsal or activation evidence is reported
- **THEN** the report states that rollback affects future control-plane admissions only
- **THEN** it explicitly does not claim undo of SAP mutations, transport changes, object writes, or external side effects

### Requirement: Failure-injection hooks are typed bounded rehearsal evidence

Hooks SHALL be limited to bounded canary, postflight, and rollback-rehearsal evidence with frozen sanitized context and explicit closed status values. Missing, malformed, or asynchronous results SHALL be invalid evidence rather than pass evidence. Hook errors SHALL be classified without copying error text. Pre-activation hook failure SHALL deny activation. Hook evidence SHALL never become production, SAP, hosted-service, or live-service health evidence.

#### Scenario: Hook exception is classified and gated

- **GIVEN** a canary hook throws an implementation/test error
- **WHEN** workflow evidence is produced
- **THEN** the exact classification is a canary hook exception
- **THEN** hook error text is absent
- **THEN** production activation is denied

#### Scenario: Hook input cannot smuggle raw evidence

- **WHEN** a hook inspects its typed context
- **THEN** the context exposes only stage, artifact digest/generation metadata, runtime chain state, receipt metadata, evidence class, and immutable sanitized state needed for rehearsal assertions

#### Scenario: Hook registrations and results are closed immutable data

- **GIVEN** hook registrations whose objects are mutated after validation or results with inherited thenables, asynchronous promises, symbol keys, or extra data keys
- **WHEN** workflow evidence is produced
- **THEN** the original validated stage registration is used and malformed/asynchronous results are invalid evidence rather than pass evidence or unhandled rejections

### Requirement: Deployment-validation audit uses existing payload actions truthfully

When runtime audit capture is configured, workflow tooling SHALL emit existing `preflight`, `canary`, `postflight`, and `rollback_rehearsal` deployment-validation actions. Payloads SHALL use digests, artifact evidence, check counts/codes, evidence class, optional environment fingerprint, and non-claims digests. Capture failure SHALL be explicit best-effort evidence and SHALL never change admission, activation, rollback, or rejection outcomes.

#### Scenario: Audit capture failure does not change activation outcome

- **GIVEN** a valid candidate and an audit capture hook that fails for a workflow-stage event
- **WHEN** the workflow otherwise passes its activation gate
- **THEN** activation behavior is the same as without capture
- **THEN** the report carries explicit capture-failure evidence rather than silent success

#### Scenario: Rollback rehearsal audit remains mock evidence

- **WHEN** rollback rehearsal audit evidence is captured
- **THEN** the existing audit contract labels it mock/non-mutating evidence
- **THEN** production runtime state is not mutated by rehearsal

### Requirement: Operator surface exposure is deferred unless truthful

This slice SHALL remain transport-agnostic in `packages/adt-services`. MCP or other operator-facing wiring SHALL NOT expose fake hosted administration, fake production rollback, central collection, or live SAP/BTP validation. If no truthful local operator surface exists, MCP remains unchanged and operator UI/API exposure is deferred.

#### Scenario: MCP remains untouched in this slice

- **WHEN** this implementation is delivered without a truthful local operator control-plane surface
- **THEN** `packages/adt-mcp` is not modified
- **THEN** documentation does not imply that an operator console, hosted administration API, or production rollback service exists
