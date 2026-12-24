## ADDED Requirements

### Requirement: Hosted service contracts are versioned bounded evidence

The implementation SHALL provide strict `hosted-control-plane/v1` service contracts and a `hosted-control-plane-backup/v1` backup manifest contract. Inputs, receipts, recovery observations, support/status evidence, errors, and backup manifests SHALL be deterministic machine-checkable data with closed reason codes, bounded collections, canonical serialization, deterministic SHA-256 digest helpers, evidence-class labels, and fixed non-claims.

#### Scenario: Canonical service digest ignores hostile key insertion order

- **GIVEN** two semantically identical service receipt objects constructed with different object key insertion order
- **WHEN** canonical serialization and exposed digest helpers run
- **THEN** the serialized bytes and SHA-256 digest are identical
- **WHEN** any contract evidence field changes
- **THEN** the digest changes

#### Scenario: Hostile contract input is rejected before canonicalization

- **GIVEN** contract input carrying accessor properties, `__proto__` data keys, deeply nested hostile input, or collections beyond documented bounds
- **WHEN** strict validation runs
- **THEN** the input is rejected loudly with a stable machine-readable reason code and bounded traversal work

#### Scenario: Fixed non-claims are preserved

- **WHEN** any service receipt, support/status evidence, backup manifest, or backup restore result is produced
- **THEN** it carries fixed non-claims for validated multi-tenant SaaS isolation, cross-process persistence safety, production HA/DR, compliance/certification, live SAP/BTP/XSUAA validation, signing-key custody, production backup execution, and distributed exact control-plane authority

### Requirement: Operator authorization is typed injected and fail-closed

Every operator administration operation SHALL require an injected authorizer returning typed operator identity: stable operator-id digest, tenant binding evidence, and separated roles. Ordinary operator operation input SHALL never be trusted for operator identity, tenant membership, role, or permission claims. Missing authorizer, identity, tenant binding, or role SHALL fail closed before mutation. Failures SHALL use bounded errors without credential disclosure or resource-existence oracles.

#### Scenario: Self-asserted operator identity is ignored

- **GIVEN** operation input containing caller-supplied operator id, role, tenant membership, or credential claims
- **WHEN** a privileged operation runs
- **THEN** those input fields do not authorize the operation
- **THEN** the operation is denied unless the injected authorizer independently returns matching typed identity

#### Scenario: Missing role or tenant binding denies mutation

- **GIVEN** an authenticated operator without the required role or tenant binding
- **WHEN** publication, activation assignment, enrollment administration, backup creation, or restore rehearsal is requested
- **THEN** the operation is denied before state mutation with a stable authorization reason

#### Scenario: Reference credential comparison is constant-time and non-persisting

- **GIVEN** the reference digest-based authorizer helper
- **WHEN** correct and incorrect credentials are compared
- **THEN** comparison uses constant-time digest equality
- **THEN** raw credentials are never stored, emitted, or copied into receipts, errors, logs, audit payloads, or support evidence

### Requirement: Bundle lifecycle is tenant-scoped validated immutable evidence

Bundle publication, inspection, and activation assignment SHALL compose existing strict signed bundle validation using tenant trust anchors supplied only by operator deployment configuration. The service SHALL never sign bundles, embed signing keys, or accept trust anchors/key material from bundle content or caller input. Validated artifacts SHALL be immutable, digest-bound, and tenant-bound. Cross-tenant replay SHALL fail closed when tenant anchors differ.

#### Scenario: Cross-tenant signed bundle replay fails

- **GIVEN** a bundle valid for one tenant and service configuration for another tenant with different trust anchors
- **WHEN** publication or activation assignment is requested for the second tenant
- **THEN** strict validation rejects it and no artifact or activation assignment is stored

#### Scenario: Invalid expired or superseded bundle cannot become stored authority

- **GIVEN** a malformed, invalidly signed, expired, rollback-inconsistent, or superseded bundle
- **WHEN** publication or activation assignment runs
- **THEN** validation fails with the underlying exact classification
- **THEN** service state remains unchanged apart from explicit failed-operation evidence

#### Scenario: Tenant isolation claim remains bounded

- **WHEN** tenant support/status evidence is emitted
- **THEN** tenant key scoping and trust-anchor separation are labeled tenant-isolation primitives
- **THEN** validated multi-tenant SaaS isolation remains an explicit non-claim, including the identical-anchor operator-misconfiguration case

#### Scenario: Expired activation evidence is not current authority

- **GIVEN** an activation assignment whose artifact expiry has passed
- **WHEN** heartbeat assignment evidence, recovery reconciliation, or support status is produced
- **THEN** the expired assignment remains historical evidence but is not exposed or classified as current authority

