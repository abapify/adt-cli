## Why

The central write-safety policy evaluator needs one authoritative, machine-readable inventory of operations that can mutate SAP or local operational state. Today mutation knowledge is fragmented across CLI command implementations, MCP tool registrations, and the MCP scope catalogue, whose `write` class is intentionally too coarse for write-policy decisions.

## What Changes

- Add a versioned write-safety mutation inventory contract in the shared service layer.
- Classifying risk classes are `read`, `write`, `activation`, `transport_mutation`, `destructive_delete`, and `external_side_effects`.
- Record stable operation identities, CLI/MCP/SDK surface bindings where known, mutation kind, object/package/transport relevance, side effects, confidence, and source evidence.
- Derive and guard the inventory against actual Commander/MCP registration and the existing MCP operation-class catalogue; document dynamic-discovery boundaries instead of claiming exhaustive closure.
- Add focused schema, uniqueness, source-evidence, registration-coverage, and known-example tests.
- This slice is evidence inventory only: it does not enforce or change runtime policy behavior.

## Impact

- Affected specs: `write-safety` (new)
- Affected code: `packages/adt-services` (shared contract + tests), `packages/adt-mcp` (registration/catalogue guard tests), `packages/adt-cli` (command-tree guard tests).
- Existing runtime behavior is unchanged. The MCP scope catalogue remains the enforcement mechanism for current destination-mode authorization until a later policy-evaluator phase consumes the new inventory.
- Dynamically configured CLI command plugins and direct low-level ADT/ADK callers remain outside complete static enumeration and must fail closed or be separately inventoried by the later enforcement design.
