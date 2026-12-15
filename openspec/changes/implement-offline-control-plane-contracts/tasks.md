## 1. Contract specification

- [x] 1.1 Create this OpenSpec implementation change referencing the merged hosted operator control-plane design.
- [x] 1.2 Specify offline bundle validation, canonicalization, externally anchored signature verification, payload validators, and validation reports.

## 2. adt-services implementation

- [x] 2.1 Add versioned control-plane contract types under `packages/adt-services/src/control-plane`.
- [x] 2.2 Implement strict deterministic canonical JSON serialization and SHA-256 digest helpers.
- [x] 2.3 Implement payload validators for server ceilings, identity/role scopes, quota policy, dynamic pruning policy, audit/export configuration, and validation policy.
- [x] 2.4 Implement Ed25519 verification against explicit trust anchors and non-self-referential digest/signature coverage.
- [x] 2.5 Implement offline bundle-chain validation for deployment targeting, immutable generations, monotonic anti-downgrade behavior, expiry/offline windows, safe-baseline overlays, payload generation references, and rollback pins.
- [x] 2.6 Implement deterministic structured validation reports and export the module through `packages/adt-services/src/index.ts`.

## 3. Focused verification

- [x] 3.1 Add canonical fixture/test helpers using runtime-generated test-only Ed25519 keys and no committed private key material.
- [x] 3.2 Add tests for canonical malformed input rejection, payload mutation invalidating digest/signature, untrusted/self-named keys failing closed, unknown major versions failing closed, malformed payload families, offline windows, downgrade/rollback rejection, and deterministic reports.
- [x] 3.3 Run strict OpenSpec validation plus focused adt-services test, typecheck, lint, build, formatting, and diff inspection.

## 4. Explicitly deferred phases

- [x] 4.1 Leave CLI/MCP runtime wiring, enrollment, network synchronization, runtime cache/activation, dynamic pruning execution, quota accounting, audit collection/export, SAP/BTP deployment, production operations, and live validation to later phases.
