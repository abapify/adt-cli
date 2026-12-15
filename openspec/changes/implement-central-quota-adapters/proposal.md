## Why

The merged hosted operator control-plane design and phase 2 runtime consumption layer provide validated policy artifacts, immutable snapshots, and authority narrowing, but phase 3 still needs local accounting adapters that make server ceilings and quota policy enforceable without pretending that a hosted distributed service exists.

This slice implements bounded local quota accounting, a reference/mock store seam for strict and bounded-approximation failure tests, atomic multi-constraint admission, truthful mutation reservation lifecycle evidence, and acquire/release composition for instantaneous concurrency. It is intentionally enrollment-free, offline, and test-local.

## What Changes

- Add transport-agnostic quota admission contracts in `packages/adt-services` that consume phase 2 immutable snapshots and phase 1 validated typed payloads rather than raw bundle or tool input.
- Add canonical digest keying for windowed accounting buckets. Keys bind policy family, dimension, profile, principal or deployment scope, deployment tuple, runtime surface, window shape, and bounded-local instance identity where applicable; they intentionally do not bind bundle or policy generation.
- Add atomic fixed-window store adapters: a bounded in-memory adapter and a mock distributed-store adapter with deterministic failure/staleness injection. The mock is evidence for adapter semantics only, not production distributed-service proof.
- Add atomic multi-constraint admission for all applicable windowed server-ceiling and quota constraints covering one admission event. Denial leaves no partial durable consumption.
- Add dimension-inherent baseline unit cost accounting. Exact inventory is used only to resolve configured weighted overrides; once weighted semantics apply, multiple distinct exact entries in composite evidence are summed conservatively. Unknown operations use the baseline unit when no weighted override is configured and fail closed only when weighted-cost applicability is indeterminate.
- Add trusted-runtime-owned mutation reservation IDs and lifecycle transitions: reserve after mutation-relevant dispatch authority, void on denial/cancellation before dispatch, expire/reconcile abandoned reservations, and commit only when actual SAP network-start evidence is admitted.
- Re-evaluate temporal bundle authority at actual SAP network-start time before consuming network-start allowance or committing a mutation reservation.
- Move strict accounting freshness into the atomic store transaction so stale evidence cannot consume allowance before a denial is noticed.
- Add deterministic bounded bucket cleanup and fixed bucket capacity. Cleanup removes only fully expired buckets with no active reservation, capacity excess fails closed before mutation, and neither mechanism resets active current-window allowance.
- Add applicability evidence for inactive profiles, disabled controls, inapplicable or unwired surfaces, unsupported dimensions, missing cost evidence, and missing current authority instead of reporting unwired controls as green.
- Add FIFO acquire/release concurrency lease composition for SAP/session instantaneous dimensions. Leases are exactly-once release and are not windowed refunds.
- Document multi-instance exposure: local exact accounting is per-instance only; bounded approximation exposes at most approximately `N × localAllocation` across `N` instances until a real distributed deployment exists.

## Capabilities

### Modified Capabilities

- `hosted-operator-control-plane`: implements the central quota accounting adapter subset of the already approved design while preserving write safety, role authority, destination/scoped authorization, local user/IP rate limiting, SAP concurrency, audit, and SAP authorization as independent controls.

## Impact

- **Affected packages**: primarily `packages/adt-services`; MCP/client integration is limited to explicit adapter seams and must not claim production network-start wiring where none exists.
- **Out of scope**: a real hosted control-plane service, distributed quota service, network synchronization, enrollment, central audit collection, control-plane operator API, SAP/BTP/XSUAA validation, production operations, high availability, disaster recovery, or live-service claims.
- **Compatibility**: additive narrowing only. Central quota can deny operations that existing controls allow, but can never bypass or weaken existing controls.
- **Rollback**: remove the additive quota modules, tests, typed exports, MCP adapter wiring, and this change folder. Accounting state is in-memory/test-local in this phase; no migration exists.
