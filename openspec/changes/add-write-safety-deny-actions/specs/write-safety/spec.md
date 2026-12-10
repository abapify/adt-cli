## ADDED Requirements

### Requirement: Exact operation/action deny grammar

The shared policy SHALL support optional case-sensitive `denyActions` rules, defaulting to empty. `<operation>` matches that exact surface operation regardless of action; `<operation>.<action>` matches exactly that canonical action; `<operation>.<prefix>*` matches actions with that prefix. CLI operation segments MAY contain internal spaces. Rules are not regular expressions.

#### Scenario: Operation-only rule denies every action form

- **WHEN** policy contains `denyActions: ["update_source"]`
- **THEN** an invocation of MCP operation `update_source` is denied whether or not invocation metadata contains an action

#### Scenario: CLI command-path operation can contain spaces

- **WHEN** policy contains `denyActions: ["source put"]`
- **THEN** the CLI invocation whose exact operation identity is `source put` is denied
- **AND** the internal space is accepted as part of the command-path identity

#### Scenario: Exact action rule denies only that action

- **WHEN** policy contains `denyActions: ["sap_write.delete_object"]`
- **THEN** `sap_write` with action `delete_object` is denied
- **AND** a different canonical `sap_write` action is not denied by that rule

#### Scenario: Prefix wildcard applies only to canonical actions

- **WHEN** policy contains `denyActions: ["sap_admin.gcts_*"]`
- **THEN** `sap_admin` with action `gcts_push` is denied
- **AND** `sap_admin` with action `system_info` is not denied by that rule

### Requirement: Literal dots in operation identities are explicit

One unescaped dot SHALL be the operation/action separator. A literal dot inside either segment SHALL be written as `\.`; backslash SHALL be valid only in that escape.

#### Scenario: Escaped literal dot targets a dotted SDK operation identity

- **WHEN** policy contains `denyActions: ["CheckinService\\.checkin"]`
- **THEN** an SDK invocation whose exact operation identity is `CheckinService.checkin` is denied
- **AND** unescaped `CheckinService.checkin` remains an operation/action rule rather than that dotted operation identity

### Requirement: Deny rules are surface-independent exact identities

Rules SHALL NOT include a surface qualifier. MCP and CLI policies are configured through surface-specific operator configuration; if one shared policy object is reused across surfaces, a matching exact operation/action rule SHALL apply in each surface. Matching SHALL NOT depend on inventory presence.

#### Scenario: Same exact rule applies across surfaces

- **WHEN** one shared policy contains `shared_operation.mutate`
- **THEN** invocations with that exact operation/action are denied for CLI, MCP, SDK, and REST surfaces
- **AND** the denial does not require any inventory binding

#### Scenario: Facade and fine-grained operation identities remain distinct

- **WHEN** policy contains `sap_write.delete_object`
- **THEN** facade `sap_write` action `delete_object` is denied
- **AND** fine-grained operation `delete_object` is not denied unless its own exact operation rule is configured

### Requirement: Wildcard edge semantics are exact

`<operation>.*` SHALL be legal and SHALL match every invocation of that operation which has a defined canonical action. Action-qualified rules, including wildcard rules, SHALL NOT match an invocation whose canonical action is undefined.

#### Scenario: Wildcard-all-actions requires a canonical action

- **WHEN** policy contains `denyActions: ["sap_admin.*"]`
- **THEN** `sap_admin` with any declared canonical action is denied
- **AND** an invocation of `sap_admin` whose canonical action is undefined is not matched by that action-qualified rule

#### Scenario: Matching is case-sensitive

- **WHEN** policy contains `denyActions: ["sap_write.delete_object"]`
- **THEN** operation `SAP_WRITE` or action `DELETE_OBJECT` does not match that rule

### Requirement: Explicit action denies take precedence over every allow

The shared evaluator SHALL evaluate matching `denyActions` before inventoried read allows, inventory policy evaluation, unknown read-shaped allows, read-only/write enablement, risk gates, object/package/transport scopes, and surface-specific transport-control lifecycle carveouts. A matching denial SHALL use `WRITE_SAFETY_ACTION_DENIED` and precise denial text identifying the configured rule. With no deny rules, existing reason codes and behavior SHALL remain unchanged.

#### Scenario: Deny wins over write and destructive-delete enablement

- **WHEN** writes and destructive delete are enabled and policy contains `sap_write.delete_object`
- **THEN** a matching delete invocation is denied with `WRITE_SAFETY_ACTION_DENIED` before client resolution or mutation dispatch

#### Scenario: Deny wins over reads

- **WHEN** policy contains `sap_read.source`
- **THEN** the otherwise read-only `sap_read` action `source` is denied with `WRITE_SAFETY_ACTION_DENIED`

#### Scenario: Deny wins over unknown read-shaped fallback

- **WHEN** an uninventoryed operation would otherwise be allowed by positive read-shaped evidence
- **AND** a configured deny rule matches its operation/action identity
- **THEN** the invocation is denied with `WRITE_SAFETY_ACTION_DENIED`

#### Scenario: Deny wins over MCP session lifecycle carveout

