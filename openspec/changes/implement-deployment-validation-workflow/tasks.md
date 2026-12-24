## 1. Contract specification

- [x] 1.1 Create this OpenSpec implementation change and explicitly resolve the evidence boundary as local/static/mock/deployment-rehearsal evidence only.
- [x] 1.2 Specify the versioned workflow report contract, stage semantics, failure classifications, activation-gate behavior, postflight receipts, rollback constraints, hook boundaries, audit integration, and non-claims.

## 2. adt-services implementation

- [x] 2.1 Add runtime seams for non-mutating candidate validation, isolated rehearsal clones, activation artifact metadata, and typed audit capture reuse.
- [x] 2.2 Implement the strict `control-plane-deployment-validation-workflow/v1` report contract, validators, canonical serialization, and digest helpers.
- [x] 2.3 Implement deployment preflight/canary/activation-gate/activation/postflight workflow composition around `ControlPlaneBundleRuntime`.
- [x] 2.4 Implement rollback rehearsal-first workflow composition with external-pin, monotonic-generation, expiry, and no-SAP-undo truthfulness.
- [x] 2.5 Implement bounded typed failure-injection hooks and deployment-validation audit emission using existing audit actions.
- [x] 2.6 Export the additive API through `packages/adt-services/src/control-plane/index.ts` and package root.

## 3. Focused verification

- [x] 3.1 Add regression tests for valid activation, invalid/expired candidates, injected canary failure, audit capture failure neutrality, rollback rehearsal non-mutation, superseded rollback rejection, expired rollback target rejection, postflight evidence truthfulness, deterministic digest ordering, and payload minimization.
- [x] 3.2 Run strict OpenSpec validation, focused adt-services tests/typecheck/lint/build, downstream typecheck/build as needed, formatting, and final diff inspection.
- [x] 3.3 Update website security/control-plane documentation for the implemented local/rehearsal boundary without claiming hosted or SAP/BTP validation.

## 4. Explicitly deferred phases

- [x] 4.1 Leave hosted operator UI/API exposure, enrollment/distribution service, network collector, production remote rollback operations, SAP/BTP/XSUAA validation, multi-tenant service hardening, production operations, HA/DR, immutable/WORM audit deployment, SIEM/compliance evidence, and live SAP validation to `.6`, `.7`, or later hosted-service phases.
