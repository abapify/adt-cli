## Design

`executeCheckinOperation` is the single MCP adapter operation. It resolves the client, initializes ADK with `FileLockStore`, invokes shared `CheckinService`, and returns the established MCP projection (`sourceDir`, `format`, `discovered`, `actions`, `totals`, `aborted`, `summary`, `groups`). The fine-grained `checkin` tool and both facade actions are thin adapters over that helper.

Facade validation uses strict action-specific schemas. Connection fields and the exact checkin options are accepted; `dryRun` is not accepted because the facade action carries the phase. Static dispatch maps `checkin_dry_run` to helper input with `dryRun=true` and `checkin_apply` to helper input with `dryRun=false`.

Write-safety invocation construction synthesizes the same boolean `dryRun` values before policy evaluation. This preserves the existing input-dependent semantics of `sap.repository.checkin`: dry-run suppresses mutation and can be admitted under the default read-only posture, while apply is write/activation-gated. `activate=false` replaces activation risk with write risk exactly as for fine-grained checkin.

The operation-class catalogue deliberately keeps both actions write-class. This is not a contradiction: write-safety can reason about input-suppressed mutation, while destination admission has no exact scoped envelope that truthfully represents repository mutation and therefore remains conservative.

Evidence is limited to unit, mock, and fixture execution. Empty-directory apply parity is a truthful no-object execution; rich object lock/save/activation parity remains limited by current mock coverage.
