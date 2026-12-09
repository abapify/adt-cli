# Add gCTS Branch Mutation Facade Actions

## Why

The opt-in `sap_admin` facade already exposes typed read-only gCTS queries and typed gCTS configuration mutations, but branch create/checkout/switch operations remain available only as fine-grained mutating tools. Agentic administration workflows need typed, statically documented branch mutation actions without opening the coarse generic gCTS surface or weakening the transport-mutation gate.

## What changes

- Add exactly three typed transport-mutation-gated facade actions to `sap_admin`:
  - `gcts_create_branch`
  - `gcts_checkout_branch`
  - `gcts_switch_branch`
- Extract the existing fine-grained branch mutation implementations into shared exact operations in `gcts-operations.ts`; make both fine-grained tools and facade executors thin adapters over those operations. Endpoint behavior is not forked.
- Preserve exact output JSON, endpoint selection/order, success serialization, and exact compatibility error prefixes `gcts_create_branch failed:`, `gcts_checkout_branch failed:`, and `gcts_switch_branch failed:` for inputs valid under the stricter facade contract.
- Preserve checkout/switch current-branch auto-detection compatibility exactly: when `currentBranch` is absent, the operation tries `repository.get(rid)`, uses `result.branch` when present, and falls back to `main`, including when repository reading fails. This slice does not fix or broaden that compatibility behavior.
- Require non-empty `rid` and `name` for create, non-empty `rid` and `branch` for checkout, and non-empty `rid` and `target` for switch. Optional booleans `localOnly`, `symbolic`, and `peeled` are create-only. Optional `currentBranch` is non-empty when present for checkout/switch. This is facade-only validation hardening where fine-grained schemas only require strings or treat empty `currentBranch` as absent.
- Keep explicit static facade dispatch. Coarse `gcts`, branch delete, repository create/clone/delete/pull/push, commit, every other mutating gCTS action, and generic `operation`/`parameters` service dispatch remain unimplemented and fail closed.
- Bind all three actions exactly to the existing write-safety identity `sap.gcts.branch.write` alongside the existing fine-grained MCP and canonical CLI bindings. The identity remains risk class `transport_mutation`; it is not weakened to generic write and no divergent identity is created.
- Classify all three actions as write in scope and destination/write-authority projections. Read-only authority does not admit them. Default read-only write-safety denies before client resolution; ordinary `allowWrites` without `allowTransportMutation` still denies; write plus transport-mutation opt-in admits valid input.
- Treat `rid`, branch names, and `currentBranch` as ancillary-service invocation input only: they are never projected as object/package/transport selectors and never become write-safety policy evidence. Invalid generic facade fields rejected later must not become effective policy evidence first.
- Extend synthetic/mock test and CLI/MCP parity evidence. Canonical CLI commands `gcts branch create`, `gcts branch switch`, and `gcts repo checkout` already exist and are not changed. No live SAP validation is claimed.

## Non-goals

- Do not implement coarse `gcts` facade dispatch.
- Do not implement branch delete, repository create/clone/delete/pull/push, commit, or any other mutating gCTS action.
- Do not implement generic `operation` or `parameters` service dispatch.
- Do not add, remove, or change canonical CLI commands.
- Do not change registration or public behavior of fine-grained gCTS tools.
- Do not bypass write-safety, destination admission, audit recording, or scoped execution.
