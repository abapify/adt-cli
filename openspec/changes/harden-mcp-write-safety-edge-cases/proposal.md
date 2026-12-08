# Harden MCP write-safety adapter edge cases

## Why

Review of the MCP write-safety adapter found three narrow correctness gaps: direct embedders can register tools with a malformed explicit policy that only fails on first invocation, empty comma-separated transport members create invocations with missing transport context, and one enforcement-ordering regression test depends on ambient write-safety environment variables.

## What Changes

- Resolve and validate explicit write-safety policies before public direct tool registration wraps the server, while preserving the existing environment fallback when no explicit policy is supplied.
- Normalize comma-separated transport expansion by trimming and discarding empty members without hiding non-empty members from deny/scope evaluation; malformed-only input remains non-empty malformed evidence rather than a valid empty scope.
- Make the destination/write-safety ordering regression test explicitly supply the read-only policy it asserts.

## Impact

- Affected specs: `write-safety`
- Affected code: `packages/adt-mcp` only.
- No live SAP behavior is validated or claimed. The security ordering of destination admission, write-safety evaluation, scoped execution, audit, and effective transport enforcement remains unchanged.
