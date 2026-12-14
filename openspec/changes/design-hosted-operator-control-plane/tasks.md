# Tasks

- [x] Review the merged write-policy evaluator, MCP hardening, static deny-action pruning, quota/concurrency controls, local audit sink, centralized audit design, read-only REST/OpenAPI contract, deployment documentation, compatibility evidence, and security-page gap 2
- [x] Define the hosted control-plane trust architecture, contract families, conjunctive authority model, enforcement ownership boundaries, and compromise-containment posture
- [x] Define server ceilings, identity-aware role scopes, principal/agent/workload/SAP identity separation, revocation/deletion windows, confused-deputy protections, anti-enumeration behavior, and safe baseline semantics
- [x] Define centrally governed quota dimensions, cost/reservation semantics, ordering, precedence, retry/concurrency interaction, bounded failure modes, and offline cache behavior
- [x] Define dynamic tool pruning as non-authoritative policy-driven discovery reduction that preserves fail-closed direct-call write enforcement
- [x] Define centralized audit integration using the merged tamper-evident audit pipeline lineage rather than a conflicting audit model
- [x] Define validated deployment operation, operator-visible evidence classes, activation gates, rollback, outage recovery, non-claims, implementation phases, and non-goals
- [x] Add discoverable user-facing security/deployment documentation labeling the control plane as proposed/future
- [x] Run strict OpenSpec validation, docs structure/build validation, formatting, and diff inspection

## Deferred implementation slices

The following implementation slices are intentionally **not** part of this design change and are recorded here as design/tasks text only, not as bead mutations:

1. Offline contract schemas, canonical serializers, signed-bundle verification, deterministic policy resolver, validation-report model, golden vectors, and downgrade/compromise tests.
2. Runtime signed-bundle consumption, enrollment-free local loading or reference enrollment, immutable authorization snapshots, safe-baseline transitions, rollback rehearsal, and dynamic per-session tool projection.
3. Governed quota accounting adapters, reservation reconciliation, strict and bounded-approximate failure modes, retry/cancellation tests, and multi-instance exposure evidence.
4. Control-plane audit payload integration after the centralized audit pipeline's offline verifier/exporter phases exist.
5. Deployment preflight/canary/postflight/rollback operator tooling and evidence reports using local, mock, emulator, integration, or rehearsal evidence as applicable.
6. Reference hosted control-plane service, enrollment/key-rotation operations, administrative UX/API, backup/recovery design, and multi-instance deployment proof.
7. SAP BTP/XSUAA/Destination Service/Cloud Connector/principal-propagation validation, only after appropriate official documentation, credentials, security review, and a live validation environment exist.
