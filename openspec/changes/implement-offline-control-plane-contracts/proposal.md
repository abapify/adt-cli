## Why

PR #571 merged the hosted operator control-plane target design. The next
implementation phase needs an offline, transport-agnostic contract layer so
signed bundle structure, canonicalization, externally anchored signature
verification, downgrade protection, and operator-readable validation evidence
can be tested without SAP, BTP, cloud, enrollment, or hosted-service
credentials.

This slice intentionally implements only phase 1 of the merged design. It does
not wire the contracts into CLI/MCP runtime admission and does not implement a
control-plane service.

## What Changes

- Add versioned offline contract types and validators under
  `packages/adt-services/src/control-plane` for `control-plane-bundle/v1` and
  its first payload families: server ceilings, identity/role scopes, quota
  policy, dynamic pruning policy, audit/export configuration, and validation
  policy.
- Add deterministic canonical JSON serialization and SHA-256 digest support
  that rejects non-JSON-compatible or malformed input loudly.
- Verify Ed25519 signatures only against externally supplied trust anchors. A
  self-carried or self-named key is never a trust anchor; key-rotation
  continuity is represented as validation input/report evidence but enrollment
  and key custody runtime remain later work.
- Validate immutable generation semantics, deployment targeting, activation
  and expiry/offline windows, payload generation references, narrowing-only
  safe-baseline overlays, rollback payload pins, canonical digests, and
  monotonic anti-downgrade bundle-chain behavior.
- Add structured deterministic validation reports with stable error codes,
  explicit pass/fail/unenforced evidence classes, artifact generations and
  digests, and truthful non-claims.
- Add canonical test fixture builders that generate test-only Ed25519 keys at
  test runtime; no private key material is committed.

## Capabilities

### Modified Capabilities

- `hosted-operator-control-plane`: implements the offline contract and
  validation subset of the already approved design without changing runtime
  enforcement behavior.

## Impact

- **Affected package**: `packages/adt-services` only. The module is exported
  through the existing services public API for later runtime slices.
- **Out of scope**: CLI/MCP runtime wiring, enrollment server, network
  synchronization, runtime bundle cache/activation, dynamic `tools/list`
  pruning runtime, quota accounting runtime, audit collector/exporter, SAP/BTP
  deployment, production operations, key custody, and live validation.
- **Compatibility**: additive exports only. No existing write-safety, MCP,
  CLI, REST, or audit runtime behavior changes.
- **Rollback**: remove the additive module/export and this change folder; no
  runtime migration exists because nothing consumes the contracts yet.
