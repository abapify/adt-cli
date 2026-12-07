## ADDED Requirements

### Requirement: CLI write-safety enforcement boundary

When CLI write safety is explicitly configured, the CLI SHALL evaluate command invocations against the shared write-safety evaluator in one central Commander pre-action boundary before invoking the command handler. The adapter SHALL use exact canonical CLI command paths and exact canonical inventory actions where they exist.

#### Scenario: Inventoried mutation denied before side effects

- **WHEN** an inventoried mutating CLI command is invoked with the configured read-only default posture
- **THEN** the invocation is denied before the command handler runs and before that handler can create an ADT client, write local command state, or issue a SAP mutation request

#### Scenario: Unconfigured CLI remains unchanged

- **WHEN** no CLI write-safety environment variable and no CLI config `writeSafety` object are present
- **THEN** command parsing and execution do not apply write-safety enforcement and the existing interactive CLI behavior remains unchanged

#### Scenario: Read-shaped commands remain usable

- **WHEN** a read-shaped CLI command is invoked under an explicitly configured write-safety policy
- **THEN** the shared evaluator semantics for inventoried reads or positive read-shaped unknown operations determine whether it may run

#### Scenario: Exact mixed-action bindings

- **WHEN** `gcts config` is invoked with a parsed `get`, `list`, `set`, `unset`, or `delete` action, or `cts tree config` is invoked with `--edit`
- **THEN** the invocation uses the exact inventory binding for that action rather than treating the mixed-action command as actionless
- **AND** bare `cts tree config` without `--edit` uses the exact inventory read baseline for that mixed-action command

#### Scenario: Unknown mutation-shaped command fails closed

- **WHEN** an uninventoryed CLI command path has a mutation-shaped or dynamic-shaped name under the default unknown-operation mode
- **THEN** it is denied as an unknown operation when write safety is configured

#### Scenario: Help and registration are not mutation execution

- **WHEN** `--help`, version output, command registration, or plugin loading occurs without executing a command action
- **THEN** write-safety enforcement does not block that non-mutating CLI behavior

### Requirement: CLI operator policy configuration

The CLI SHALL provide an operator-facing write-safety configuration surface using the shared policy contract. It SHALL support the `ADT_WRITE_SAFETY_*` environment namespace and an optional `writeSafety` object in executable CLI command-plugin configuration. CLI behavior SHALL NOT become read-only unless one of those explicit configuration sources is present.

#### Scenario: File policy format boundary is explicit

- **WHEN** an operator uses CLI file-based write-safety configuration
- **THEN** `writeSafety` is read from the executable command-plugin config formats `adt.config.ts`, `adt.config.js`, `adt.config.mjs`, or an explicit `--config` in one of those formats, while data-only YAML/JSON configuration surfaces are not CLI write-safety inputs in this implementation

#### Scenario: Environment namespace is CLI-specific

- **WHEN** an operator configures CLI write safety through environment variables
- **THEN** the CLI consumes `ADT_WRITE_SAFETY_*` variables rather than treating `MCP_WRITE_SAFETY_*` variables as CLI configuration

#### Scenario: Explicit write opt-in enables ordinary write shape

- **WHEN** write safety is configured with the general write opt-in and no additional risk gate or scope restriction applies
- **THEN** an inventoried ordinary write invocation may reach its command handler

#### Scenario: High-risk gates remain separate

- **WHEN** activation, transport mutation, destructive deletion, or external side effects are attempted
- **THEN** the general write opt-in alone does not bypass the corresponding granular write-safety control

#### Scenario: Invalid configuration fails loudly

- **WHEN** CLI write-safety configuration contains an invalid boolean, malformed list, unsupported unknown-operation mode, malformed policy data, or contradictory explicit write/read-only intent
- **THEN** command execution fails loudly before dispatch rather than silently widening or narrowing access

#### Scenario: Unloadable security configuration fails closed

- **WHEN** an explicit CLI config file is missing, its path contains `..` traversal segments, or a discovered CLI config file exists but cannot be imported while a command action is being evaluated
- **THEN** command execution fails loudly before dispatch rather than treating the config as absent and disabling the write-safety boundary

### Requirement: Conservative CLI invocation context

The CLI adapter SHALL extract object, package, transport, dynamic-action, and documented input-effect context only from exact parsed command inputs for supported command families. It SHALL omit context that cannot be known before dispatch so configured scope restrictions fail closed.

#### Scenario: Object CRUD context uses exact inputs

- **WHEN** an inventoried object create/write/delete/activate command is invoked
- **THEN** the adapter derives the object type from the exact command family and copies object name, direct package input, transport input, and boolean `activate` input only when those inputs are represented in that command contract

#### Scenario: Source write context uses exact inputs

- **WHEN** `source put` is invoked
- **THEN** object name and transport context come only from the exact positional object name and `--transport` inputs, and object type context is copied only when `--type` resolves through the same deterministic registry path used by the command

