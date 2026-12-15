## 1. Contract specification

- [x] 1.1 Create this OpenSpec implementation change referencing the merged hosted operator control-plane design and phase 1 offline-contract implementation.
- [x] 1.2 Specify runtime activation, injectable time, immutable snapshots, conjunctive authority, safe baseline, deterministic pruning, rollback rehearsal, and truthful evidence boundaries.

## 2. adt-services runtime implementation

- [x] 2.1 Implement in-memory bundle activation/cache state using phase 1 validators, externally supplied trust anchors/deployment context, monotonic generation replacement, atomic failure behavior, and injectable-clock expiry/offline-window evaluation.
- [x] 2.2 Implement immutable trusted-evidence-bound authorization snapshots and exact role-scope/safe-baseline authority evaluation without reimplementing write safety.
- [x] 2.3 Implement deterministic dynamic discovery projection primitives, canonical tuple/digest effective-role cache fingerprints, order-preserving narrowing semantics, and non-mutating rollback rehearsal.
- [x] 2.4 Export runtime APIs through the existing adt-services public API.

## 3. Thin MCP adapter integration

- [x] 3.1 Reuse/export exact MCP invocation derivation needed for control-plane evaluation without weakening the existing write-safety wrapper.
- [x] 3.2 Add optional transport-owned trusted principal evidence/runtime hooks and post-write-safety direct invocation denial wiring.
- [x] 3.3 Add dynamic tools/list reduction after existing destination/access and static write-safety projections for both destination and non-destination composition where safe.

## 4. Focused verification

- [x] 4.1 Add adt-services regression tests for expiry/offline exhaustion, invalid replacement preservation, rollback rehearsal, immutable snapshot credential mismatch, safe baseline narrowing/unknown operations, exact positive-role context failure, deterministic projection ordering, distinct-principal fingerprints, and no quota inputs.
- [x] 4.2 Add adt-mcp regression tests for hidden direct-call denial and inability of dynamic pruning to broaden the static surface.
- [x] 4.3 Run strict OpenSpec validation plus focused adt-services/adt-mcp tests, typecheck, lint, build, formatting, and final diff inspection.

## 5. Explicitly deferred phases

- [x] 5.1 Leave enrollment serving, network synchronization, distributed/global quota accounting, central audit collection/export, control-plane operator UI/API, signing-key custody, SAP/BTP/XSUAA validation, production operations, HA/DR, and live-service evidence to later phases.
