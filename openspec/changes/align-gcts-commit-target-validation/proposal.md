# Align gCTS Commit Target Validation

## Why

The documented `corrnr`/`devc` mutual exclusion for gCTS commit was enforced by the strict `sap_admin` facade but not by the shared fine-grained MCP operation or the canonical CLI command. Direct operation callers and CLI users could supply both selectors; execution then silently preferred `corrnr` and discarded `devc`. The cross-surface input contract must fail closed before client resolution or any network/SAP I/O.

## What changes

- Enforce conflicting `corrnr`+`devc` input in shared MCP `executeGctsCommit` before `resolveClient`.
- Enforce the same invalid-conflicting-input contract in `adt gcts commit` before `getGctsClient(ctx)`.
- Treat presence as supplied for the conflict check, including an explicitly empty string; reject any explicitly empty single selector as invalid input at the same pre-client boundary.
- Preserve exact valid-input behavior unchanged: non-empty corrnr-only commits `TRANSPORT`; non-empty devc-only commits uppercase `FULL_PACKAGE`; absent selectors fall back to uppercase `rid`; message, default-message, description, and `autoPush` behavior are unchanged.
- Keep the strict `sap_admin` facade validation unchanged; it may reject earlier than the shared operation.
- Keep write-safety evaluation as independent outer defense-in-depth. Surface validation does not replace policy evaluation, inventory evidence, audit semantics, destination admission, or scoped execution.
- Add direct MCP shared-operation, CLI unit, and mock-backed CLI/fine-grained-MCP parity regression evidence. No live SAP validation is claimed.
- Do not introduce a shared cross-package helper for this tiny invariant. MCP and CLI are separate transport adapters with different layering and surface-specific flag wording; duplicating the small boundary check is smaller and architecturally cleaner than adding a dependency edge.

## Non-goals

- Do not change valid-input commit semantics or the gCTS request body shape.
- Do not tighten whitespace-only or other non-empty selector compatibility behavior.
- Do not change endpoint construction, endpoint ordering, authentication, destination/scoped execution, session lifecycle, write-safety policy semantics, policy evidence semantics, or audit semantics.
- Do not remove defense-in-depth write-safety evaluation tests that intentionally exercise conflicting input below the surface-validation layer.
- Do not add or rename CLI commands or MCP tools.
- Do not claim live SAP validation; evidence remains unit, fixture, in-memory, and mock-backed only.
