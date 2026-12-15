## ADDED Requirements

### Requirement: Atomic governed admission accounting

The runtime SHALL evaluate applicable windowed ceilings and quotas for one admission event atomically. Only role-referenced active profiles apply, and denial SHALL leave no partial durable consumption. Evidence freshness, fixed-window currency, deterministic authority deadlines, and capacity SHALL be evaluated at serialized transaction execution time rather than merely at caller submission time.

#### Scenario: Atomic multi-constraint success

- **GIVEN** an immutable snapshot references one quota profile and one server-ceiling profile through current role assignments
- **AND** every applicable windowed constraint has sufficient capacity for the admission cost
- **WHEN** invocation dispatch admission is evaluated
- **THEN** every applicable constraint is consumed atomically exactly once
- **THEN** the decision is allowed

#### Scenario: Atomic multi-constraint denial leaks no allowance

- **GIVEN** one applicable quota or server-ceiling constraint lacks sufficient capacity
- **WHEN** invocation dispatch admission is evaluated
- **THEN** the decision is denied
- **THEN** no applicable constraint records durable consumption for that denied event

#### Scenario: Serialized transaction-time expiry consumes nothing

- **GIVEN** caller-computed fixed-window accounting input was current when admission started
- **WHEN** the serialized store transaction executes after that fixed window or deterministic authority deadline expired
- **THEN** the transaction fails closed without consumption or commit
- **THEN** stale-window allowance is not consumed as though submission time were transaction time

#### Scenario: Ordinary client retry is a separate admission

- **GIVEN** an invocation dispatch was admitted and later failed before or after transport handling
- **WHEN** the ordinary client retries the invocation as a new invocation event
- **THEN** dispatch admission consumes dispatch allowance again
- **THEN** the retry is not treated as the same admission event merely because request content is similar

#### Scenario: Unreferenced profile does not enforce silently

- **GIVEN** a bundle contains a quota or server-ceiling profile not referenced by any current matching role assignment
- **WHEN** admission evidence is produced
- **THEN** that profile does not consume or deny as an active profile
- **THEN** its declared dimensions are reported as inactive-policy evidence rather than disappearing or appearing enforced

### Requirement: Canonical accounting keys and bounded window state

Windowed accounting keys SHALL be canonical collision-resistant tuples or digests bound to the full accounting scope. Generation metadata alone SHALL NOT reset allowance, and cleanup SHALL NOT evict live current-window state.

#### Scenario: Distinct deployments do not share buckets

- **GIVEN** two deployments use otherwise identical profile IDs, principals, dimensions, surfaces, and windows
- **WHEN** accounting keys are derived
- **THEN** the deployment tuples produce distinct bucket keys

#### Scenario: Generation rotation does not reset allowance

- **GIVEN** a principal consumed allowance under one bundle or policy generation
- **WHEN** a newer valid bundle or policy generation activates with the same semantic accounting key tuple
- **THEN** existing consumption in the same window remains effective
- **THEN** allowance is not reset merely because generation metadata changed

#### Scenario: Authentication metadata does not split principal allowance

- **GIVEN** the same kind/issuer/proxy namespace/tenant/subject principal consumes allowance in one fixed window
- **WHEN** a later admission presents different credential assurance or client attestation metadata for that same stable subject
- **THEN** principal-scoped accounting uses the same allowance bucket
- **THEN** quota/ceiling profile selection continues to use the stable accounting principal identity while write-authority role matching remains exact
- **THEN** reauthentication metadata does not reset, duplicate, or silently remove the principal's restrictive allowance

#### Scenario: Expired buckets are bounded without resetting live windows

- **GIVEN** old fixed-window buckets exist whose windows fully expired and which have no active reservation
- **WHEN** deterministic cleanup runs at a later transaction time
- **THEN** expired inactive buckets may be removed
- **THEN** current-window or reservation-active buckets are not evicted as a means of freeing capacity

#### Scenario: Bucket capacity fails closed without evicting live allowance

