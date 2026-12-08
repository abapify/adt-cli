## ADDED Requirements

### Requirement: Local write-safety audit event contract

The system SHALL define a shared versioned JSONL audit event contract named `write-safety-audit/v1` in `@abapify/adt-services`. Each event SHALL include timestamp, correlationId, surface, operation, decision, reasonCode, reason, policyVersion, evaluationPoint, effectiveRiskClasses, unknownOperation, inputDependent, and mutationSuppressed. Events MAY include action, objectType, objectName, packageName, transportRequest, inventoryEntryId, and truthful principal metadata.

#### Scenario: Initial and effective evaluations are distinguishable

- **WHEN** one invocation is evaluated at the surface boundary and later at the effective transport pre-dispatch boundary
- **THEN** each emitted event carries the same invocation correlation id and a distinct evaluationPoint identifying the evaluation stage

#### Scenario: Audit subject metadata is bounded

- **WHEN** an event includes object, package, or transport context
- **THEN** that context comes from exact write-safety invocation metadata rather than raw input objects, URLs, headers, source content, response payloads, or credential material

### Requirement: Redaction by construction

Audit event construction SHALL NOT serialize raw invocation input, source code, passwords, tokens, authorization headers, URLs, SAP response payloads, or credential material. Redaction SHALL be achieved by not copying those values into the audit event contract.

#### Scenario: Secret-bearing invocation input is absent

- **WHEN** a tool or command invocation contains passwords, tokens, source text, URLs, or headers
- **THEN** the serialized audit event contains none of those values or fields

#### Scenario: Object audit subject remains available

- **WHEN** exact objectType, objectName, packageName, or transportRequest metadata is part of policy evaluation
- **THEN** the audit event may contain that metadata because it is the audited policy subject

### Requirement: Truthful principal metadata

Audit principal metadata SHALL identify only genuinely known identity. Trusted MCP transport identity SHALL be recorded only when the existing request identity hook supplies it. A connection username SHALL be labeled as a connection username rather than represented as a verified end-user principal. Unknown identity SHALL be omitted or explicitly marked unknown according to the schema.

#### Scenario: Ignored HTTP session credentials are not promoted

- **WHEN** an HTTP session-scoped tool call carries a username that session client resolution does not consume
- **THEN** audit metadata omits that username rather than labeling ignored input as connection metadata

#### Scenario: Trusted MCP identity is propagated

- **WHEN** MCP destination/scoped execution has a trusted request identity from the existing identity hook
- **THEN** audit events for that invocation record that principal without treating it as connection configuration

#### Scenario: Connection username is not promoted

- **WHEN** only a connection username is available and no trusted transport principal exists
- **THEN** audit metadata either omits principal or labels the value as connection username metadata, never as a verified end-user principal

### Requirement: Bounded principal field copying

Audit event construction SHALL copy only declared principal fields. Empty identity values or values longer than 256 characters SHALL be omitted rather than written as unbounded metadata.

#### Scenario: Principal metadata is field-bounded

- **WHEN** principal input contains undeclared fields or an identity value longer than the documented bound
- **THEN** the audit event contains only declared bounded fields or omits invalid principal metadata

### Requirement: Disabled-by-default local JSONL sink

The audit sink SHALL be disabled unless an explicit absolute file path is configured. CLI and MCP SHALL share `ADT_WRITE_SAFETY_AUDIT_LOG`; MCP embedding or HTTP options MAY explicitly override it. Empty or otherwise invalid configured values SHALL fail fast rather than silently disable auditing. The sink SHALL append one JSON object per line synchronously.

#### Scenario: No configuration produces no file

- **WHEN** no audit path is configured
- **THEN** no audit file is created or required

#### Scenario: Empty configured path fails fast

- **WHEN** `ADT_WRITE_SAFETY_AUDIT_LOG` or an explicit MCP audit path is present but empty or whitespace-only
- **THEN** configuration/startup fails with a bounded error instead of silently disabling audit

#### Scenario: Relative path is rejected

- **WHEN** the configured audit path is not absolute
- **THEN** configuration/startup fails before write-safety enforcement relies on it

### Requirement: CLI audit configuration is not policy activation

`ADT_WRITE_SAFETY_AUDIT_LOG` SHALL configure CLI audit output only and SHALL NOT by itself activate the opt-in CLI write-policy evaluator. CLI enforcement SHALL continue to require documented policy environment variables or executable `writeSafety` configuration.

#### Scenario: Audit-only CLI environment remains unenforced

- **WHEN** only `ADT_WRITE_SAFETY_AUDIT_LOG` is set and no CLI policy variable or `writeSafety` object is present
- **THEN** the CLI does not apply write-safety enforcement merely because audit output was configured

### Requirement: Conservative file handling boundaries

When creating or opening the audit file, the sink SHALL request owner-only permissions (`0600`) where the platform supports POSIX modes and SHALL avoid following a symlinked audit path where the platform supports no-follow opens. It SHALL NOT silently create arbitrary missing parent directories. Rotation, retention, multi-process coordination, and tamper protection SHALL remain operator responsibilities.

