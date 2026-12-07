## Implementation

- [x] Add CLI write-safety environment/config parsing with strict validation and CLI-specific `ADT_WRITE_SAFETY_*` names.
- [x] Add exact Commander invocation adapter and central pre-action enforcement hook.
- [x] Add deterministic human/JSON denial reporting without echoing invocation values.
- [x] Add focused unit/integration tests for unchanged default behavior, reads, ordinary writes, explicit opt-in, scope fail-closed behavior, unknown operations, auth local-state classification, input-dependent activation/dry-run behavior, mixed actions, invalid config, help non-interference, and denial secrecy.
- [x] Update CLI/security operator documentation with implemented behavior and explicit dynamic-plugin/escape-hatch boundaries, correcting stale MCP/evaluator gap statements.
- [x] Run strict OpenSpec validation plus package test/typecheck/lint/build, formatting, and diff checks.