- **GIVEN** deterministic bucket capacity is fully occupied by live windows or reservations
- **WHEN** an atomic transaction would create another bucket
- **THEN** the transaction fails closed before any consumption
- **THEN** existing live buckets are not evicted or reset to make room

#### Scenario: Outstanding reservation capacity fails closed

- **GIVEN** deterministic outstanding-reservation capacity is fully occupied
- **WHEN** another mutation reservation transaction is evaluated
- **THEN** the transaction fails closed before creating reservation state
- **THEN** memory growth is bounded without silently dropping or rewriting existing reservation evidence

### Requirement: Baseline and weighted accounting costs

Each dimension SHALL have an inherent baseline cost of one unit per admission event. Exact inventory SHALL be required only for weighted override resolution. Indeterminate, overflowing, or order-dependent weighted cost evidence SHALL fail closed before consumption and SHALL NOT remain green enforcement evidence.

#### Scenario: Server-ceiling-only admission uses baseline cost

- **GIVEN** a selected deployment server ceiling applies and no quota-policy weighted cost evidence exists
- **WHEN** invocation dispatch admission is evaluated
- **THEN** the admission costs exactly one baseline unit
- **THEN** absence of quota-policy payload evidence does not make the ceiling unenforceable

#### Scenario: Unweighted exact composite evidence remains one surface invocation unit

- **GIVEN** one admitted surface invocation has several exact inventory matches and no applicable weighted override
- **WHEN** invocation dispatch accounting derives its cost
- **THEN** the cost is exactly one baseline unit for that admitted invocation

#### Scenario: Weighted composite exact evidence uses deterministic summed cost

- **GIVEN** weighted semantics apply to distinct exact inventory entries with total inventory-backed cost three
- **WHEN** admission accounting derives its weighted cost
- **THEN** the cost is exactly three
- **THEN** neither the first entry alone nor an arbitrary precedence choice is used

#### Scenario: Unknown operation without weighted semantics uses baseline cost

- **GIVEN** no weighted overrides are configured for the dimension and exact inventory evidence is unavailable
- **WHEN** admission accounting derives its cost
- **THEN** the cost is exactly one baseline unit
- **THEN** an ordinary unknown read is not denied merely because write inventory is sparse

#### Scenario: Indeterminate weighted applicability fails closed

- **GIVEN** weighted overrides are configured for the dimension but exact inventory evidence cannot determine whether one applies
- **WHEN** strict governed admission accounting is evaluated
- **THEN** admission is denied before consumption
- **THEN** the operation is not admitted as zero-cost

#### Scenario: Weighted overflow and unknown evidence fail closed deterministically

- **GIVEN** weighted exact costs cannot be summed within the safe integer range or unknown evidence precedes a later exact mutation entry
- **WHEN** admission accounting derives cost or mutation relevance
- **THEN** overflow is cost-indeterminate and mutation relevance does not depend on input ordering
- **THEN** admission cannot proceed with arbitrary, truncated, or falsely green cost evidence

### Requirement: Mutation reservation lifecycle is truthful and runtime-owned

Mutation reservations SHALL use trusted runtime-generated IDs and truthful reserve, commit, void, expire, and reconcile semantics. Commit SHALL occur only for actual admitted SAP network-start evidence. A reservation SHALL contain at least one windowed part, SHALL persist strict-evidence requirements for commit even if assignment selection later expires, and SHALL report cleanup outcomes truthfully rather than claiming a void that the store did not confirm.

#### Scenario: Reservation commits only at actual network start

- **GIVEN** a mutation reservation exists after mutation-relevant dispatch authority is established
- **WHEN** actual SAP network-start evidence is admitted before expiry while authority remains current
- **THEN** SAP network-start allowance and the reserved mutation allowance are consumed atomically
- **THEN** explicit commit reconciliation evidence is recorded

#### Scenario: Reservation voids before dispatch

- **GIVEN** a mutation reservation exists
- **WHEN** downstream write-safety, scoped authority, cancellation, or another pre-dispatch denial prevents dispatch
- **THEN** the reservation is voided exactly once
- **THEN** no SAP network-start allowance is consumed
- **THEN** explicit void reconciliation evidence is recorded

