## Context

This implementation references, rather than restates, the approved architecture in `openspec/changes/design-hosted-operator-control-plane/` and the phase 2 implementation in `openspec/changes/implement-runtime-control-plane-consumption/`. It consumes only immutable authorization snapshots that carry phase 1 validated typed quota and server-ceiling payloads.

The implementation lives in `packages/adt-services` because admission accounting is transport-agnostic. No new publishable package is justified. MCP or client code may compose these adapters only at explicit safe seams; absence of production network-start instrumentation must remain explicit rather than be simulated.

## Decisions

### 1. Profile selection is explicit and role-referenced

Quota and server-ceiling profiles are not globally active merely because they appear in a bundle. For an admission event, the only selectable profiles are profiles referenced by current, unexpired, unrevoked role assignments in the invocation's immutable snapshot: `quotaProfileRefs` select quota profiles and `serverCeilingProfileRefs` select server-ceiling profiles. Write-authority role matching remains exact against the full authenticated principal. Quota/ceiling selection deliberately uses a separate stable accounting-principal match (kind/issuer/proxy namespace/tenant/subject), so credential-assurance or client-attestation rotation cannot silently deactivate an otherwise valid restrictive profile; this selection never widens write authority.

This is the deterministic v1 composition rule. The contract already places those refs on role scope, so treating unreferenced bundle profiles as globally applicable would make the refs meaningless. Unselected profiles are reported as inactive-policy applicability evidence for their declared dimensions. If future overlapping references become ambiguous, implementation must fail loudly; it must not invent arbitrary precedence.

### 2. Ceiling and quota scope are distinct

Selected server-ceiling profiles represent deployment-scoped shared ceilings for their declared surface and deployment. Their accounting key scope is `deployment` and does not include the caller principal.

Selected quota profiles represent principal-scoped quota. Their accounting key scope is `principal` and includes the canonical principal tuple. Bounded-local approximation additionally includes the runtime instance ID because a local instance can enforce only its own allocation.

Canonical digest keys include key version, policy family, dimension, profile ID, scope, stable canonical principal identity when principal-scoped, deployment tuple, runtime surface, runtime instance only for bounded-local approximation, window seconds, and deterministic window start. Stable principal identity is kind/issuer/proxy namespace/tenant/subject. They do not include display names, credential assurance, client attestation, other mutable authentication metadata, bundle generation, or policy generation. Therefore ordinary policy generation rotation or reauthentication with different assurance does not reset allowance. Only a semantic policy shape change that legitimately changes one of those tuple fields changes the key; merely re-signing or rotating generation metadata must not.

### 3. Baseline costs are dimension-inherent; inventory resolves weighted overrides

Every windowed admission dimension has an inherent positive integer baseline cost of exactly one unit per admission event. Surface invocation admission therefore counts one unit for one admitted CLI/MCP/REST invocation even when write-safety evidence contains several exact inventory matches. Exact inventory evidence is required only to resolve configured weighted-cost overrides; it is not required merely to count the baseline unit. This also means server-ceiling-only policies remain enforceable when no quota-policy payload or weighted-cost table exists.

If no configured weighted override applies to the exact evidence, the cost remains the baseline unit. Once weighted semantics apply, composite exact evidence uses deterministic conservative summation: each distinct exact inventory entry contributes its validated weighted cost or one unweighted unit, with duplicate entries deduplicated. If weighted overrides are configured for the dimension but exact inventory evidence cannot determine whether one applies, weighted-cost applicability is indeterminate and admission fails closed before consumption. Nonpositive or noninteger costs are rejected by phase 1 validation.

### 4. Atomicity and freshness are store-transaction properties

A windowed admission evaluates all applicable constraints as one atomic transaction. The transaction checks evidence freshness, fixed-window currency, deterministic authority deadline, and capacity before mutation. Freshness is evaluated at serialized transaction execution time rather than caller submission time. Caller-computed fixed-window input that is no longer current when the transaction executes fails closed without mutation. If any constraint is exhausted, accounting is unavailable, evidence is stale, or cost cannot be determined, no constraint in that admission is durably consumed. Accountant code must not consume first and reject later.

Strict governed accounting fails closed when the store cannot prove current accounting inside the explicit evidence window. The in-memory adapter uses its transaction clock as exact local evidence. The mock distributed adapter can inject stale evidence or transaction failure only to test failure semantics.

### 5. Fixed-window cleanup is deterministic and cannot reset live allowance

Fixed-window buckets carry both window start and window duration. Cleanup removes only buckets whose entire window ended before current transaction time and which have no active reservation. It never evicts the current window, never evicts a bucket merely to save memory while it is active, and never treats inability to evict as free allowance. The reference store also has deterministic fixed bucket capacity and deterministic outstanding-reservation capacity; before mutation, an atomic transaction that would exceed either bound fails closed without consuming any part. Reconciliation history is bounded to a fixed capacity. These bounds limit memory growth without resetting allowance.