#### Scenario: Activation assignment revalidates current trust

- **GIVEN** a previously published artifact whose signature no longer validates under currently configured tenant trust anchors
- **WHEN** activation assignment is requested
- **THEN** assignment is rejected before mutation even if the artifact remains inside its bundle activation window

### Requirement: Enrollment heartbeat and recovery are expiring non-authoritative evidence

Runtime enrollment SHALL be operator-administered. Instance credentials SHALL authenticate enrolled instances through bounded expiring heartbeat leases. Heartbeats SHALL not self-escalate privilege, renew expired leases, or create authority. Reconciliation SHALL treat generation/digest observations as evidence only. Unknown higher generations, digest conflicts, expired leases, and generation gaps SHALL produce explicit evidence and never become authority by last-write-wins.

#### Scenario: Heartbeat cannot renew expired privilege

- **GIVEN** an enrolled runtime instance whose heartbeat lease expiry has passed
- **WHEN** the instance sends a heartbeat
- **THEN** the heartbeat is rejected or reported expired
- **THEN** no lease is renewed and no privilege or authority is resurrected

#### Scenario: Unknown higher generation is conflict evidence only

- **GIVEN** an enrolled instance observation reporting a generation higher than the highest generation known to the service
- **WHEN** recovery reconciliation runs
- **THEN** the observation is explicit unknown-higher-generation evidence
- **THEN** the service does not adopt it as authority or mutate activation assignment from it

#### Scenario: Published artifact is not authority before assignment

- **GIVEN** a validated artifact that has been published but has no activation assignment
- **WHEN** an instance observation reports that artifact generation and digest
- **THEN** the observation is explicit not-current-authority evidence
- **THEN** only an operator activation assignment can make it match authority

#### Scenario: Digest conflict and generation gap are explicit evidence

- **GIVEN** observations with the same generation but different digests or with a generation sequence gap
- **WHEN** recovery reconciliation runs
- **THEN** deterministic conflict or gap evidence is emitted
- **THEN** last-write-wins authority is not applied

#### Scenario: Bounded recovery evidence does not block heartbeat renewal

- **GIVEN** the recovery observation ledger is at its bounded capacity
- **WHEN** an unexpired authenticated heartbeat includes generation and digest evidence
- **THEN** the lease renewal succeeds without evicting existing recovery evidence
- **THEN** the observation is explicitly labeled as not retained at the capacity bound
- **THEN** direct recovery recording still fails closed at the bound rather than overwriting evidence

### Requirement: Reference persistence is atomic bounded single-process storage

Local reference persistence SHALL use bounded canonical JSON files with deterministic digests, schema/version/tenant binding validation, temporary-write plus atomic rename, corruption rejection, and serialized writes within one service process. Corrupt, incompatible, oversized, or tenant-mismatched data SHALL fail closed. Cross-process concurrent write safety SHALL remain an explicit unvalidated non-claim.

#### Scenario: Corrupt persistence file is rejected

- **GIVEN** a truncated, malformed, digest-mismatched, incompatible-version, or tenant-mismatched persistence file
- **WHEN** the store is opened or restored
- **THEN** loading fails closed with stable corruption or incompatibility classification
- **THEN** partial content is not accepted as valid state

#### Scenario: Store write is atomic within one process

- **WHEN** service state is persisted successfully
- **THEN** the complete canonical document is written through a temporary file and atomic rename
- **THEN** concurrent writes within the service process are serialized
- **THEN** no cross-process lock or multi-writer safety is claimed

### Requirement: Backup and restore rehearsal revalidate trust without resurrection

Backup creation SHALL emit deterministic schema-versioned manifests/digests binding tenant, artifact generations/digests, enrollment metadata, and expiry evidence. Restore validation/rehearsal SHALL reject corruption, incompatibility, tenant/trust-anchor mismatch, expired authority and superseded generations. Restore SHALL revalidate trust using configured tenant anchors rather than backup claims, never resurrect expired/superseded authority, and never claim production execution or DR proof.

#### Scenario: Corrupt or incompatible backup is rejected

- **GIVEN** a backup manifest with digest mismatch, unsupported schema version, tenant mismatch, missing required artifact metadata, or corrupted artifact evidence
- **WHEN** restore validation or rehearsal runs
- **THEN** the backup is rejected with stable classification and no service mutation occurs

#### Scenario: Restore rehearsal revalidates anchors

- **GIVEN** a syntactically valid backup whose bundle cannot validate under the currently configured tenant trust anchors
- **WHEN** restore rehearsal runs
- **THEN** the backup is rejected even if backup contents claim prior validation

#### Scenario: Expired authority is not resurrected

