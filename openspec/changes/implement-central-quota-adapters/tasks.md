## 1. Contracts and accounting adapters

- [x] Carry validated quota/server-ceiling typed payloads in immutable runtime snapshots.
- [x] Define quota admission, applicability, lease, reservation, reconciliation, and store contracts.
- [x] Implement canonical collision-resistant accounting keys that exclude bundle/policy generation.
- [x] Implement bounded in-memory fixed-window accounting with atomic multi-constraint consumption.
- [x] Implement mock distributed-store adapter with deterministic unavailability/staleness injection.
- [x] Put strict evidence freshness inside atomic store transactions.
- [x] Implement deterministic expired-window cleanup, fixed bucket capacity, and bounded reconciliation history.

## 2. Admission and reservation semantics

- [x] Implement role-referenced deterministic profile selection and inactive-profile evidence.
- [x] Implement exhaustive applicability evidence for disabled, unsupported, inapplicable, unwired, inactive, and missing-authority cases.
- [x] Implement baseline unit costs, exact-inventory weighted overrides, and deterministic weighted composite summing.
- [x] Implement invocation dispatch admission with atomic multi-constraint behavior.
- [x] Implement trusted runtime-generated mutation reservation IDs.
- [x] Implement reserve, void, expiry reconciliation, and atomic network-start commit semantics.
- [x] Re-evaluate bundle authority at network-start time and void reservations when authority is stale.
- [x] Implement strict, bounded-local approximation, and disabled mode behavior with truthful evidence.

## 3. Lease composition

- [x] Implement FIFO atomic multi-resource SAP/session concurrency lease allocator.
- [x] Implement exactly-once release and queued cancellation semantics.
- [x] Implement composition around existing operation runners without replacing local semaphores.

## 4. Regression evidence

- [x] Test ordinary client retries as separate invocation admissions.
- [x] Test multi-constraint failure leaves no partial durable consumption.
- [x] Test generation rotation does not reset allowance, and authentication metadata does not split stable principal allowance.
- [x] Test strict stale accounting cannot consume before denial.
- [x] Test bounded local allocation and aggregate-exposure labeling.
- [x] Test disabled/inactive/inapplicable/unsupported evidence.
- [x] Test runtime-generated reservation IDs are not caller-controlled.
- [x] Test reservation void, commit, expiry, unavailable-store fail-closed, and authority expiry at network start.
- [x] Test baseline unit cost, weighted composite cost, and indeterminate weighted applicability.
- [x] Test lease atomicity, exactly-once release, cancellation, runner composition, and stale-authority derivation.
- [x] Test post-expiry void finalization preserves `expired_unreconciled` evidence.
- [x] Test mock-transport SAP network-start retry accounting and pre-dispatch denial.
- [x] Wire and test truthful non-destination MCP invocation-dispatch admission before write-safety without weakening the existing admission hook.

## 5. Validation and handoff

- [x] Run focused adt-services tests, typecheck, lint, and build.
- [x] Run strict OpenSpec validation for this change.
- [x] Run repository formatting and inspect the final uncommitted diff.
- [x] Leave all work uncommitted for orchestrator review.
