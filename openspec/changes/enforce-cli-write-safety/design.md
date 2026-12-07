## Decision

Enforcement lives in one root Commander `preAction` hook registered by `createCLI`. Commander calls lifecycle hooks after parsing and before the leaf command action, so the hook can use the canonical command tree path plus parsed positional arguments/options and can stop the invocation before command code creates an ADT client, writes local credential/changeset state, starts a proxy/REPL, or sends a SAP request.

The hook is transport plumbing only. It calls the shared `evaluateWriteSafetyPolicy` from `@abapify/adt-services`; it does not copy evaluator decision logic into the CLI.

## Activation and configuration

CLI write safety is disabled unless the operator explicitly configures it. This preserves the existing interactive CLI default. Configuration is present when either:

- any `ADT_WRITE_SAFETY_*` environment variable is set, or
- the loaded CLI config contains a `writeSafety` object.

When activated with no other values, the resolved posture is the shared safe default (`readOnly=true`, `allowWrites=false`, high-risk gates false, unknown operations `deny-unless-read-shaped`). File configuration is merged first and environment variables override individual file fields. `allowWrites=true` clears the read-only default only when read-only was not explicitly configured; an explicit `readOnly=true` combined with `allowWrites=true` is a loud configuration error.

Environment names use the CLI namespace and are never aliases for MCP-specific names:

- `ADT_WRITE_SAFETY_READ_ONLY`
- `ADT_WRITE_SAFETY_ALLOW_WRITES`
- `ADT_WRITE_SAFETY_ALLOW_ACTIVATION`
- `ADT_WRITE_SAFETY_ALLOW_TRANSPORT_MUTATION`
- `ADT_WRITE_SAFETY_ALLOW_DESTRUCTIVE_DELETE`
- `ADT_WRITE_SAFETY_ALLOW_EXTERNAL_SIDE_EFFECTS`
- `ADT_WRITE_SAFETY_ALLOW_OBJECT_TYPES`
- `ADT_WRITE_SAFETY_DENY_OBJECT_TYPES`
- `ADT_WRITE_SAFETY_ALLOW_PACKAGE_PATTERNS`
- `ADT_WRITE_SAFETY_DENY_PACKAGE_PATTERNS`
- `ADT_WRITE_SAFETY_ALLOW_TRANSPORTS`
- `ADT_WRITE_SAFETY_DENY_TRANSPORTS`
- `ADT_WRITE_SAFETY_UNKNOWN_OPERATIONS`

Boolean/list/unknown-mode parsing is strict and mirrors the shared policy contract. Invalid values fail before command execution. The file shape is the same policy contract under `writeSafety`, for example `{ readOnly: true, allowObjectTypes: ['CLAS'] }`. Secrets do not belong in this surface.

The security loader deliberately uses a stricter config path than the plugin loader. An explicit `--config` file that does not exist, an explicit path containing `..` traversal segments, or a discovered `adt.config.ts`/`adt.config.js`/`adt.config.mjs` that cannot be imported is a loud pre-dispatch error. It is never treated as the absence of `writeSafety`, because that would silently disable a security control. File policy support is intentionally bounded to those executable command-plugin config formats in this slice; data-only YAML/JSON config surfaces are not write-safety inputs.

## Invocation adapter

The adapter is conservative and exact:

- `surface` is always `cli`;
- `operation` is the canonical executing command path with the root `adt` name removed, for example `source put`, `class write`, `gcts repo clone`, or `cts tr release`;
- `action` is supplied only for exact mixed-action inventory bindings: `gcts config` uses its parsed positional action (defaulting to the command's list behavior), and `cts tree config` uses `edit` only when the parsed `--edit` option is true; bare `cts tree config` remains actionless so it matches the inventory's exact read baseline;
- object type is inferred only from the exact command family (`class` → `CLAS`, `function module` → `FUNC`, `package` → `DEVC`, and the other inventoried object command roots) or copied only when the input is an exact deterministic selector. `source` and `lock`/`unlock` type hints count only when the same ADK registry resolution used by the command constructs the object URI; `changeset add --object-type` counts only when the command uses it to construct a supported object URI and no overriding `--object-uri` decouples it from the target; `import object --object-type` is a search filter and is not object-scope proof;
- object name is copied only from exact positional names or exact object-name options for the bounded command family; batch positional object lists are not collapsed into misleading proof for scope-sensitive selectors because object names are not a policy scope dimension, but object type/package/transport are never guessed from names;
- package is copied only where it is a direct command input (`<package>` on create, `--package` where that flag is the target package, package checkout/import selectors) and omitted when inventory says package scope is derived or cannot be known before dispatch;
- transport is copied from exact positional transport arguments or exact transport flags (`transport`, `transportNumber`, `transportRequest`, `corrnr`) for the bounded command family; comma-separated import transports reuse `parseTransportNumbers` so trim/uppercase/empty-filter/deduplication exactly match runtime normalization;
- input effects pass only boolean parsed flags already represented by the evaluator (`activate`, `dryRun`, `keepClass`, `releaseAll`, `recursive`); no prose or HTTP-method guessing is used.

Inventory object-type aggregates are not used as proof that a particular CLI command supports or targets a type. Unknown commands, uninventoryed plugin commands, and incomplete exact paths flow to the shared evaluator's unknown-operation semantics. Config-loaded first-party plugin operations such as `export`, `deploy`, `roundtrip`, `activate`, `flow checkout tr`, `flow index tr`, `codegen`, `atc`, and `aunit` are exact only when the plugin actually registers that canonical command path; the CLI does not claim control over arbitrary behavior inside arbitrary third-party plugin executors.

## Bounded context coverage

Exact operation matching applies to any built-in or plugin-generated command whose canonical path exactly matches a CLI inventory binding. Conservative context extraction is implemented for the bounded command families described above: object CRUD/source commands, package operations, source get/put, checkout/import materialization, auth local-state commands, locks/changesets, CTS transports/tree config, gCTS commands, `abap run`, and `checkin`. Other exact paths such as STRUST, RFC, `fetch`, `repl`, and `proxy` still use their exact inventory risk, but the adapter does not invent object/package/transport context for them. It also covers inventoried first-party dynamic-plugin command paths when those plugins actually register the same canonical paths. This is broader than a single vertical slice but intentionally not a promise about arbitrary future plugin commands.

Important conservative omissions:

- `checkin` package scope is omitted because deserialized source layout decides the actual package assignment; a root package flag is not proof of every affected package.
- Derived package scope for existing objects is omitted because it is knowable only after SAP lookup.
- `gcts commit` package scope is omitted when `corrnr` selects a transport; otherwise `devc ?? rid` is the exact runtime package selector.
- recursive package import omits package scope when descendants may be materialized; non-recursive exact package input may be used.
- `abap run --package` is omitted because a leftover class recovered after an already-exists/422 response is not proof of the actual package.
- recursive transport release/reassignment does not treat the parent request as complete transport scope because child tasks can be mutated; scoped transport restrictions fail closed.
- comma-separated flow transport scopes are evaluated member by member using the same trim/filter runtime split; `import transport` continues to use `parseTransportNumbers` because that command uses the stricter runtime normalization.
- transport restrictions apply to the pre-dispatch selector for operations that use it and, through the effective-correlation hardening contract, to the authoritative parent correlation returned by SAP before the later mutation request. The selector is therefore not treated as complete write scope when lock correlation differs.
- generic `fetch`, `repl`, and `proxy` keep their inventoried dynamic/external risk; URL or method text is never parsed to downgrade them.

## Denial shape and process behavior

A denial is produced before the leaf action. It contains no positional argument values, source content, object names, package names, transport numbers, credentials, or config secrets. The human-readable stderr text includes the stable reason code, shared evaluator reason, command path, and remediation naming the relevant `ADT_WRITE_SAFETY_*` control class without echoing invocation values. When the parsed command options indicate JSON output (`json=true` or `format=json`/structured JSON mode), the hook additionally emits one deterministic JSON document containing `error.code`, `error.message`, and bounded `writeSafety` metadata. The hook then throws a dedicated denial error so `parseAsync` rejects and the handler never runs; bin entry points treat that already-reported error as a failure without printing a second unrelated diagnostic.

`--help`, version/help output, shell completion setup, plugin loading, and command registration do not execute command actions and therefore are not blocked merely by write-safety configuration. Plugin modules still load before execution; write safety is not a sandbox for plugin module side effects.

## Deferred controls

No audit sink, REST write implementation, MCP facade change, SAP/BTP validation, new object lifecycle feature, or per-principal authorization model is included. MCP continues to use its existing `MCP_WRITE_SAFETY_*` surface unchanged. The CLI policy is static operator posture, not proof of SAP authorization and not a complete plugin sandbox.

## Risks / trade-offs

- Commander lifecycle hooks provide exact parsed command identity for built-in and plugin-generated commands, but dynamic plugins can still execute arbitrary code after admission; exact inventory coverage is therefore evidence for known command paths, not exhaustive control of plugin behavior.
- Some operations are intrinsically batch/derived-context operations. Omitting unknowable context can deny them under configured allow/deny scopes even though a particular runtime invocation might have been inside scope; this fail-closed behavior is intentional.
