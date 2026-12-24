## Why

The merged hosted operator control-plane design phase 5 requires validated
deployment operation evidence: preflight, bounded canary/rehearsal, an
activation gate, postflight receipts, rollback evidence, failure injection, and
operator-visible machine-checkable reports. Phases 1-4 already implemented
offline contracts, process-local bundle runtime consumption, quota adapters,
and local audit envelope integration, but no operator workflow composes those
capabilities truthfully.

This slice implements only local process/runtime evidence and explicit mock or
deployment-rehearsal evidence. It does not implement a hosted control-plane
service, network collector, enrollment/distribution service, operator UI,
production rollback service, SAP BTP validation, XSUAA/principal propagation,
or live SAP validation.

## What Changes

- Add a versioned `control-plane-deployment-validation-workflow/v1` report
  contract in `packages/adt-services` with strict validation, deterministic
  canonical serialization/digests, artifact digest/generation/schema-version
  correlation, per-stage status and failure classifications, evidence classes,
  expiry/non-repeatability caveats, environment fingerprint evidence when
  configured, and fixed explicit non-claims.
- Add non-mutating candidate validation and isolated rehearsal-clone seams to
  the existing `ControlPlaneBundleRuntime` rather than duplicating validation
  logic.
- Add deployment activation workflow tooling that runs preflight, isolated
  canary rehearsal, a fail-closed activation gate, atomic production activation
  through the existing `activateBundle` behavior, and postflight receipts.
- Add rollback workflow tooling that requires non-mutating rollback rehearsal
  before any activation and still activates only a newly issued higher-generation
  rollback bundle validated by existing external pinned last-known-good
  evidence. Superseded generations are never reactivated directly and expired
  last-known-good privilege is never resurrected.
- Add typed bounded rehearsal hooks for canary, postflight, and rollback
  rehearsal failure injection. Hook failures become classified evidence; hook
  error text is not copied into reports. Canary/rollback-rehearsal hook failure
  blocks activation. Postflight failure after atomic activation is reported
  with the real mutated-state boundary and no fabricated undo.
- Emit existing deployment-validation audit actions (`preflight`, `canary`,
  `postflight`, and `rollback_rehearsal`) when the runtime has an audit capture
  hook. Capture failure remains explicit best-effort evidence and never changes
  activation or rollback authority decisions.
- Update security control-plane documentation only to describe the implemented
  local/rehearsal workflow boundary. MCP remains untouched because no truthful
  production operator UI/API surface exists in this slice.

## Capabilities

### Modified Capabilities

- `hosted-operator-control-plane`: implements the phase 5 local/rehearsal
  deployment-validation workflow subset while preserving existing fail-closed
  runtime validation, atomic activation, monotonic anti-downgrade behavior,
  safe-baseline semantics, and audit truthfulness.

## Impact

- **Affected package**: `packages/adt-services` plus focused website security
  documentation.
- **MCP**: intentionally unchanged; operator UI/API exposure belongs to the
  later hosted-service/operator-surface phase (`.6` or later).
- **Out of scope**: hosted control-plane collector/service, enrollment,
  distribution, multi-tenant operation, network synchronization, SAP BTP or
  XSUAA validation, live SAP health proof, production operations, HA/DR, key
  custody, immutable/WORM storage, SIEM compliance, and any web/operator UI.
- **Compatibility**: additive API only. Existing runtime activation and audit
  behavior remain the authority mechanism; the workflow composes them and does
  not replace them.
