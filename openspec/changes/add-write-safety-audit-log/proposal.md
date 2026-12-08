# Add local write-safety audit log

## Why

Write-safety decisions currently deny or admit mutations without a durable local record. Operators need structured evidence of security-relevant policy decisions across CLI and MCP, correlated across the initial surface evaluation and the later effective-transport pre-dispatch evaluation, without collecting invocation secrets or payload content.

## What Changes

- Add a shared, versioned `write-safety-audit/v1` JSONL event contract and a local synchronous append sink in `@abapify/adt-services`.
- Keep the sink disabled by default. Enable it only through an explicit absolute file path in `ADT_WRITE_SAFETY_AUDIT_LOG`, or an explicit MCP embedding/HTTP option where supported.
- Audit every deny decision and every allow decision whose effective outcome is mutation-relevant, unknown, or ambiguous; do not audit ordinary successful read-only evaluations by default.
- Generate one runtime UUID correlation id per CLI command or MCP tool invocation and use it for initial and effective/pre-dispatch audit events from that invocation.
- Propagate trusted MCP transport identity when the existing request-identity hook genuinely provides it. Otherwise omit identity or truthfully label a connection username as connection metadata; never invent an end-user principal.
- Emit effective/pre-dispatch transport decisions from the shared runtime interceptor with the same correlation context.
- Implement fail-closed audit behavior for allowed mutations: if the required audit record cannot be written before mutation dispatch, the mutation is not dispatched. Audit failure for an already-denied operation remains deny, and ordinary read-only operations that are not selected for audit remain available if the optional audit path is broken.
- Document exact event selection, redaction, ownership, rotation, precedence, and failure semantics.

## Explicit non-goals

This is a local structured audit sink only. It is not centralized audit, SAP BTP Audit Log Service integration, SIEM export, tamper-evident chaining, compliance-grade audit, log rotation, a REST write surface, or a deployment recipe. It does not change write-safety evaluator semantics, destination admission ordering, scoped execution, effective-transport enforcement, or transport/object authorization.

## Impact

- Affected packages: `adt-services`, `adt-cli`, `adt-mcp`, website documentation.
- No live SAP/BTP validation is claimed; evidence is unit, integration, in-memory, and mock based.
- Default behavior is unchanged because the audit sink is disabled unless explicitly configured.
