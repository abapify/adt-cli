# Design: local write-safety audit sink

## Contract and redaction boundary

The shared contract is one JSON object per line with `schemaVersion: "write-safety-audit/v1"`. Required fields are timestamp, correlationId, surface, operation, decision, reasonCode, reason, policyVersion, evaluationPoint, effectiveRiskClasses, unknownOperation, inputDependent, and mutationSuppressed. Optional fields are action, objectType, objectName, packageName, transportRequest, inventoryEntryId, and principal metadata.

The event is assembled only from evaluator metadata and exact object/package/transport audit-subject context. Raw invocation input objects, source code, passwords, tokens, headers, URLs, SAP response payloads, and credential material are never serialized. The implementation does not scan and redact arbitrary payloads; it avoids copying them into the event in the first place.

Principal metadata is truthful. Trusted transport identity is recorded only when the existing MCP request-identity hook supplies it. A username present in connection configuration may be recorded only with a kind that says it is a connection username, not a verified end-user principal. Otherwise principal is omitted or marked unknown according to the schema.

## Sink behavior

The sink is a small synchronous local JSONL append sink because surface enforcement and the pre-dispatch transport interceptor are synchronous. It is disabled when no path is configured. A configured path must be absolute and non-empty. The shared environment variable is `ADT_WRITE_SAFETY_AUDIT_LOG` for CLI and MCP. MCP embedding/HTTP options take precedence over the environment only when explicitly supplied; otherwise the environment is used. Invalid or empty explicit values fail fast at configuration/startup rather than silently disabling audit.

For the opt-in CLI boundary this variable is audit-output configuration, not policy activation. Enabling a log sink must not silently turn interactive CLI behavior read-only; CLI enforcement still requires a documented policy variable or executable `writeSafety` object. MCP is different because its write-policy evaluator is already active by default.

The sink opens the file for append/create with owner-only permissions (`0600` where the platform honors POSIX modes) and uses no-follow open flags where supported. It does not create missing parent directories. Rotation, backup, permissions beyond initial creation, multi-process coordination, and disk management are operator responsibilities. No atomic cross-process append or tamper-evidence guarantee is claimed.

## Event selection and correlation

The audit boundary is security-relevant write-policy evidence, not a request log. Every deny is audited. An allow is audited when any effective risk class other than `read` is present, when the operation is unknown/uninventoryed, or when mutation suppression/input-dependent behavior makes the outcome ambiguous. Ordinary successful read-only decisions are not written by default.

Each CLI command execution and each MCP tool invocation generates one runtime `crypto.randomUUID()` correlation id at the surface boundary. The same id is stored in the write-safety runtime context and reused by the effective/pre-dispatch transport evaluation. Multiple exact invocations expanded from one command/tool call may share that operation correlation id but retain their distinct object and transport fields.

Events distinguish `surface` initial evaluation from `effective-transport` pre-dispatch evaluation. An effective transport denial is not a duplicate of the initial decision because its evaluationPoint and transport context differ. The sink does not aggregate or suppress distinct evaluation points.

## Failure semantics

Audit is part of the mutation admission path once enabled:

1. For an allow decision selected for audit, the event is written synchronously before the handler/mutation path continues. If the write fails, enforcement throws a bounded audit error before mutation dispatch. This fails closed.
2. For a deny decision, the deny outcome is authoritative. If auditing that deny fails, the operation remains denied; the diagnostic may note audit failure but must never convert the result into an allow.
3. An ordinary read-only allow is not selected for audit, so a broken optional audit file must not make read-only operations unavailable.
4. In the effective-transport interceptor, an allowed materialized mutation selected for audit must be recorded before returning the request options. Failure denies dispatch with the bounded audit error. Denied effective decisions are attempted first where possible, but audit failure never weakens the denial.

Audit diagnostics go to stderr or surface-specific error payloads. They never write to stdout, preserving the CLI stream contract.

## Wiring

Reusable event construction, selection, sink creation, correlation types, and audit failure errors live in `adt-services`. CLI and MCP adapters supply only surface invocation, correlation id, and truthful principal metadata. The CLI Commander boundary and the MCP wrapper/destination beforeExecution path use the same shared logic. The shared runtime interceptor reads correlation/audit metadata from the existing AsyncLocalStorage scope rather than parsing environment or re-deriving identity.

Destination admission remains first. Write safety remains before scoped counters, grants, and handler I/O. No evaluator, scope, admission, or transport-enforcement semantics are weakened.
