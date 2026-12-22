## Why

Phase 6 of the merged hosted operator control-plane design requires a reference
hosted control-plane service: tenant-scoped service state, injected operator
authorization, signed bundle publication/inspection/activation assignment,
operator-administered runtime enrollment with heartbeat leases, multi-instance
recovery reconciliation, durable local reference persistence, backup creation
and restore validation/rehearsal, bounded support surfaces, abuse-resistant
core semantics, and best-effort audit capture at operator administration and
bundle lifecycle seams.

This slice implements a **local/reference service** plus a narrow optional
authenticated HTTP exposure in `packages/adt-server`. It does not implement or
claim validated multi-tenant SaaS isolation, production HA/DR, compliance or
certification, SAP/BTP/XSUAA integration, live SAP validation, signing-key
custody (HSM/KMS), or an operator UI.

## What Changes

- Add versioned `hosted-control-plane/v1` service and
  `hosted-control-plane-backup/v1` manifest contracts in
  `packages/adt-services/src/control-plane/` with strict validation,
  deterministic canonical serialization/digests, bounded inputs, stable typed
  reason codes, and fixed explicit non-claims.
- Add tenant-scoped service configuration in which tenant trust anchors are
  part of operator deployment configuration and are never accepted from bundle
  content or caller input. Cross-tenant signed-bundle replay fails closed when
  anchors differ; identical-anchor operator misconfiguration is documented as
  unvalidated multi-tenant isolation rather than claimed as proof.
- Add an injected operator authorizer contract returning typed operator
  identity (operator id digest, tenant bindings, separated roles). Every
  service operation fails closed when the authorizer, identity, tenant
  binding, or required role is missing. Operator id, roles, or tenant
  membership supplied in ordinary operation input are never trusted.
- Add bundle publication/inspection/activation-assignment composition through
  existing strict bundle validation. The service stores immutable validated
  artifacts and deterministic report/receipt digests. The service never signs
  bundles and never embeds signing keys.
- Add operator-administered runtime enrollment with bounded instance identity
  evidence and expiring heartbeat leases. Heartbeats cannot self-escalate
  privileges, cannot renew expired leases, and return current
  assignment/recovery posture without exposing secrets.
- Add multi-instance recovery reconciliation that compares enrolled instance
  observations with known monotonic generations/digests. Unknown higher
  generations, digest conflicts, expired leases, and generation gaps produce
  explicit evidence and never become authority by last-write-wins.
- Add durable local reference persistence: a small atomic JSON-file store with
  bounded input size, canonical serialization/digests, atomic
  temp-write/rename, corruption rejection, and single-process write
  serialization. Cross-process concurrent write safety is an explicit
  unvalidated non-claim.
- Add backup creation and restore validation/rehearsal: deterministic
  manifest/digest, schema version, tenant binding, artifact digests and
  generations, corruption/incompatibility/expired-authority rejection, and no
  resurrection of expired or superseded authority. Restore rehearsal
  revalidates trust using configured tenant anchors rather than trusting
  backup contents.
- Add bounded support/status surfaces returning counts, digests, expiry
  metadata, and evidence classes only — never credentials, signing material,
  or secrets — with explicit evidence boundary/non-claims.
- Add best-effort audit capture hooks using existing audit contracts. Audit
  capture failure is explicit evidence and never changes allow/deny or
  mutation outcomes.
- Expose a narrow optional authenticated operator API in `packages/adt-server`
  only when explicit control-plane configuration is supplied. HTTP wiring is
  thin, bounded, fail-closed, and documented in OpenAPI. Unauthenticated or
  unauthorized requests receive stable bounded errors without resource-existence
  oracles. No hardcoded credentials are added.
- Update website/reference documentation with truthful reference-service
  evidence boundaries and non-claims.

## Capabilities

### New Capabilities

- `hosted-control-plane-service`: reference tenant-scoped control-plane service,
  optional operator HTTP API, recovery/persistence/backup support surfaces, and
  explicit evidence boundaries.

### Modified Capabilities

None. This slice is additive and does not change existing offline contract,
runtime consumption, quota, audit, or deployment-validation behavior.

## Impact

- Affected code: new hosted-control-plane implementation/tests under
  `packages/adt-services/src/control-plane/`, thin optional routes/OpenAPI/tests
  under `packages/adt-server/`, and documentation under `website/`.
- Explicitly out of scope: live SAP/BTP/XSUAA validation, production
  multi-tenant SaaS hardening, HA/DR, compliance/certification evidence,
  signing-key custody/HSM/KMS, operator UI, production backup/restore execution,
  and distributed exact quota/control-plane authority.