#### Scenario: Expired reservation is explicit reconciliation evidence

- **GIVEN** a mutation reservation expires without commit or void evidence
- **WHEN** reconciliation runs after expiry
- **THEN** the reservation is recorded as expired and unreconciled
- **THEN** the implementation does not silently treat it as committed network work
- **THEN** the implementation does not silently hide the abandoned allowance transition

#### Scenario: Post-expiry void does not rewrite terminal evidence

- **GIVEN** a mutation reservation has already expired without commit or void evidence
- **WHEN** a later cancellation, denial, or void finalization is attempted
- **THEN** the terminal evidence remains `expired_unreconciled`
- **THEN** the later finalization does not rewrite history as though the reservation had been active until that later instant

#### Scenario: Reserved strict freshness survives assignment-selection expiry

- **GIVEN** a strict mutation reservation was created while its selecting assignment was current
- **WHEN** commit is evaluated after that assignment-selection freshness boundary expires but before reservation expiry
- **THEN** the strict accounting freshness requirement persisted with the reservation still applies inside the atomic commit transaction
- **THEN** stale evidence cannot commit merely because current role selection no longer recomputes that constraint

#### Scenario: Cleanup outcome is truthful

- **GIVEN** network-start or downstream admission is denied for an existing reservation
- **WHEN** reservation cleanup succeeds, finds the reservation already expired/unknown, or cannot be confirmed because accounting is unavailable
- **THEN** denial evidence describes the actual cleanup outcome
- **THEN** the primary denial is preserved and unconfirmed cleanup remains pending rather than being reported as a successful void

#### Scenario: Empty reservation is invalid

- **GIVEN** mutation reservation creation is attempted
- **WHEN** no windowed accounting part would be reserved
- **THEN** the implementation does not create empty untracked reservation state

#### Scenario: No applicable mutation window requires no reservation

- **GIVEN** current authority exists and exact inventory evidence proves mutation relevance
- **AND** no selected mutation-dispatch window applies to the admission surface
- **WHEN** mutation reservation admission is evaluated
- **THEN** central quota admission allows the mutation boundary without requiring a reservation object
- **THEN** applicability evidence remains explicit rather than turning missing central coverage into a denial

#### Scenario: Reservation cannot cross its reserved fixed window

- **GIVEN** a mutation reservation consumes capacity in a fixed window
- **WHEN** the reservation expiry is calculated or SAP network start occurs after that window ends
- **THEN** the reservation expires no later than the reserved window end
- **THEN** stale-window allowance is not migrated into a later window

#### Scenario: Caller-controlled reservation identity is ignored

- **GIVEN** invocation or tool-shaped input contains a reservation-looking identifier
- **WHEN** mutation reservation creation runs
- **THEN** the implementation uses a trusted runtime-generated unique identifier instead
- **THEN** network-start commit accepts only runtime-issued trusted reservation state

### Requirement: SAP network-start accounting is temporal and evidence-bound

SAP network-start allowance SHALL be consumed only for actual SAP network starts. Internal retries SHALL consume additional cost or explicit retry reservation cost. Bundle authority SHALL be re-evaluated at network-start time and inside the serialized accounting transaction. Stale authority SHALL deny every network start and SHALL void or truthfully reconcile a reservation rather than commit it. The explicit runner SHALL recheck authority immediately before caller-owned network work.

#### Scenario: Pre-client denial consumes no SAP-start unit

- **GIVEN** invocation dispatch or mutation authority denies before SAP dispatch
- **WHEN** no SAP network request starts
- **THEN** no SAP network-start allowance is consumed

#### Scenario: Authority expiry at network start denies commit

- **GIVEN** a mutation reservation was created while authority was current
- **WHEN** actual SAP network-start admission runs after bundle authority or its permitted offline window expired
- **THEN** the network start is denied
- **THEN** the mutation reservation is voided or truthfully reported as already expired/pending reconciliation rather than committed

#### Scenario: Unreserved network start is also denied when authority is stale

