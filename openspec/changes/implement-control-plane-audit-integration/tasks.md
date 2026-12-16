## 1. Contract specification

- [x] 1.1 Create this OpenSpec implementation change and resolve the enforced envelope lineage as `centralized-audit-envelope/v1`.
- [x] 1.2 Specify envelopes, payload families, canonical digest/sequence/redelivery semantics, local spool/batch/export/collector behavior, runtime emission, failure truthfulness, and legacy boundaries.

## 2. adt-services implementation

- [x] 2.1 Implement centralized audit envelope contracts, strict validators, canonical digests, producer factory/stream sequencing, and write-safety payload wrapping.
- [x] 2.2 Implement bounded control-plane audit payload families and explicit unwired evidence helpers.
- [x] 2.3 Implement local JSONL envelope spool, deterministic batches, at-least-once export retry helper, export-mode composition, and reference in-memory collector.
- [x] 2.4 Integrate audit capture at existing bundle runtime, validation-report, dynamic-pruning, and quota accounting seams without changing security decisions.
- [x] 2.5 Export the additive API through `packages/adt-services/src/control-plane/index.ts` and package root.

## 3. Focused verification

- [x] 3.1 Add regression tests for canonical digest key ordering, concurrent stream sequencing, retry identity/deduplication, correlation non-uniqueness, malformed/gap/conflict rejection, receipt truthfulness, and disabled/unwired export evidence.
- [x] 3.2 Add runtime integration tests for bundle activation/rejection/rollback rehearsal, quota allow/deny/reservation/commit/void/reconciliation, dynamic pruning evidence, capture-failure neutrality, and payload minimization.
- [x] 3.3 Run strict OpenSpec validation, focused adt-services tests/typecheck/lint/build, affected downstream checks, formatting, and final diff inspection.

## 4. Explicitly deferred phases

- [x] 4.1 Leave centralized network collector/service, production remote exporter endpoints, SAP BTP Audit Log/OTLP/syslog adapters, retention/query/review, WORM/immutable storage, strict central-admission mode, multi-tenant hosted operation, production operations, live SAP/BTP validation, and legacy JSONL import to later phases.
