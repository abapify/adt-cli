## ADDED Requirements

### Requirement: Effective transport correlation enforcement

When write safety is active for a CLI or MCP operation, the runtime SHALL evaluate the effective transport correlation carried by a mutation request before that request is dispatched whenever SAP lock correlation or ADK orchestration places a `corrNr` value on the mutation URL. This evaluation SHALL use the same exact operation invocation and shared evaluator semantics as the pre-dispatch decision, with only the transport correlation replaced by the effective wire value.

#### Scenario: Parent request returned by LOCK is evaluated before write

- **WHEN** an operation supplies a child task selector and SAP LOCK returns a different parent CORRNR that the subsequent source or object mutation uses
- **THEN** write-safety policy evaluation sees the returned parent correlation before the mutation request is dispatched

#### Scenario: Effective deny cannot be bypassed by an allowed selector

- **WHEN** the input selector passes policy but the effective parent correlation is explicitly denied or outside the configured transport allow list
- **THEN** the mutation request is denied before dispatch with a stable write-safety denial reason

#### Scenario: Selector deny cannot be laundered through hierarchy

- **WHEN** the input task or transport selector is explicitly denied before dispatch
- **THEN** the operation is denied by the existing pre-dispatch boundary even if a later parent request might be allowed

#### Scenario: Distinct task and request identities remain conjunctive

- **WHEN** SAP normalizes a child task to a parent request for the mutation
- **THEN** transport scope enforcement does not flatten the hierarchy into only the child or only the parent; each exact correlation used for the operation must satisfy the configured transport scope at the point it is used

#### Scenario: Mutation suppressed flows remain unchanged

- **WHEN** a documented dry-run or mutation-suppressed invocation issues no mutation request
- **THEN** effective-correlation enforcement does not manufacture a denial or a mutation side effect

### Requirement: Narrow shared runtime seam

Effective-correlation enforcement SHALL be implemented through a shared service/runtime seam rather than copied policy logic in individual CLI commands or MCP tools. The seam SHALL cover typed ADT contract calls, generic ADT fetches, direct source writes, changesets, and ADK-orchestrated object saves when they execute inside an active CLI or MCP write-safety scope.

#### Scenario: CLI and MCP share evaluator semantics

- **WHEN** equivalent CLI and MCP source-write operations use the same effective correlation and equivalent write-safety policy
- **THEN** transport scope outcomes are produced by the same shared evaluator semantics rather than surface-specific matching logic

#### Scenario: Unconfigured CLI remains unchanged

- **WHEN** no CLI write-safety policy is configured
- **THEN** no CLI write-safety runtime scope is active and the effective-correlation guard does not change existing CLI behavior

#### Scenario: MCP policy defaults remain governed by MCP configuration

- **WHEN** MCP runs with its existing default or explicitly configured write-safety policy
- **THEN** effective-correlation enforcement uses that policy and does not import the CLI opt-in configuration model

### Requirement: Bounded effective-correlation denial

Denials produced by effective-correlation enforcement SHALL occur before mutation request dispatch and SHALL NOT echo object names, package names, transport numbers, credentials, source content, positional input values, or response content. They SHALL carry a stable shared reason code and canonical operation metadata through bounded surface-specific denial presentation.

#### Scenario: No effective mutation bytes after denial

- **WHEN** the effective correlation is denied
- **THEN** the mutation request is not dispatched to SAP; MCP uses the bounded JSON denial shape when its formatting seam handles the error, CLI may use bounded runtime-error text after lock discovery, and neither contains the input or effective transport value, object name, source content, or credential material

#### Scenario: Lock discovery boundary is explicit

- **WHEN** SAP only reveals the parent correlation in a LOCK response
- **THEN** documentation and implementation treat LOCK acquisition as the discovery boundary, release the lock through the existing cleanup path on denial, and do not claim that LOCK itself is side-effect-free

### Requirement: Effective-correlation enforcement boundaries

The implementation SHALL document that it does not provide auditability, SAP authorization proof, coverage for correlations transported outside `corrNr` query parameters, coverage for non-HTTP in-process mutations, or exhaustive control over arbitrary plugin code outside the shared ADT adapter.

#### Scenario: Non-wire mutation boundary is honest

- **WHEN** code mutates state without using the shared ADT HTTP adapter or carries correlation outside a `corrNr` query parameter
- **THEN** documentation does not claim effective-correlation enforcement for that path