- **GIVEN** no mutation reservation is attached to a network-start admission
- **WHEN** bundle authority or its permitted offline window is no longer current at network-start time
- **THEN** the network start is denied
- **THEN** stale authority is not treated as unenforced permission to dispatch

#### Scenario: Post-admission authority boundary is rechecked before network work

- **GIVEN** SAP network-start accounting was admitted in an awaited async transaction
- **WHEN** authority expires before the explicit runner invokes caller-owned network work
- **THEN** the runner denies the network callback
- **THEN** any already committed accounting is reported as conservative exposure evidence rather than green proof that network work started

#### Scenario: Internal retry is not invisible

- **GIVEN** one admitted invocation causes multiple internal SAP network attempts
- **WHEN** each actual network attempt reaches the transport seam
- **THEN** each attempt consumes SAP network-start cost or an explicit retry reservation cost
- **THEN** retries are not hidden inside one zero-cost invocation admission

### Requirement: Trusted admission precedes central quota consumption

Trusted edge, authentication, deployment, or outer tool admission SHALL complete before central quota consumes invocation-dispatch allowance. Central quota admission SHALL still occur before write-safety evaluation so downstream write or scope denial consumes the admitted invocation exactly once.

#### Scenario: Edge-denied caller cannot burn quota

- **GIVEN** a principal has limited invocation-dispatch allowance
- **WHEN** trusted outer admission denies a caller before central quota admission
- **THEN** no invocation-dispatch allowance is consumed for that denied attempt
- **THEN** a later trusted admitted invocation is not denied merely because the edge-denied attempt occurred

### Requirement: Strict, bounded approximate, and disabled accounting modes are truthful

Strict accounting SHALL fail closed when fresh current evidence is unavailable. Bounded approximation SHALL enforce explicit local allocation and label aggregate exposure; disabled controls SHALL remain visible as unenforced.

#### Scenario: Stale strict evidence consumes nothing

- **GIVEN** strict governed accounting evidence is outside the permitted evidence window
- **WHEN** an atomic admission transaction is evaluated
- **THEN** the admission is denied as stale
- **THEN** no windowed consumption or reservation mutation has already occurred inside that transaction

#### Scenario: Store failure fails strict mutation admission closed

- **GIVEN** a strict mutation-relevant admission requires accounting
- **WHEN** the accounting store transaction is unavailable
- **THEN** admission is denied
- **THEN** no partial durable consumption or reservation exists

#### Scenario: Bounded approximation honors local allocation

- **GIVEN** a dimension declares bounded local approximation with limit ten and local allocation one
- **WHEN** one local runtime instance admits one unit
- **THEN** a second concurrent local admission in the same window is denied
- **THEN** evidence labels the result as bounded local approximation rather than exact global accounting

#### Scenario: Multi-instance exposure is explicit

- **GIVEN** bounded local approximation is used by `N` independent runtime instances
- **WHEN** operators inspect accounting evidence or documentation
- **THEN** aggregate exposure is described as approximately `N × localAllocation` until a real distributed deployment exists
- **THEN** local exact accounting is described as per-instance evidence only

#### Scenario: Disabled control is visible unenforced evidence

- **GIVEN** an operator explicitly configures a quota dimension as disabled
- **WHEN** admission applicability evidence is produced
- **THEN** that dimension is reported as unenforced because it is operator-disabled
- **THEN** it is not reported as enforced or absent

### Requirement: Applicability evidence enumerates unsupported and inapplicable control truthfully

Applicability evidence SHALL enumerate relevant policy dimensions and declared surfaces honestly. Unsupported or unwired dimensions, inapplicable surfaces, inactive profiles, operator-disabled controls, missing current authority, and missing cost evidence SHALL be represented as unenforced, not applicable, or denied evidence according to their semantics. They SHALL NOT be represented as green enforced controls merely because no constraint object reached enforcement.

#### Scenario: Unsupported dimension is unenforced

- **GIVEN** policy declares a dimension for which this implementation has no enforced control-plane API, edge, or queue seam
- **WHEN** applicability evidence is produced
- **THEN** that dimension is reported as unsupported and unenforced
- **THEN** it is not omitted merely because it was filtered from active enforcement

