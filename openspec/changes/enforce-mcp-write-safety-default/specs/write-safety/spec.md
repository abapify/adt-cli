## ADDED Requirements

### Requirement: MCP write-safety enforcement boundary

The MCP server SHALL evaluate registered SAP-operation tool invocations against the shared write-safety evaluator before invoking the tool handler, except for the explicitly specified MCP transport control-plane operations `sap_connect` and `sap_disconnect`. The adapter SHALL use exact MCP tool names, exact canonical inventory actions where they exist, and explicit tool-specific input/context mappings rather than treating inventoried tools as unknown operations.

#### Scenario: Default mutating invocation denied before SAP dispatch

- **WHEN** an inventoried mutating MCP tool is invoked with the default policy
- **THEN** the invocation is denied before the original handler runs and before any ADT client or SAP request is created for that invocation

#### Scenario: Normal reads continue

- **WHEN** a catalogued read-only MCP tool is invoked with the default policy
- **THEN** the tool handler remains reachable even when the intentionally sparse write-safety inventory has no read control row for that tool

#### Scenario: Session control-plane remains usable for reads

- **WHEN** `sap_connect` or `sap_disconnect` is invoked with the default policy
- **THEN** the MCP transport control-plane operation remains reachable because it is required to establish or clean up read-only HTTP sessions and does not write repository content

- **WHEN** `changeset_begin`, `changeset_add`, `changeset_commit`, or `changeset_rollback` is invoked with the default policy
- **THEN** the operation remains write-gated because changesets exist to batch mutations

#### Scenario: Inventoried reads use exact bindings

- **WHEN** an MCP operation has an exact inventory binding
- **THEN** the evaluator uses that binding and the adapter does not classify the operation through unknown-operation name heuristics

#### Scenario: Strict unknown mode may deny sparse reads

- **WHEN** unknown-operation behavior is configured as strict deny
- **THEN** catalogued read tools without exact inventory rows are denied as unknown operations rather than bypassing evaluation through the MCP compatibility path

#### Scenario: Dynamic operations stay high risk

- **WHEN** a dynamic execution or arbitrary side-effect tool such as `run_abap`, `call_rfc`, `atc_run`, or `run_unit_tests` is invoked
- **THEN** the exact inventoried high-risk operation is evaluated and is not downgraded by input prose or URL/method guessing

#### Scenario: Batch activation evaluates every object

- **WHEN** `activate_object` is invoked with a batch `objects` array
- **THEN** object scope policy is evaluated for each object that will actually be activated rather than only for the fallback single-object arguments

#### Scenario: Clone type aliases cannot bypass object scope

- **WHEN** `clone_object` receives a qualified source object type
- **THEN** policy evaluation uses the same runtime-normalized base object type that the clone implementation uses and also honors an explicit deny for the exact qualified spelling

#### Scenario: Multi-transport flow operations evaluate every transport

- **WHEN** `flow_checkout_tr` or `flow_index_tr` is invoked with a `transports` array
- **THEN** transport scope policy is evaluated for every transport in that array rather than treating the invocation as missing transport context

#### Scenario: Comma-separated import transports evaluate every member

- **WHEN** `import_transport` receives multiple transports in its comma-separated `transportNumber` input
- **THEN** transport scope policy is evaluated for every normalized transport member rather than comparing the complete string as one transport

#### Scenario: Runtime type normalization applies to resolved write operations

- **WHEN** `update_source`, `delete_object`, `clone_object`, or `import_object` receives a qualified object type that its implementation normalizes to a base type
- **THEN** policy evaluation checks the runtime-normalized base type and still honors an explicit deny for the exact qualified spelling

#### Scenario: Context derived only after dispatch fails closed

- **WHEN** package activation would activate object types not knowable before dispatch, check-in package assignment depends on deserialized source layout, a gCTS transport commit's `corrnr` overrides package input, or recursive package import may materialize descendant packages
- **THEN** the adapter omits unverified object or package context so configured restrictions fail closed instead of treating a root package or `DEVC` selector as proof of every affected object or package

#### Scenario: Import object type hints are enforced by implementation

- **WHEN** `import_object` receives an object type
- **THEN** the type is passed to the shared import implementation, which uses it to select or reject the matching object before materialization rather than treating the input as an unverified policy-only hint

#### Scenario: ABAP execution lifecycle capabilities remain gated

- **WHEN** `run_abap` creates and activates a temporary class or cleanup may delete it
- **THEN** activation and destructive-delete risk gates apply in addition to the external-side-effects gate, with `keepClass=true` suppressing only the conditional deletion capability

### Requirement: MCP explicit write opt-in

The MCP server SHALL provide a documented explicit operator opt-in for writes using existing MCP environment/configuration conventions. The safe default SHALL remain read-only when no opt-in is present.

#### Scenario: General write opt-in enables representative write

- **WHEN** the operator enables the general write opt-in and no additional risk gate applies
- **THEN** a representative ordinary write tool may invoke its handler

#### Scenario: High-risk gates remain separate

- **WHEN** activation, transport mutation, destructive deletion, or external side effects are attempted
- **THEN** the general write opt-in alone does not bypass the corresponding granular write-safety control

#### Scenario: Invalid configuration fails loudly

- **WHEN** MCP write-safety environment configuration contains an invalid boolean, unsupported unknown-operation mode, malformed policy data, or contradictory write/read-only intent
- **THEN** server configuration fails loudly rather than silently widening or narrowing access

### Requirement: Structured safe MCP denial

Write-safety denials SHALL be useful to MCP callers without exposing secrets or invocation input values.

#### Scenario: Stable machine-readable denial

- **WHEN** a write-safety denial occurs
- **THEN** the MCP error payload contains the stable shared reason code, a human-readable explanation, policy version, operation name, decision, effective risk classes, and unknown/input-dependent metadata

#### Scenario: Denial does not echo sensitive input

- **WHEN** a write-safety denial occurs
- **THEN** the payload does not echo passwords, connection material, source code, object names, package names, transport numbers, or arbitrary tool arguments

### Requirement: MCP-only enforcement slice

This enforcement slice SHALL apply to MCP tool dispatch only and SHALL NOT weaken the shared evaluator contract or bypass existing MCP destination, scoped-execution, authentication, or authorization machinery.

#### Scenario: Other transports unchanged

- **WHEN** CLI, REST, SDK, or TUI code paths run
- **THEN** this MCP slice does not add enforcement behavior to those transports

#### Scenario: Existing scoped execution still applies

- **WHEN** destination-mode or scoped-execution access is configured
- **THEN** write-safety enforcement does not replace or bypass those trusted access checks
