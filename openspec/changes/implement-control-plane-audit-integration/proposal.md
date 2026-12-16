## Why

The hosted control-plane design phase 4 requires audit integration that extends,
rather than redefines, the centralized tamper-evident audit lineage. Earlier
phases implemented offline contracts, runtime bundle consumption, dynamic
pruning, and quota adapters, but control-plane operations still lack versioned
producer envelopes, deterministic export batches, redelivery deduplication, and
reference collector evidence.

This slice implements local/runtime audit contracts and reference evidence only.
It does not implement a hosted collector, network export endpoint, production
retention, SIEM integration, SAP BTP Audit Log Service, or compliance control.

## What Changes

- Resolve the envelope lineage ambiguity by enforcing
  `centralized-audit-envelope/v1` as the implemented producer envelope contract.
  The earlier `write-safety-audit-envelope/v1` wording in the centralized-audit
  design is treated as superseded design text, not a second implementation
  contract.
- Add canonical, versioned audit envelopes that wrap existing
  `write-safety-audit/v1` payload events without rewriting them and carry
  separately versioned control-plane payload-family events.
- Add structured producer identity, per-stream monotonic sequence, event IDs,
  payload/event digest chaining, correlation metadata, bounded capture-failure
  metadata, and deterministic redelivery identity.
- Add bounded payload contracts for bundle lifecycle, role assignment, quota
  accounting, dynamic pruning, deployment validation, and operator
  administration. Families without real runtime operations remain contract-only
  or explicit unwired evidence.
- Add a bounded local JSONL envelope spool, deterministic batch construction,
  at-least-once export retry helper, explicit disabled/unwired export-mode
  composition, and a reference in-memory collector with receipts, deduplication,
  sequence/digest validation, and loud quarantine/rejection evidence.
- Emit real runtime audit evidence at existing `adt-services` seams for bundle
  activation/rejection/rollback rehearsal, validation reports, dynamic-pruning
  projection generation, and quota admission/reservation/commit/void/
  reconciliation outcomes. Capture failure remains best-effort evidence and never
  changes an allow/deny decision.
- Keep MCP wiring optional and thin: expose pass-through composition only where
  existing discovery/quota seams already exist. No fake central end-to-end audit
  coverage is claimed.

## Capabilities

### Modified Capabilities

- `hosted-operator-control-plane`: implements the phase 4 local/runtime audit
  integration subset of the merged design while preserving all existing
  write-safety, quota, pruning, and authorization behavior.

## Impact

- **Affected package**: primarily `packages/adt-services`; optional additive
  types/pass-throughs in `packages/adt-mcp` only if required by existing seams.
- **Out of scope**: centralized network collector, multi-tenant service, SAP
  BTP Audit Log or OTLP/syslog adapters, WORM/immutable storage, retention
  engine, audit query/review UI, strict central-admission mode, production
  operations, live SAP/BTP validation, and compliance claims.
- **Compatibility**: additive narrowing/observability only. Local write-safety
  JSONL events and fail-closed mutation admission semantics are unchanged.
- **Legacy import**: pre-envelope local write-safety JSONL import is deferred;
  no legacy event is represented as producer-chain verified in this slice.
