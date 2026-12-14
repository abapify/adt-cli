# Design hosted operator control-plane parity layer

## Why

Security-page gap 2 remains truthful: the repository has strong local and deployment-owned controls, but it does not have an ARC-style hosted operator control plane. Today the merged baseline consists of the shared write-policy evaluator, MCP fail-closed write enforcement with read-only-safe defaults, exact static deny-action validation and discovery projection, explicit opt-in SDK/service enforcement, a local write-safety audit sink, a centralized-audit target design, TLS/authentication/request admission hardening for Streamable HTTP MCP, per-process edge and optional per-principal fixed-window quotas, per-handler SAP concurrency bounds, and a read-only REST/OpenAPI object surface. Those controls are real, but they are not one centrally governed operator plane.

Operators need a product and trust design before implementation. The design must add server ceilings, identity-aware role scopes, centrally governed per-user quota policy, dynamic tool pruning, centralized audit integration, and validated deployment operation without pretending that hosted governance, SAP BTP validation, principal propagation, a global quota service, or a universal write gateway already exists.

## What Changes

- Define a versioned hosted-control-plane target architecture and trust boundary for enrolling operator deployments, distributing signed policy bundles, and receiving deployment validation/audit evidence.
- Define authority composition as conjunctive and fail-closed: local safe defaults, server ceilings, existing write policy, destination/scoped authorization, control-plane role scopes, quota decisions, and SAP authorizations all remain independent requirements. Control-plane policy can narrow or revoke exposure but can never silently expand local authority or bypass existing write enforcement.
- Define server-ceiling contracts covering instantaneous concurrency, sessions, queueing, request/admission rates, and precedence against implementation hard limits and lower-level policy.
- Define identity-aware role-scope contracts distinguishing authenticated principal, agent/client identity, workload/deployment identity, SAP connection identity, role assignment, revocation/deletion windows, audit correlation, anti-enumeration behavior, and confused-deputy protections.
- Define centrally governed quota contracts covering accounting dimensions, cost and reservation semantics, deterministic ordering, precedence, retry/concurrency interaction, bounded failure behavior, and offline/degraded operation.
- Define dynamic tool pruning as a per-session/per-principal projection of effective policy, building on the existing static MCP deny-action projection while preserving direct-call fail-closed enforcement. Dynamic pruning is discovery reduction, not authorization by obscurity.
- Define centralized audit integration by extending the already designed tamper-evident audit pipeline and envelope lineage rather than inventing a parallel audit model. Control-plane administration, distribution, validation, quota, and enforcement-observability events remain separate evidence types with explicit correlation.
- Define validated deployment operation: signed bundle activation, preflight/postflight validation evidence, health and readiness semantics, rollback to last-known-good policy, failure classification, and operator-visible evidence categories. No SAP/BTP live validation is claimed.
- Define phased implementation slices, acceptance evidence, ownership boundaries, and explicit non-goals.
- Add user-facing security/deployment documentation that clearly labels this control plane as proposed/future and links the current implemented controls separately.

## Explicit non-goals

This is a design and documentation slice. It does not implement a hosted service, multi-tenant control plane, enrollment server, policy-signing infrastructure, distributed quota store, dynamic runtime pruning engine, central audit collector/exporter, SAP BTP deployment, principal propagation, or production operations automation. It does not claim enterprise readiness, compliance, certification, high availability, live SAP/BTP validation, exactly-once delivery, global ordering, instantaneous global revocation, or a universal sandbox for arbitrary SDK/plugin code.

## Impact

- Affected documentation: OpenSpec change artifacts, website security/deployment documentation, and documentation navigation.
- No production runtime implementation is added in this slice.
- Existing merged behavior is a constraint: MCP write safety remains fail-closed and read-only-safe by default; direct calls to hidden tools/actions remain enforcement-denied; local audit failure for required mutation evidence remains fail-closed; the REST surface remains read-only for object writes; authentication is not write authorization; the centralized audit design remains the audit integration baseline.
- Future implementation slices may affect `adt-services`, `adt-mcp`, `adt-server`, deployment tooling, a new control-plane package, and website/deployment docs only after separate implementation changes are proposed and validated.
