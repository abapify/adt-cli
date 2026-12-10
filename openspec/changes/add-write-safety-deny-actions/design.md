# Design: write-safety deny actions

## Shared matcher and precedence

`denyActions` is part of the shared policy in `@abapify/adt-services`. Rules are deterministic, case-sensitive strings:

- `<operation>` denies that exact surface operation regardless of whether an action is present;
- `<operation>.<action>` denies exactly that canonical action;
- `<operation>.<prefix>*` denies actions in that operation whose canonical action starts with `<prefix>`;
- operation segments may contain spaces because CLI identities are command paths such as `source put`; only surrounding whitespace is trimmed;
- operation segments never contain wildcards;
- one unescaped dot separates operation and action. A literal dot inside either segment is written as `\.` (for example dotted SDK operation `CheckinService.checkin` is targeted as `CheckinService\.checkin`); a backslash is valid only as part of that literal-dot escape;
- neither operation nor action segment may be empty, and `*` is legal only as the final character of the action segment. At most one wildcard may appear. `<operation>.*` is legal and matches every invocation with a defined canonical action; action-qualified rules never match invocations whose canonical action is undefined.

The matcher uses the exact invocation operation and optional canonical action already carried by `WriteSafetyOperationInvocation`. Rules do not include a surface qualifier: MCP and CLI operator configuration is already surface-specific, and if an embedding reuses one policy across surfaces the same exact operation/action rule applies in each surface. Facade and fine-grained MCP operation identities remain distinct even when they delegate to the same underlying behavior; `sap_write.delete_object` therefore does not deny fine-grained `delete_object` unless that exact operation is also configured. Matching does not use inventory presence, regular expressions, or case normalization. The first configured matching rule produces `WRITE_SAFETY_ACTION_DENIED`; overlapping rules therefore remain deterministic in configured order, and duplicate equivalent entries are harmless.

The evaluator checks this explicit denial before inventory allow/deny evaluation, read behavior, unknown-read-shaped behavior, read-only/write gates, risk gates, and object/package/transport scopes. This makes explicit denies win over every allow while leaving all existing behavior unchanged when the list is empty. When an exact inventory binding exists, denial facts still use the shared input-effect derivation so `activate`-derived risk classes and `dryRun` suppression evidence remain truthful even though suppression never bypasses the explicit deny.

## Startup validation

Shared policy resolution validates grammar and throws `WriteSafetyPolicyError` for malformed entries. MCP and CLI configuration adapters preserve their existing error wrapping behavior.

MCP adds catalogue validation through a small adapter seam: every rule operation must exist in `MCP_TOOL_SCOPE_CATALOGUE`. Action-qualified rules are valid only for tools with declared dynamic `actionClasses`; exact actions must exist and action prefixes must match at least one declared action. Static tools can still have local input fields named `action` (for example transport-local fields), but those are not canonical catalogue actions and action-qualified deny rules for static tools are rejected. CLI validation intentionally stops at shared grammar validation because the CLI command inventory/read surface is sparse; this slice does not invent a CLI catalogue.

## MCP transport-control interaction

`sap_connect`, `sap_disconnect`, and facade `sap_admin.connect`/`disconnect` keep their existing transport-control carveout. Before applying that carveout, the MCP adapter evaluates the shared explicit-action denial for the same invocation and audits the deny truthfully. The carveout otherwise remains unchanged.

## Configuration

- MCP: comma-separated `MCP_WRITE_SAFETY_DENY_ACTIONS` with strict no-empty-entry parsing.
- CLI: comma-separated `ADT_WRITE_SAFETY_DENY_ACTIONS` plus `writeSafety.denyActions` in the CLI config file. Environment values override file values for this field exactly like the existing list fields.

## Audit boundary

Audit evidence continues to contain only bounded identity/scope metadata. Explicit denies do not add credentials, secrets, source, certificate PEM, RFC payload, gCTS tokens/configuration values, or commit message/description to audit or input evidence.
