## ADDED Requirements

### Requirement: Explicit SDK/service enforcement boundary

The shared service layer SHALL provide a public explicit opt-in enforcement boundary for trusted programmatic SDK/service callers. The boundary SHALL accept exact `sdk` surface operation invocation metadata and a write-safety policy, evaluate all supplied invocations through the shared evaluator before invoking the protected work, and deny before invocation dispatch when any evaluated decision is deny.

#### Scenario: Inventoried read is allowed according to policy

- **WHEN** a trusted programmatic caller invokes the explicit boundary for an inventoried read operation whose policy decision is allow
- **THEN** the protected operation callback is invoked after the shared evaluation

#### Scenario: Configured mutation deny happens before dispatch

- **WHEN** a trusted programmatic caller invokes the explicit boundary for an inventoried mutation that the configured policy denies
- **THEN** the operation callback is not invoked and no client request for that operation is dispatched

#### Scenario: Invocation metadata is explicit and fail-loud

- **WHEN** the boundary is configured with no invocations or with invocation metadata for a surface other than `sdk`
- **THEN** it rejects the configuration loudly rather than guessing or silently disabling enforcement

#### Scenario: Callback errors are not hidden

- **WHEN** the protected operation callback throws or rejects for a reason unrelated to write safety
- **THEN** the boundary does not convert that error into a write-safety denial or audit success

### Requirement: Shared SDK audit and runtime semantics

The explicit SDK/service boundary SHALL reuse the shared audited evaluation loop and AsyncLocalStorage effective-transport runtime rather than implementing parallel matcher, audit, or correlation logic. Initial decisions and effective-correlation decisions inside one operation SHALL use the same exact invocation metadata and correlation/audit runtime context supplied for that operation.

#### Scenario: Deny audit failure does not weaken denial

- **WHEN** a mutation is denied and the configured audit sink fails while recording that deny
- **THEN** the operation remains denied before callback invocation

#### Scenario: Allow audit failure fails closed

- **WHEN** a mutation-relevant invocation is initially allowed but the configured audit sink fails while recording that allow
- **THEN** the boundary throws before invoking the operation callback

#### Scenario: Ordinary read audit selection remains unchanged

- **WHEN** an ordinary unambiguous read-only invocation is allowed
- **THEN** the shared audit selection rules decide whether an event is written and the boundary does not turn every read into an audit event

#### Scenario: Effective correlation remains enforced inside the scope

- **WHEN** an allowed SDK/service operation uses the shared ADT HTTP path and a mutation request carries an effective `corrNr` denied by the active policy
- **THEN** the mutation request is denied before dispatch through the existing effective-transport runtime seam

#### Scenario: Runtime activation snapshots enforcement metadata

- **WHEN** a caller mutates a policy array, invocation list, invocation input, correlation id, or audit principal object after activation was populated
- **THEN** effective-transport evaluation continues to use the exact immutable activation snapshot rather than the mutated live references

#### Scenario: Effective audit de-duplication is activation-scoped

- **WHEN** two separate operations reuse one audit sink/correlation configuration and perform the same effective-correlation evaluation
- **THEN** each activation records its own effective decision before dispatch, while repeated identical checks inside one activation remain de-duplicated

### Requirement: Nested enforcement activation fails closed

When a write-safety runtime context is already active, the explicit SDK/service boundary SHALL reject nested activation before evaluating or invoking protected work rather than replacing the outer policy, silently merging unrelated contexts, or delegating invisibly to different metadata. The outer CLI/MCP adapter boundary remains authoritative inside its execution.

#### Scenario: Nested override is rejected

- **WHEN** code running inside an active CLI or MCP write-safety context invokes the explicit SDK/service boundary with a different or more permissive policy
- **THEN** the boundary throws a bounded activation error before invoking the callback and leaves the outer runtime context unchanged

#### Scenario: No invisible policy merge is claimed

- **WHEN** inner and outer contexts have different invocation, audit, or policy metadata
- **THEN** the implementation does not claim conjunctive merging semantics that the shared evaluator does not implement

### Requirement: Async isolation of programmatic enforcement

Each explicit SDK/service enforcement invocation SHALL use an independent async runtime scope. Policy, invocation, or audit metadata from one operation SHALL NOT leak into concurrent operations or later work outside the callback merely because they share a process.

#### Scenario: Concurrent operations keep separate policies

- **WHEN** two overlapping SDK/service operations are started with different write-safety policies
- **THEN** effective-transport evaluation for each operation uses its own policy and invocation metadata

#### Scenario: No ambient SDK enforcement exists

- **WHEN** direct SDK/service code executes without invoking the explicit boundary
- **THEN** the runtime does not claim or imply that a write-safety policy scope is active for that code

