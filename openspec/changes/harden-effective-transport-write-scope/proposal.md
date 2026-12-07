# Harden effective transport write scope

## Why

CLI and MCP write-safety policy currently evaluates the transport or task selector parsed before dispatch. SAP object LOCK may return a different authoritative CORRNR, commonly the parent request for a child task, and subsequent mutation requests use that returned correlation. A selector-only transport scope can therefore admit or deny the wrong correlation for the actual write.

## What Changes

- Add a shared runtime enforcement seam that re-evaluates the exact operation invocation with the effective `corrNr` immediately before a mutation request is dispatched.
- Carry the already-parsed write-safety invocation and resolved policy through CLI and MCP execution context without exposing invocation values.
- Enforce the effective correlation at the shared ADT HTTP adapter boundary so typed contract calls, generic fetches, direct source writes, changesets, and ADK-orchestrated saves all use the same fail-closed behavior.
- Preserve unconfigured CLI behavior: no CLI policy means no write-safety runtime context and no new enforcement. MCP keeps its existing explicit policy defaults.
- Document the remaining boundary: the temporary LOCK needed to discover SAP's authoritative correlation may be acquired before the effective denial, but it is released by the existing lock cleanup path and the repository mutation request is not dispatched.

## Impact

- Affected packages: `adt-services`, `adt-client`, `adt-cli`, `adt-mcp`.
- Security/correctness behavior changes only when write safety is configured (CLI) or already active (MCP).
- No live SAP validation is claimed; evidence is unit/integration/mock based.
