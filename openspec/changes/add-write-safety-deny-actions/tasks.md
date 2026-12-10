## Implementation

- [x] Extend the shared write-safety policy contract, grammar validation, matcher, evaluator precedence, and reason code in `packages/adt-services`.
- [x] Add shared policy unit tests for operation-only, exact action, prefix wildcard, spaces in CLI operation identities, read/unknown-read denial, precedence, malformed rules, and no-rule compatibility.
- [x] Wire MCP env parsing and static catalogue validation; use MCP catalogue-aware policy resolution at server/startup boundaries.
- [x] Enforce explicit denies before the MCP transport-control carveout while preserving the carveout otherwise.
- [x] Add MCP adapter/config/audit regression tests for exact action, prefix wildcard, read denial, lifecycle denial, typo fail-fast, and bounded secret-free evidence.
- [x] Wire CLI `ADT_WRITE_SAFETY_DENY_ACTIONS` and `writeSafety.denyActions` merge/precedence with focused tests.
- [x] Update operator/security/deployment/comparison documentation without claiming schema pruning or ARC-1 parity closure.
- [x] Run strict OpenSpec validation, focused tests, package test/typecheck/lint/build, docs validation, formatting, and diff checks.