### Requirement: Exact SDK inventory bindings for implemented public operations

SDK surface bindings SHALL name real public SDK/service members only. Repository object create, delete, and clone entries SHALL bind the verified public operations `createAdtObject`, `deleteAdtObjectTyped`, `deleteAdtObjectByUri`, and `cloneAdtObject`. Unverified or non-public helper names SHALL NOT be added merely to increase apparent coverage.

#### Scenario: Public create member is exactly bound

- **WHEN** the inventory is queried for `surface: 'sdk'` and operation `createAdtObject`
- **THEN** it resolves to the canonical repository object-create entry backed by the real public service export

#### Scenario: Public delete members are exactly bound

- **WHEN** the inventory is queried for `surface: 'sdk'` and operation `deleteAdtObjectTyped` or `deleteAdtObjectByUri`
- **THEN** it resolves to the canonical repository object-delete entry backed by real public service exports

#### Scenario: Public clone member is exactly bound

- **WHEN** the inventory is queried for `surface: 'sdk'` and operation `cloneAdtObject`
- **THEN** it resolves to the canonical repository object-clone entry backed by the real public service export

#### Scenario: DEVC package scope names the created package

- **WHEN** a generic object-create invocation creates `objectType: 'DEVC'` with `objectName` naming the new package and an ancillary or ignored parent-package input is present
- **THEN** package allow/deny evaluation uses the created package object identity rather than the unrelated parent input

#### Scenario: Unbound SDK surface remains truthful

- **WHEN** a public SDK/service member has not been verified and bound in the inventory
- **THEN** it remains subject to unknown-operation semantics rather than being represented as covered by a nearby or invented binding

### Requirement: Honest plugin boundary

Plugin behavior SHALL be described and tested according to the actual boundary used. First-party or configuration-loaded plugin operations entering through CLI or MCP SHALL remain governed by those adapter boundaries. Direct programmatic plugin or embedding operations MAY use the explicit SDK/service boundary around exact service invocations. Unwrapped direct plugin internals SHALL remain outside write-safety enforcement and SHALL NOT be represented as sandboxed.

#### Scenario: Programmatic plugin caller uses shared seam

- **WHEN** direct programmatic plugin or embedding code explicitly wraps exact SDK/service invocations with the shared boundary
- **THEN** initial policy denial and effective-correlation enforcement use the same shared semantics as other trusted programmatic callers

#### Scenario: Unwrapped plugin internals are outside enforcement

- **WHEN** arbitrary plugin-internal code is invoked directly without an adapter boundary or the explicit SDK/service boundary
- **THEN** no universal write-safety enforcement is claimed for that code, even if the plugin can also be reached through an enforced CLI or MCP operation

### Requirement: Future REST write contract is predefined

Before any REST object write, activation, lock, unlock, or transport-mutation endpoint is implemented, its design SHALL define exact `rest` surface operation identities and inventory bindings, server-owned policy resolution, initial audit/enforcement before SAP mutation dispatch, effective-correlation runtime activation around downstream shared-service execution, and bounded denial/audit-failure response behavior. REST authentication SHALL NOT be treated as write authorization.

#### Scenario: Future REST mutation requires explicit cataloguing

- **WHEN** a future REST mutation endpoint is proposed
- **THEN** it has exact `surface: 'rest'` operation metadata and write-safety inventory evidence before implementation of the endpoint is accepted

#### Scenario: Bearer authentication is not write permission

- **WHEN** a caller presents valid future REST authentication but server write-safety policy does not permit a mutation
- **THEN** the mutation is denied before SAP dispatch

#### Scenario: No accidental REST write posture

- **WHEN** future REST write endpoints are implemented
- **THEN** their write policy is an explicit server-owned posture rather than an accidental consequence of CLI opt-in environment variables, and this change adds no REST write endpoint before that contract is implemented

### Requirement: No universal sandbox claim

Documentation and public API contracts SHALL state that direct SDK/service use without explicit boundary activation, arbitrary plugin internals, embedding-supplied clients that bypass shared HTTP hooks, and non-HTTP in-process mutations are outside the implemented enforcement boundary.

#### Scenario: Documentation distinguishes opt-in enforcement from ambient protection

- **WHEN** security documentation describes SDK/service write safety
- **THEN** it identifies the explicit trusted-caller boundary and does not describe all direct SDK or plugin execution as protected

#### Scenario: Existing CLI and MCP enforcement remains intact

- **WHEN** the SDK/service boundary is added
- **THEN** CLI and MCP adapter behavior, default posture, audit failure semantics, and effective-correlation enforcement are not weakened or bypassed
