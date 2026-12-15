## Why

PR #571 merged the hosted operator control-plane target design and PR #572
merged phase 1 offline contracts and validators. Phase 2 now needs a local,
transport-agnostic runtime consumer for those validated artifacts so bundle
activation, expiry/offline-window behavior, immutable authorization snapshots,
safe-baseline narrowing, deterministic dynamic discovery reduction, direct-call
enforcement regression, and rollback rehearsal can be tested without SAP, BTP,
enrollment, or hosted-service credentials.

This slice intentionally remains enrollment-free and offline. It does not
implement a control-plane service, distributed quota accounting, central audit
collection, network synchronization, SAP/BTP validation, or production
operations.

## What Changes

- Add an in-memory runtime bundle consumer in `packages/adt-services` that
  activates only artifacts passing the phase 1 strict validators, keyed by
  externally supplied deployment context and trust anchors.
- Make activation replacement atomic and monotonic: malformed, expired,
  wrongly targeted, conflicting, downgraded, or otherwise invalid candidates
  never displace the current valid bundle; when no valid authority exists the
  documented safe baseline applies.
- Add injectable-clock expiry and offline-window evaluation for bundles and
  role assignments. Missing or stale synchronization evidence is fail-closed
  for role-dependent privilege in this runtime slice.
- Add immutable invocation/session authorization snapshots binding trusted
  principal evidence, canonical principal identity, role assignment
  generations, bundle generation, and policy generations. Tool arguments are
  never accepted as principal evidence; local CLI/stdio execution without
  trusted evidence receives no role-dependent privilege.
- Add conjunctive runtime authority evaluation that consumes the existing
  write-safety/local enforcement outcome rather than replacing it. Exact
  inventory semantics are preserved and unknown operations remain governed by
  write-safety unknown-operation behavior.
- Add deterministic safe-baseline and role-scope narrowing logic. Safe
  baseline is independent of bundle validity and bundle overlays may only
  narrow the built-in exact-inventory floor.
- Add dynamic discovery projection primitives with canonical tuple/digest
  cache fingerprints, order-preserving narrowing-only output, and no transient
  quota input.
- Wire thin optional MCP adapter seams so dynamic `tools/list` pruning runs
  after existing static projection and direct calls still pass through the
  existing write-safety/scope enforcement path before control-plane denial.
- Add mock-bundle rollback rehearsal APIs and tests proving superseded
  generations are not directly reactivated and expired last-known-good
  privilege is not resurrected.

## Capabilities

### Modified Capabilities

- `hosted-operator-control-plane`: implements the runtime bundle consumption
  and dynamic pruning subset of the already approved design while preserving
  the existing write-safety and static discovery-enforcement baseline.

## Impact

- **Affected packages**: `packages/adt-services` for transport-agnostic
  runtime logic and `packages/adt-mcp` for thin optional adapter wiring.
- **Out of scope**: enrollment serving, network synchronization, distributed
  or global quota accounting, central audit collection/export, control-plane
  operator UI/API, signing-key custody, SAP/BTP/XSUAA validation, production
  operations, high availability, disaster recovery, and live-service claims.
- **Compatibility**: additive optional integration. Existing write-safety
  policy evaluation, exact inventory behavior, scope/destination enforcement,
  static deny-action projection, and direct-call enforcement are preserved.
- **Rollback**: remove the additive runtime module, MCP adapter options, and
  this change folder. No persistent migration exists because activation state
  is in-memory/test-local.
