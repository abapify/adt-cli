## 1. Contract specification

- [x] 1.1 Create this OpenSpec implementation change and explicitly resolve the evidence boundary as local/reference/mock evidence only.
- [x] 1.2 Specify the versioned service and backup contracts, operator authorization, tenant isolation primitives, recovery reconciliation, persistence, support surfaces, optional HTTP exposure, audit integration, and non-claims.
- [x] 1.3 Run strict OpenSpec validation.

## 2. adt-services implementation

- [x] 2.1 Add `hosted-control-plane/v1` types: bounded configuration, operator identity/roles, typed service errors with stable reason codes, enrollment/observation/recovery evidence, backup manifest, support/status receipts, and explicit non-claims.
- [x] 2.2 Implement the reference digest-based constant-time operator authorizer helper that never stores or echoes raw credentials.
- [x] 2.3 Implement the atomic bounded JSON-file reference store with canonical serialization/digests, temp-write/rename, corruption rejection, and single-process serialization.
- [x] 2.4 Implement the tenant-scoped service core: fail-closed operator authorization, bundle publication/inspection/activation assignment composed through existing bundle validation, operator-administered enrollment/heartbeat with lease expiry, recovery reconciliation evidence, backup creation/restore rehearsal with trust revalidation, bounded support/status surfaces, and best-effort audit capture hooks.
- [x] 2.5 Export the additive API through `packages/adt-services/src/control-plane/index.ts`.

## 3. Optional adt-server operator API

- [x] 3.1 Add thin authenticated control-plane HTTP wiring that is unavailable unless explicitly configured, uses typed operator authorization rather than boolean bearer-only authority, bounds bodies/concurrency/input, and emits stable errors without secret or resource-existence oracles.
- [x] 3.2 Document only implemented control-plane routes in OpenAPI and add HTTP regression tests.

## 4. Focused verification

- [x] 4.1 Add regression tests for unauthenticated/unauthorized/self-asserted operator failure, cross-tenant denial, hostile bounded input, invalid/expired/superseded bundle rejection, enrollment lease expiry/replay evidence, unknown-higher-generation/digest-conflict non-authority, corrupted/incompatible backup rejection, backup/restore roundtrip trust revalidation, audit capture failure neutrality, and unavailable/unauthorized HTTP behavior.
- [x] 4.2 Run strict OpenSpec validation, focused and downstream tests/typecheck/lint/build, docs/website validation, formatting, scanner checks, and CodeScene.

## 5. Documentation and explicit boundaries

- [x] 5.1 Document the reference service, operator API configuration model, backup/restore rehearsal boundary, recovery evidence classes, and fixed non-claims in website/reference documentation.
- [x] 5.2 Leave multi-tenant SaaS hardening validation, cross-process persistence locking, signing-key custody/HSM/KMS, production backup/restore execution, HA/DR, compliance/certification evidence, operator UI, and SAP/BTP/XSUAA validation to later phases.
