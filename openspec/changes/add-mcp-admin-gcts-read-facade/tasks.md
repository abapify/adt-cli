# Tasks

## 1. Shared gCTS operations

- [x] 1.1 Extract exact read-only gCTS repository, branch, log, and config behavior into a shared MCP operation module.
- [x] 1.2 Convert fine-grained gCTS read handlers into thin adapters while preserving registration, client resolution, endpoint/client selection, output JSON, externally visible validation/error ordering, and exact error prefixes.

## 2. Facade implementation and validation

- [x] 2.1 Extend the implemented `sap_admin` enum in the exact required order.
- [x] 2.2 Add explicit static dispatch for exactly the six typed read-only gCTS actions.
- [x] 2.3 Add action-specific schemas and allowlist validation that reject missing/empty required fields, cross-action fields, raw URI fields, mutation fields, unknown fields, and irrelevant fields before client resolution.
- [x] 2.4 Update public action and field descriptions to document typed gCTS contracts and facade-only non-empty validation hardening.

## 3. Safety and scope integration

- [x] 3.1 Bind the four non-config facade reads exactly to the existing admin facade read inventory identity with shared-operation evidence.
- [x] 3.2 Bind `gcts_config_get` and `gcts_config_list` exactly to the existing `control.read.gcts_config` inventory identity alongside fine-grained `get`/`list` without weakening mixed-action set/unset treatment.
- [x] 3.3 Classify all six actions as read and verify read-only destination authority admission.
- [x] 3.4 Verify coarse, unknown, mutating, and config mutation facade names fail closed as write/unknown.

## 4. Evidence and parity

- [x] 4.1 Add mock fine-vs-facade exact output equality and endpoint/client behavior evidence for all six actions.
- [x] 4.2 Add validation-order evidence before client resolution for malformed, missing, cross-action, mutation, raw URI, and unknown inputs.
- [x] 4.3 Add exact error-prefix boundary evidence where practical.
- [x] 4.4 Extend existing CLI↔MCP gCTS parity coverage so facade output equals fine-grained output and CLI↔facade parity is transitive mock evidence.

## 5. Projection, docs, and verification

- [x] 5.1 Update benchmark projection and boundary prose truthfully, then regenerate/check benchmark artifacts.
- [x] 5.2 Regenerate/check generated MCP reference documentation and build website docs.
- [x] 5.3 Run strict OpenSpec validation, focused tests, package test/typecheck/lint/build gates, formatting checks, and `git diff --check`.
