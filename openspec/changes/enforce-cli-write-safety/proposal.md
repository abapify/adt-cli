## Why

The shared write-safety inventory and evaluator are enforced for MCP, but the CLI can still invoke inventoried mutating commands without a central transport boundary. Operators need an explicit CLI write-safety posture that uses the same policy semantics without changing the interactive CLI default.

## What Changes

- Add an opt-in CLI write-safety configuration surface using the shared `write-safety-policy/v1` contract.
- Support the `ADT_WRITE_SAFETY_*` environment namespace and an optional `writeSafety` object in `adt.config.ts`/equivalent CLI config; CLI environment values take precedence over file values.
- Enforce once in the Commander `preAction` lifecycle at the root command, before command handlers can create clients or issue SAP/local mutations.
- Build exact CLI `(surface, operation, action)` invocations from the executing Commander command path, parsed positional arguments, and parsed options. Use a bounded exact extraction table for inventoried built-in and first-party plugin command families; omit context that cannot be known before dispatch so scoped policies fail closed.
- Emit deterministic denials with stable shared `WRITE_SAFETY_*` reason codes, human-readable remediation, and a structured JSON payload for commands invoked with JSON output flags.
- Keep CLI behavior unchanged when no CLI write-safety configuration is present. MCP behavior and the shared evaluator remain unchanged.

## Impact

- Affected specs: `write-safety`
- Affected code: `packages/adt-cli`; operator/security documentation.
- No default behavior change for unconfigured CLI use.
- When configured, the CLI starts from the shared safe posture: reads may pass, ordinary writes require the general opt-in, and activation, transport mutation, destructive deletion, and external side effects require separate gates.
- Dynamic/config-loaded plugin commands are evaluated only when their exact command path is inventoried; arbitrary downstream plugin behavior and generic escape hatches remain explicitly bounded rather than exhaustively controlled.