#### Scenario: Loose object selectors are not object-scope proof

- **WHEN** an object type input is only a search hint/filter, is unrecognized by deterministic command resolution, or is metadata decoupled from an explicit object URI
- **THEN** the adapter omits object type context so configured object-type restrictions fail closed instead of treating the input as exact proof

#### Scenario: Checkout object type is an exact selector

- **WHEN** a typed `checkout <type>` object command is invoked
- **THEN** the command passes that exact object type to object materialization and the adapter may use the command-family type as object context

#### Scenario: Derived package context is not guessed

- **WHEN** an operation's affected package is derived through SAP lookup or deserialized source layout rather than direct input
- **THEN** the adapter omits package context so configured package allow or deny restrictions fail closed

#### Scenario: Dry-run suppresses documented mutation

- **WHEN** `checkin` is invoked with boolean `dryRun=true`
- **THEN** the shared evaluator treats the invocation as mutation-suppressed according to the inventory input rule and does not deny it merely because writes are disabled

#### Scenario: Comma-separated transport scopes evaluate each member

- **WHEN** `import transport`, `flow checkout tr`, or `flow index tr` receives a comma-separated transport input
- **THEN** the adapter evaluates each runtime transport member separately and a denial for any member prevents the command action

#### Scenario: Recovered temporary classes are not package proof

- **WHEN** `abap run` receives `--package`
- **THEN** package scope is omitted because the runtime can recover a same-named leftover class without proving its actual package

#### Scenario: Recursive transport task effects are not reduced to parent scope

- **WHEN** `cts tr release` is invoked with `--release-all` or `cts tr reassign` is invoked with `--recursive`
- **THEN** the adapter preserves that input effect and the shared evaluator does not treat the parent transport number as complete transport scope because child tasks may be mutated
- **AND** configured transport allow or deny restrictions fail closed instead of admitting denied child tasks through the parent request

#### Scenario: Transport restrictions include effective lock correlation

- **WHEN** a command receives a transport or task input and SAP lock correlation later returns a different parent request
- **THEN** the pre-dispatch selector remains evaluated for operations that use it, and the effective SAP-returned correlation is evaluated before the later mutation request through the effective-correlation enforcement contract rather than treating the selector as complete write scope

#### Scenario: Missing scoped context fails closed

- **WHEN** an object type, package, or transport allow/deny restriction is configured for a relevant mutating invocation but exact context extraction cannot supply the required value
- **THEN** the invocation is denied with the shared missing-context reason rather than bypassing the restriction

### Requirement: Deterministic safe CLI denial

CLI write-safety denials SHALL be deterministic and useful without exposing invocation secrets or values. They SHALL include a stable shared reason code and human-readable remediation. Pre-action denials on commands invoked with JSON output enabled SHALL receive a machine-readable JSON denial document.

#### Scenario: Stable human-readable denial

- **WHEN** a CLI write-safety denial occurs
- **THEN** stderr identifies the stable `WRITE_SAFETY_*` reason code, the command path, the evaluator reason, and remediation that names the relevant operator control without echoing object names, package names, transport numbers, source content, credentials, or positional input values

#### Scenario: Stable machine-readable denial

- **WHEN** a denied command invocation has JSON output enabled through its parsed options and the denial is known at the pre-action boundary
- **THEN** the CLI emits a deterministic JSON document containing `error.code`, `error.message`, and bounded write-safety metadata before terminating the invocation unsuccessfully

#### Scenario: Effective-correlation denial presentation is explicit

- **WHEN** an effective-correlation denial becomes knowable only after SAP LOCK discovery
- **THEN** the effective-correlation enforcement contract governs presentation and the CLI may use bounded runtime-error text instead of the pre-action JSON document

#### Scenario: Denial is not a silent success

- **WHEN** a CLI write-safety denial occurs
- **THEN** command execution terminates unsuccessfully and the denied handler is not invoked

### Requirement: CLI enforcement boundaries are explicit

CLI write-safety enforcement SHALL document that it is a static operator posture over exact known command paths, not SAP authorization, an audit control, or a complete sandbox for arbitrary dynamic plugin code.

#### Scenario: Dynamic plugin boundary is honest

- **WHEN** a dynamically loaded plugin command has no exact inventory binding
- **THEN** unknown-operation semantics apply, and documentation does not claim exhaustive control over arbitrary downstream plugin behavior

#### Scenario: Generic escape hatches remain high risk

- **WHEN** inventoried generic `fetch`, `repl`, or `proxy` commands are evaluated
- **THEN** their inventoried dynamic/external risk is preserved and URL, method, or interactive input prose is not used to downgrade them

#### Scenario: MCP behavior unchanged

- **WHEN** the MCP server runs
- **THEN** it continues to use its existing MCP write-safety configuration and enforcement behavior rather than the CLI `ADT_WRITE_SAFETY_*` namespace