#### Scenario: Missing parent directory fails

- **WHEN** the configured audit file parent does not exist
- **THEN** audit sink creation/writing fails rather than creating the parent path implicitly

#### Scenario: Non-regular audit target is rejected

- **WHEN** the configured audit path resolves to a FIFO, device, or other non-regular filesystem target
- **THEN** audit writing fails instead of blocking the enforcement boundary or writing to that target

#### Scenario: Rotation is external

- **WHEN** the audit file grows or must be rotated
- **THEN** process or filesystem rotation is handled by the operator and the implementation does not claim built-in rotation, atomic cross-process appends, or tamper evidence

### Requirement: Security-relevant event selection

The audit sink SHALL record every deny decision. It SHALL record an allow decision when the decision is mutation-relevant, unknown, or ambiguous, including when effective risk classes contain any class other than `read`, the operation is unknown/uninventoryed, or input-dependent/mutation-suppression behavior makes read-only classification ambiguous. It SHALL NOT audit ordinary successful read-only decisions by default.

#### Scenario: Mutation allow is audited

- **WHEN** policy allows an inventoried mutation operation
- **THEN** an audit event is written before the mutation path continues

#### Scenario: Deny is audited

- **WHEN** policy denies any operation at the surface or effective transport boundary
- **THEN** an audit event is written for that deny decision

#### Scenario: Ordinary read success is not flooded

- **WHEN** policy allows an inventoried or positively read-shaped operation whose effective risk is only read and which is not unknown or ambiguous
- **THEN** no audit event is written by default

### Requirement: Correlation propagation

The CLI SHALL generate one runtime UUID correlation id per command execution and MCP SHALL generate one runtime UUID correlation id per tool invocation. The id SHALL propagate through initial and effective/pre-dispatch evaluations in that invocation. Multiple exact invocations expanded from one command/tool call MAY share the correlation id but SHALL retain their distinct object and transport context. A process-wide correlation id SHALL NOT be reused across invocations.

#### Scenario: Separate invocations have separate ids

- **WHEN** two CLI commands or MCP tool calls execute in one process
- **THEN** their audit events do not reuse the same correlation id

#### Scenario: Effective transport event is correlated

- **WHEN** effective transport enforcement evaluates a materialized mutation
- **THEN** its audit event uses the surface invocation's correlation id rather than a process-wide or unrelated id

### Requirement: Audit failure semantics

When audit is enabled, failure to write a required audit event for an allowed mutation SHALL fail closed before mutation dispatch. Failure to write an audit event for an already-denied operation SHALL NOT weaken or reverse the denial. Ordinary successful read-only operations SHALL NOT become unavailable merely because the optional audit path is broken. A partial failed append SHALL be rolled back best-effort for the single-process local sink without claiming cross-process atomicity.

#### Scenario: Partial append is rolled back best-effort

- **WHEN** an append writes only part of an event before failing
- **THEN** the sink attempts to remove that partial record before surfacing the original audit failure

#### Scenario: Allowed mutation fails closed

- **WHEN** policy allows a mutation-relevant operation but writing the audit event fails
- **THEN** the operation is denied before mutation dispatch with a bounded audit failure error

#### Scenario: Denied operation remains denied

- **WHEN** policy denies an operation and writing the deny audit event also fails
- **THEN** the operation remains denied and is never allowed by the audit failure

#### Scenario: Read remains available

- **WHEN** an ordinary successful read-only operation is not selected for audit and the configured audit path is broken
- **THEN** the read operation remains available

### Requirement: Central enforcement wiring

CLI and MCP SHALL emit audit events through shared logic in `adt-services`. All wired enforcement points SHALL use the same event construction and failure semantics and SHALL NOT bypass existing admission, scoped execution, evaluator, transport-enforcement, or stream-contract behavior.

#### Scenario: CLI and MCP share contract shape

- **WHEN** equivalent CLI and MCP mutation decisions are audited
- **THEN** their JSONL events use the same schema version and field semantics with surface-specific values limited to surface and operation identity

#### Scenario: Catalogued sparse MCP reads are still evaluated

- **WHEN** an uninventoryed MCP operation is positively classified as read by the MCP operation catalogue and allowed by unknown-operation policy
- **THEN** shared evaluation emits the selected unknown/ambiguous allow audit event instead of bypassing evaluation

#### Scenario: Audit diagnostics never contaminate stdout

- **WHEN** audit configuration or writing fails in CLI usage
- **THEN** diagnostics and errors are written to stderr or error payloads and stdout remains reserved for command payloads

### Requirement: Local-audit scope boundary

Documentation SHALL state that this feature is a local structured audit sink only. It SHALL NOT claim centralized audit collection, SAP BTP Audit Log Service integration, SIEM export, tamper-evident chaining, compliance-grade audit, built-in rotation, REST write coverage, SAP authorization proof, or operator authentication.

#### Scenario: Security documentation is truthful

- **WHEN** operators read the write-safety audit documentation
- **THEN** they can determine what is captured, what is never captured, default-disabled behavior, event selection, file ownership/rotation boundaries, failure semantics, and the non-compliance-grade audit boundary