### 6. Mutation reservation identity and lifecycle are runtime-owned

Reservation IDs are generated by trusted runtime code or a runtime-injected unique factory. Tool arguments and caller-controlled input must never create reservation IDs. A network-start API may receive an existing runtime-issued reservation ID solely as trusted state to commit or void; integration must not forward raw tool input.

Mutation reservation is created only after mutation-relevant dispatch authority exists. It must reserve at least one applicable windowed part; an empty reservation is invalid rather than untracked allowance. Its expiry is the earlier of the configured TTL and the end of every fixed window whose capacity it reserved, with calendar overflow clamped before serialization; it may not migrate stale-window allowance into a later window. Strict-evidence freshness requirements are persisted with the reservation and reapplied at commit even if the selecting assignment freshness boundary expires after reservation. It is committed only as part of an atomic SAP network-start transaction. Denial, cancellation before dispatch, expiry, or missing authority voids or reconciles it. Cleanup outcomes are truthful: a denial may say a reservation was voided only when the store confirms that transition; unknown/expired cleanup or unavailable cleanup remains explicit pending/reconciliation evidence. Expired uncommitted reservations emit `expired_unreconciled` evidence rather than silently becoming permanent consumption or silently returning free allowance. Void and commit emit explicit reconciliation evidence. Commit consumes the reserved mutation allowance atomically with SAP network-start consumption.

### 7. Network-start authority is temporal at network-start time

`admitSapNetworkStart` re-evaluates current bundle authority at the actual injected current time. A reservation created while authority was valid does not bypass expiry, offline-window exhaustion, or missing synchronization evidence. If authority is no longer current, every network start is denied, including an unreserved start; a reservation is voided or truthfully reconciled rather than committed. Deterministic bundle expiry/offline deadlines are also enforced inside the serialized accounting transaction so queueing cannot commit after the authority boundary. The explicit network-start runner performs a final read-only authority boundary check after awaited admission and before invoking caller-owned network work. If authority expires in that final gap, dispatch is denied; any already committed accounting is conservative exposure evidence, not green proof that network work started, and rollback is not fabricated.

SAP-start accounting is allowed only for actual SAP network starts. Ordinary client retries are separate invocation admissions. Internal SAP transport retries must either pass through the network-start accounting seam for each network attempt or carry an explicit reservation cost for the retry policy; they must not be invisible.

### 8. Instantaneous concurrency is lease composition, not refund accounting

SAP and session concurrency use acquire/release leases. A grant is atomic across all applicable lease constraints; release is exactly once. Queued cancellation consumes no lease. These leases are composed around existing local concurrency runners such as `SapRequestSemaphore` rather than replacing them. Lease release never refunds a windowed counter. Lease requirements are derived only while bundle authority is current; expired or stale authority must not continue enforcing stale policy as if it were central truth. Because central leases are additive narrowing, absence of current central authority leaves the existing local concurrency control in force rather than inventing a broader or stale central constraint.

### 9. Applicability evidence is exhaustive and non-green for unsupported control

Admission evidence enumerates selected and unselected policy dimensions honestly. Disabled dimensions are unenforced. Inapplicable surfaces are not applicable. Unwired surfaces are unenforced. Unsupported dimensions such as control-plane API operations or unavailable edge/queue controls are unenforced. Missing current authority is unenforced or denied according to strictness, never green. Local exact mode is labeled per-instance; bounded approximation is labeled approximate with explicit local allocation and aggregate exposure.

### 10. Failure modes are truthful

`strict_governed` fails closed on unavailable or stale accounting evidence. `bounded_local_approximation` enforces explicit `localAllocation` locally and labels reconciliation/aggregate exposure; unknown global usage is never represented as zero after offline expiry. `disabled` is explicit operator configuration and appears as unenforced evidence. The mock distributed store and its failure controls are exported only through the explicit `@abapify/adt-services/testing` test surface, never the production root API. It is a reference test double: passing tests against it proves adapter semantics and failure handling, not production distributed deployment readiness.

### 11. MCP/client integration must not fake seams

MCP integration may compose dispatch admission before write-safety, mutation reservation after write-safety and exact role-scope authority establish the mutation boundary, and finalization after the handler outcome only where the existing lifecycle can guarantee it. Trusted outer admission such as edge/authentication/deployment policy must run before central quota consumes dispatch allowance; unauthenticated or edge-denied callers must not burn a victim principal's quota. Central quota then runs after that trusted admission and before write-safety evaluation. This implementation wires invocation-dispatch quota in the non-destination MCP write-safety path because that path can construct one invocation-scoped hook early, execute it in that order, and reuse the same immutable snapshot afterward. It does not wire mutation reservations or SAP network starts into MCP production dispatch in this slice: the destination lifecycle lacks an equivalent safely shared finalization boundary, and the shared client transport does not yet expose a fully mutation-aware network-start adapter. The explicit network-start runner is tested against a mock transport seam instead. Central quota remains conjunctive and narrowing-only.