- **WHEN** policy contains `sap_admin.connect`
- **THEN** facade action `connect` is denied even though it is normally admitted as MCP transport-control infrastructure
- **AND** without that explicit rule the existing lifecycle carveout remains unchanged

#### Scenario: Explicit denial evidence preserves input-derived facts

- **WHEN** an explicitly denied inventoried invocation carries documented input effects such as `activate: true` or `dryRun: true`
- **THEN** the denial remains enforced before any allow shortcut
- **AND** decision/audit evidence preserves the same input-derived risk classes and mutation-suppression facts that ordinary evaluation would report

### Requirement: Malformed deny rules fail closed at startup

Policy resolution SHALL reject empty entries, wildcards in the operation segment, wildcards outside final action position, empty operation or action segments, more than one unescaped dot separator, invalid backslash escapes, multiple wildcard characters, non-array values, and non-string entries using the existing policy/config error type. Typo-shaped security configuration SHALL NOT be silently ignored. Duplicate equivalent entries are harmless.

#### Scenario: Operation wildcard is rejected

- **WHEN** configuration contains `sap_*write.delete_object`
- **THEN** startup/policy resolution fails loudly

#### Scenario: Non-final or multiple wildcard is rejected

- **WHEN** configuration contains `sap_write.delete*_object` or `sap_write.**`
- **THEN** startup/policy resolution fails loudly

#### Scenario: Empty segments are rejected

- **WHEN** configuration contains an empty entry, `.delete_object`, `sap_write.`, or a comma-separated env list with an empty item
- **THEN** startup/policy resolution fails loudly

#### Scenario: Invalid backslash escapes are rejected

- **WHEN** configuration contains a backslash outside the literal-dot escape `\.`
- **THEN** startup/policy resolution fails loudly

### Requirement: MCP validates deny rules against the static catalogue

MCP startup/policy resolution SHALL validate every rule operation against `MCP_TOOL_SCOPE_CATALOGUE`. Action-qualified rules SHALL be rejected for tools with no declared dynamic `actionClasses`, even when a static tool has an unrelated local input field named `action`. For mixed-action tools, exact actions SHALL exist and action-prefix wildcards SHALL match at least one declared action. Operation-only rules MAY target any catalogued operation.

#### Scenario: MCP action typo fails fast

- **WHEN** MCP configuration contains `sap_write.delete_objct`
- **THEN** startup fails because the exact action is absent from the `sap_write` dynamic action catalogue

#### Scenario: MCP static tool action qualifier fails fast

- **WHEN** MCP configuration contains `update_source.some_action`
- **THEN** startup fails because `update_source` has no dynamic action catalogue

#### Scenario: MCP unknown operation fails fast

- **WHEN** MCP configuration contains an operation absent from `MCP_TOOL_SCOPE_CATALOGUE`
- **THEN** startup fails before serving the guarded tool surface

### Requirement: CLI and MCP operator configuration surfaces

MCP SHALL accept comma-separated `MCP_WRITE_SAFETY_DENY_ACTIONS` with strict no-empty-entry parsing. CLI SHALL accept comma-separated `ADT_WRITE_SAFETY_DENY_ACTIONS` and config-file `writeSafety.denyActions`. CLI environment values SHALL override file values exactly like existing list fields. CLI validation SHALL use shared grammar validation only and SHALL NOT invent a complete CLI command catalogue.

#### Scenario: MCP env parses exact rules

- **WHEN** `MCP_WRITE_SAFETY_DENY_ACTIONS` is `sap_write.delete_object,sap_admin.gcts_*`
- **THEN** the resolved MCP policy contains those two exact case-sensitive rules

#### Scenario: CLI env overrides file list

- **WHEN** config file `writeSafety.denyActions` contains `source put`
- **AND** `ADT_WRITE_SAFETY_DENY_ACTIONS` is `import transport`
- **THEN** the effective CLI deny list is exactly `import transport`

### Requirement: Explicit denies are audited truthfully without expanding evidence

Explicit deny decisions SHALL flow through the existing bounded audit contract. Audit/input evidence SHALL NOT add credentials, secrets, source, certificate PEM, RFC payload, gCTS tokens or configuration values, commit messages, or commit descriptions.

#### Scenario: Deny audit is bounded

- **WHEN** an explicit deny decision is audited for a mutation invocation containing secrets or source in tool input
- **THEN** the audit event records the denial reason and bounded operation/action/scope metadata
- **AND** it does not contain credentials, secrets, source, certificate PEM, RFC payload, gCTS secret/config values, or commit metadata

### Requirement: Schema and tools-list pruning are out of scope

This change SHALL be enforcement-only. Advertised input schemas, generated MCP tool pages, and `tools/list` pruning/hyperfocused mode SHALL remain unchanged in this slice. Documentation SHALL NOT claim ARC-1 parity is closed.

#### Scenario: Matching tool remains advertised

- **WHEN** a configured deny rule matches an MCP operation or action
- **THEN** this slice does not remove that operation/action from advertised schemas or `tools/list`
- **AND** enforcement denial still occurs before dispatch