#### Scenario: Inapplicable surface is not applicable

- **GIVEN** a dimension declares only a surface different from the runtime surface
- **WHEN** applicability evidence is produced for the runtime surface
- **THEN** the dimension is reported as not applicable for that surface
- **THEN** no enforcement or consumption occurs for that admission

#### Scenario: Unwired declared surface is unenforced

- **GIVEN** a dimension declares a surface that this runtime instance has not wired to quota admission
- **WHEN** applicability evidence is produced
- **THEN** the dimension is reported as unenforced because the surface is unwired
- **THEN** the evidence does not claim green enforcement

#### Scenario: Implemented windowed ceiling is not misreported unsupported for another admission kind

- **GIVEN** a server-ceiling dimension has implemented windowed accounting for SAP request rate or mutation admission
- **WHEN** evidence is produced for a different admission kind
- **THEN** it is reported as not applicable for that admission kind
- **THEN** it is not misreported as an unsupported unimplemented dimension

### Requirement: Instantaneous concurrency uses additive acquire-release leases

SAP and session concurrency controls SHALL use acquire/release leases rather than windowed quota refunds. Multi-resource lease acquisition SHALL be atomic, deterministic, exactly-once release, immutable after capture, and composable with existing local SAP concurrency mechanisms. Cancellation while queued SHALL consume no lease. Central lease composition SHALL NOT replace or weaken existing local semaphores.

#### Scenario: Lease release is exactly once

- **GIVEN** a concurrency lease was acquired
- **WHEN** release is invoked more than once
- **THEN** only the first release decrements active lease state
- **THEN** subsequent release calls have no effect

#### Scenario: Queued cancellation consumes no lease

- **GIVEN** a lease request is waiting because capacity is exhausted
- **WHEN** its cancellation signal fires before grant
- **THEN** it is removed from the queue without acquiring capacity
- **THEN** cancellation does not erase a separate invocation's admission or consume SAP-start allowance

#### Scenario: Existing local semaphore remains composed

- **GIVEN** an existing local operation runner or semaphore enforces process-local SAP concurrency
- **WHEN** central lease-bound composition wraps it
- **THEN** the inner runner still executes its own concurrency control
- **THEN** central lease admission can only narrow the operations that reach the inner runner

#### Scenario: Stale authority does not enforce stale lease policy

- **GIVEN** a snapshot contains lease-bearing quota or ceiling profiles
- **WHEN** bundle authority or its permitted offline evidence window is no longer current at lease derivation time
- **THEN** no stale central lease requirement is derived from that authority
- **THEN** existing local concurrency control remains the only concurrency control rather than stale central policy masquerading as current truth

### Requirement: Central quota is conjunctive and narrowing-only

Central quota accounting SHALL remain an additional narrowing layer after or around existing write safety, role authority, destination/scoped authorization, local user/IP rate limiting, SAP concurrency, audit, and SAP authorization. It SHALL NOT bypass, replace, weaken, or impersonate any of those controls. Adapter APIs SHALL make missing production wiring explicit rather than pretending network-start or control-plane API coverage exists.

#### Scenario: Central quota denial composes with existing denial

- **GIVEN** local write-safety or scoped enforcement denies an operation
- **WHEN** central quota accounting is composed
- **THEN** the operation remains denied
- **THEN** quota admission cannot convert that denial into an allow

#### Scenario: Quota allowance does not bypass write safety

- **GIVEN** central quota admission has available allowance
- **WHEN** write safety or role authority denies the operation
- **THEN** the effective operation is still denied
- **THEN** no mutation reservation is committed merely because quota allowance existed

#### Scenario: Mock distributed evidence is not production proof

- **GIVEN** tests pass against the reference mock distributed-store adapter
- **WHEN** implementation evidence is reported
- **THEN** the evidence is labeled as mock or emulator adapter evidence
- **THEN** the mock store and failure controls remain outside the production root API surface
- **THEN** no production distributed-service availability, consistency, or deployment readiness is claimed