- **GIVEN** a backup containing expired bundle, lease, or authority evidence
- **WHEN** restore rehearsal runs at or after expiry
- **THEN** expired material remains non-authoritative
- **THEN** the result states no production restore execution or HA/DR validation

### Requirement: Explicit restore requires independent operator administration authority

Backup export and validation-only rehearsal SHALL require backup-operator authority. Explicit restore SHALL require operator-admin authority because it replaces cross-domain enrollment and activation evidence. Backup-operator authority alone SHALL NOT execute restore.

#### Scenario: Backup operator cannot execute restore alone

- **GIVEN** an operator identity with backup-operator authority but without operator-admin authority
- **WHEN** explicit restore is requested
- **THEN** the request fails closed before validation or mutation

### Requirement: Restore does not resurrect rotated enrollment authority

Restore validation/rehearsal SHALL reject backup evidence that would replace newer enrolled instance credential authority for the same instance with older rotated-out credential authority, omit current enrollment anti-resurrection evidence, roll back a heartbeat lease, reactivate the same expired lease, or move the newest activation assignment backward. Rejection SHALL be atomic before mutation.

#### Scenario: Rotated instance credential is not resurrected

- **GIVEN** a backup containing an older instance credential enrollment and current state containing a newer enrollment for the same instance
- **WHEN** restore validation or rehearsal runs
- **THEN** the backup is rejected as authority resurrection and no service mutation occurs

#### Scenario: Expired heartbeat lease is not reactivated

- **GIVEN** a backup containing the same enrollment lease authority whose lease has expired in current state
- **WHEN** restore validation or rehearsal runs
- **THEN** the backup is rejected as authority resurrection and no service mutation occurs

#### Scenario: Superseded activation assignment is not restored

- **GIVEN** a backup whose newest activation assignment is older than the current state's newest assignment
- **WHEN** restore validation or rehearsal runs
- **THEN** the backup is rejected as authority resurrection and no service mutation occurs

### Requirement: Optional HTTP operator API is thin bounded and fail-closed

The `packages/adt-server` HTTP exposure SHALL be optional and unavailable unless explicit control-plane configuration is supplied. HTTP wiring SHALL be a thin adapter over service-core operations. Bodies, collections, concurrency, and error responses SHALL be bounded. Authentication/authorization failures SHALL avoid credential disclosure and resource-existence oracles. OpenAPI SHALL document only implemented routes and evidence boundaries. No hardcoded credentials SHALL be introduced.

#### Scenario: Unconfigured control-plane routes are unavailable

- **GIVEN** an adt server started without control-plane service configuration
- **WHEN** a control-plane operator route is requested
- **THEN** the route is unavailable rather than insecurely open

#### Scenario: Unauthenticated and unauthorized requests fail closed

- **GIVEN** a request with missing/invalid credentials or insufficient operator role
- **WHEN** a control-plane mutation route is requested
- **THEN** the request fails before service mutation with a stable bounded error
- **THEN** credentials, secrets, and unrelated resource existence are not disclosed

#### Scenario: HTTP adapters do not move business logic into adt-server

- **WHEN** control-plane HTTP routes are implemented
- **THEN** validation, authorization decisions, state mutation, recovery, backup, and audit semantics remain in `packages/adt-services`
- **THEN** `packages/adt-server` only adapts transport input/output and error mapping

### Requirement: Audit and support evidence are additive bounded and truthful

Best-effort audit capture SHALL be additive at operator administration and bundle lifecycle seams using existing audit contracts. Audit failure SHALL be explicit evidence and never change authorization, validation, mutation, backup, recovery, or quota outcomes. Support/status surfaces SHALL return only bounded counts, digests, expiration metadata, and evidence classes. They SHALL never expose credentials, signing material, secrets, arbitrary input payloads, or unverified principal claims.

#### Scenario: Audit capture failure does not change mutation outcome

- **GIVEN** an audit capture hook that fails or is unavailable
- **WHEN** an otherwise authorized valid mutation completes
- **THEN** the mutation outcome remains the service-core outcome
- **THEN** the receipt explicitly marks audit capture failure or unavailable evidence

#### Scenario: Audit evidence cannot convert denial into success

- **GIVEN** an unauthorized or invalid operation
- **WHEN** audit capture succeeds
- **THEN** the operation remains denied
- **THEN** audit evidence is not represented as authorization or validation proof

#### Scenario: Support output remains redacted machine-checkable evidence

- **WHEN** support/status evidence is returned
- **THEN** it contains only bounded counts, digests, timestamps/expiry metadata, reason codes, evidence classes, and non-claims
- **THEN** it contains no credentials, signing keys, raw bundles, secrets, arbitrary caller input, or unverified principal claims
