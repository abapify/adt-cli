# Add gCTS Config Mutation Facade Actions

## Why

The opt-in `sap_admin` facade already exposes typed read-only gCTS repository configuration queries, but repository configuration set/unset operations are only reachable through the mixed-action fine-grained compatibility tool. Agentic administration workflows need typed, statically documented mutation actions without opening the coarse generic gCTS surface.

## What changes

- Add exactly two typed write-gated facade actions to `sap_admin`:
  - `gcts_config_set`
  - `gcts_config_unset`
- Reuse the existing exact shared `executeGctsConfig` mixed-action operation for `action=set` and `action=unset`; no endpoint selection, validation-order, success serialization, or compatibility error-prefix logic is duplicated or extracted into a divergent implementation.
- Require non-empty `rid` and `key` for both actions and non-empty `value` for `gcts_config_set`; `gcts_config_unset` rejects `value` before client resolution or SAP I/O. This is facade-only validation hardening where the fine-grained compatibility schema accepts strings and validates missing values later.
- Keep explicit static facade dispatch. Coarse `gcts`, every other mutating gCTS action, coarse certificates/FLP dispatch, and generic `operation` dispatch remain unimplemented and fail closed.
- Bind both actions exactly to the existing write-safety identity `sap.gcts.config.write` alongside the fine-grained MCP and canonical CLI bindings; classify both as write for scope and destination/write-authority projections.
- Treat `rid`, `key`, and especially potentially secret config `value` as ancillary-service invocation input only: they are never projected as object/package/transport selectors and never copied into write-safety input or audit evidence.
- Extend synthetic/mock test and CLI/MCP parity evidence. No live SAP validation is claimed.

## Non-goals

- Do not implement coarse `gcts` facade dispatch.
- Do not implement any other mutating gCTS action.
- Do not implement generic `operation` or `parameters` service dispatch.
- Do not add, remove, or change canonical CLI commands.
- Do not change registration or public behavior of fine-grained gCTS tools.
